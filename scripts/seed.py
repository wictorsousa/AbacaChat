#!/usr/bin/env python3
"""Popula o AbacaChat com dados completos e interações realistas via API do Gateway."""

from __future__ import annotations

import argparse
import base64
import hashlib
import json
import os
import struct
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
import zlib
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import seed_data  # noqa: E402


def _png_chunk(tag: bytes, data: bytes) -> bytes:
    crc = zlib.crc32(tag + data) & 0xFFFFFFFF
    return struct.pack("!I", len(data)) + tag + data + struct.pack("!I", crc)


def make_wireframe_png(seed_text: str, width: int, height: int) -> bytes:
    """Gera um PNG P&B geométrico e determinístico sem dependências externas."""
    digest = hashlib.sha256(seed_text.encode("utf-8")).digest()
    cell = max(4, min(width, height) // 8)
    raw_rows = bytearray()

    for y in range(height):
        raw_rows.append(0)
        gy = y // cell
        for x in range(width):
            gx = x // cell
            border = x < 2 or y < 2 or x >= width - 2 or y >= height - 2
            mirrored_x = min(gx, max(0, (width // cell) - 1 - gx))
            bit_idx = (gy * 7 + mirrored_x) % (len(digest) * 8)
            pattern = (digest[bit_idx // 8] >> (bit_idx % 8)) & 1
            if border:
                val = 0
            elif pattern:
                val = 24
            else:
                val = 245
            raw_rows.append(val)

    ihdr = struct.pack("!IIBBBBB", width, height, 8, 0, 0, 0, 0)
    idat = zlib.compress(bytes(raw_rows), level=6)
    return b"\x89PNG\r\n\x1a\n" + _png_chunk(b"IHDR", ihdr) + _png_chunk(b"IDAT", idat) + _png_chunk(b"IEND", b"")


class ApiError(RuntimeError):
    def __init__(self, status: int, message: str) -> None:
        super().__init__(f"HTTP {status}: {message}")
        self.status = status
        self.message = message


class GatewayClient:
    def __init__(self, base_url: str, timeout: float = 20.0) -> None:
        self.base_url = base_url.rstrip("/")
        self.timeout = timeout

    def request(
        self,
        method: str,
        path: str,
        *,
        token: str | None = None,
        json_body: object | None = None,
        multipart_file: tuple[str, bytes, str] | None = None,
    ) -> object:
        url = f"{self.base_url}{path}"
        headers: dict[str, str] = {}
        data: bytes | None = None

        if token:
            headers["Authorization"] = f"Bearer {token}"

        if multipart_file is not None:
            filename, content, mime = multipart_file
            boundary = f"----AbacaSeed{uuid.uuid4().hex}"
            body = (
                f"--{boundary}\r\n"
                f'Content-Disposition: form-data; name="file"; filename="{filename}"\r\n'
                f"Content-Type: {mime}\r\n\r\n"
            ).encode("utf-8") + content + f"\r\n--{boundary}--\r\n".encode("utf-8")
            headers["Content-Type"] = f"multipart/form-data; boundary={boundary}"
            data = body
        elif json_body is not None:
            headers["Content-Type"] = "application/json"
            data = json.dumps(json_body).encode("utf-8")

        for attempt in range(4):
            req = urllib.request.Request(url, data=data, headers=headers, method=method)
            try:
                with urllib.request.urlopen(req, timeout=self.timeout) as resp:
                    raw = resp.read()
                    if not raw:
                        return None
                    ctype = resp.headers.get("Content-Type", "")
                    if "json" in ctype or raw.lstrip().startswith((b"{", b"[")):
                        return json.loads(raw.decode("utf-8"))
                    return raw.decode("utf-8", errors="replace")
            except urllib.error.HTTPError as exc:
                raw_err = exc.read().decode("utf-8", errors="replace")
                if exc.code in (429, 502, 503, 504) and attempt < 4:
                    retry_after = float(exc.headers.get("Retry-After") or "1.5")
                    time.sleep(min(retry_after, 10.0))
                    continue
                detail = raw_err
                try:
                    parsed = json.loads(raw_err)
                    if isinstance(parsed, dict):
                        detail = str(parsed.get("detail") or parsed.get("message") or parsed)
                except json.JSONDecodeError:
                    pass
                raise ApiError(exc.code, detail) from exc
            except urllib.error.URLError as exc:
                if attempt < 3:
                    time.sleep(1.0)
                    continue
                raise RuntimeError(f"Falha ao conectar em {url}: {exc.reason}") from exc

        raise RuntimeError(f"Excedido número de tentativas em {method} {path}")


def wait_for_gateway(client: GatewayClient, timeout_s: float = 30.0) -> None:
    deadline = time.monotonic() + timeout_s
    last_err: Exception | None = None
    while time.monotonic() < deadline:
        try:
            client.request("GET", "/health")
            return
        except Exception as exc:  # noqa: BLE001
            last_err = exc
            time.sleep(1.5)
    raise RuntimeError(
        f"Gateway indisponível em {client.base_url}/health ({last_err}). "
        "Verifique se o cluster está rodando (make up) ou se a porta 3030 está encaminhada (make port-forward)."
    )


def ensure_users(client: GatewayClient, password: str) -> dict[str, dict]:
    print("[1/7] Criando/autenticando usuários...")
    sessions: dict[str, dict] = {}
    for spec in seed_data.USERS:
        handle = spec["handle"]
        try:
            res = client.request(
                "POST",
                "/authentication/register",
                json_body={
                    "nickname": spec["nickname"],
                    "handle": handle,
                    "email": spec["email"],
                    "password": password,
                    "description": spec["description"],
                    "gender": spec["gender"],
                    "pronouns": spec["pronouns"],
                },
            )
            status_label = "criado"
        except ApiError as exc:
            if exc.status in (400, 409):
                res = client.request(
                    "POST",
                    "/authentication/login",
                    json_body={"identifier": spec["email"], "password": password},
                )
                status_label = "reaproveitado"
            else:
                raise

        assert isinstance(res, dict)
        user_obj = res["user"]
        token = res.get("accessToken") or res["token"]
        user_id = user_obj["id"]

        avatar_png = make_wireframe_png(f"avatar:{handle}", 64, 64)
        banner_png = make_wireframe_png(f"banner:{handle}", 240, 80)
        client.request(
            "PATCH",
            f"/user/profile/{user_id}",
            token=token,
            multipart_file=(f"{handle}.png", avatar_png, "image/png"),
        )
        client.request(
            "PATCH",
            f"/user/banner/{user_id}",
            token=token,
            multipart_file=(f"{handle}-banner.png", banner_png, "image/png"),
        )

        sessions[handle] = {"id": user_id, "token": token, "user": user_obj, "spec": spec}
        print(f"  - {spec['nickname']} (@{handle}) [{status_label}]")

    return sessions


def ensure_topics_and_interests(client: GatewayClient, sessions: dict[str, dict]) -> dict[str, str]:
    print("[2/7] Carregando tópicos e vinculando interesses dos usuários...")
    any_token = next(iter(sessions.values()))["token"]
    topics = client.request("GET", "/topics/?take=100", token=any_token)
    assert isinstance(topics, list)
    topic_by_handle = {t["handle"]: t["id"] for t in topics if t.get("handle") and t.get("id")}

    for handle, ctx in sessions.items():
        for topic_handle in ctx["spec"].get("interests", []):
            topic_id = topic_by_handle.get(topic_handle)
            if not topic_id:
                continue
            try:
                client.request(
                    "POST",
                    f"/topics/me/interests/{urllib.parse.quote(topic_id)}",
                    token=ctx["token"],
                )
            except ApiError as exc:
                if exc.status != 409:
                    raise
    print(f"  - {len(topic_by_handle)} tópicos ativos mapeados.")
    return topic_by_handle


def ensure_follows(client: GatewayClient, sessions: dict[str, dict]) -> None:
    print("[3/7] Construindo grafo de seguidores...")
    count = 0
    for follower_handle, targets in seed_data.FOLLOW_GRAPH.items():
        follower = sessions[follower_handle]
        for target_handle in targets:
            target = sessions[target_handle]
            client.request(
                "POST",
                f"/user/{follower['id']}/follow/{target['id']}",
                token=follower["token"],
            )
            count += 1
    print(f"  - {count} relações de follow garantidas.")


def ensure_note(client: GatewayClient, author_ctx: dict, content: str) -> dict:
    existing = client.request(
        "GET",
        f"/user-notes/?author_id={urllib.parse.quote(author_ctx['id'])}",
        token=author_ctx["token"],
    )
    assert isinstance(existing, list)
    for note in existing:
        if note.get("content") == content:
            return note
    created = client.request(
        "POST",
        "/user-notes/",
        token=author_ctx["token"],
        json_body={"content": content},
    )
    assert isinstance(created, dict)
    return created


def ensure_notes_and_note_reactions(client: GatewayClient, sessions: dict[str, dict]) -> None:
    print("[4/7] Criando notas (incluindo notas especiais) e reações...")
    special_ctx = sessions[seed_data.SPECIAL_USER_HANDLE]
    special_notes = [ensure_note(client, special_ctx, text) for text in seed_data.SPECIAL_NOTES]

    extra_created: list[tuple[dict, list[tuple[str, str]]]] = []
    for author_handle, content, reactions in seed_data.EXTRA_NOTES:
        note = ensure_note(client, sessions[author_handle], content)
        extra_created.append((note, reactions))

    # Aguarda propagação RabbitMQ -> reactions.reaction_target_meta para gerar notificações reais
    time.sleep(0.6)

    for idx, note in enumerate(special_notes):
        for reactor_handle, emoji in seed_data.SPECIAL_NOTE_REACTIONS[idx]:
            client.request(
                "POST",
                f"/reactions/NOTE/{note['id']}",
                token=sessions[reactor_handle]["token"],
                json_body={"reaction": emoji},
            )

    for note, reactions in extra_created:
        for reactor_handle, emoji in reactions:
            client.request(
                "POST",
                f"/reactions/NOTE/{note['id']}",
                token=sessions[reactor_handle]["token"],
                json_body={"reaction": emoji},
            )

    print(
        f"  - 2 notas de '{seed_data.SPECIAL_USER_HANDLE}' com reações de todos os {len(sessions)} usuários + {len(extra_created)} notas extras."
    )


def ensure_communities(
    client: GatewayClient,
    sessions: dict[str, dict],
    topic_by_handle: dict[str, str],
) -> dict[str, dict]:
    print("[5/7] Criando comunidades, tópicos vinculados e membros...")
    communities: dict[str, dict] = {}
    for spec in seed_data.COMMUNITIES:
        owner = sessions[spec["owner"]]
        handle = spec["handle"]
        found = client.request(
            "GET",
            f"/kernel/communities?q={urllib.parse.quote(handle)}&take=20",
            token=owner["token"],
        )
        assert isinstance(found, list)
        comm = next((item for item in found if item.get("handle") == handle), None)
        if comm is None:
            profile_b64 = base64.b64encode(make_wireframe_png(f"comm-p:{handle}", 64, 64)).decode("ascii")
            banner_b64 = base64.b64encode(make_wireframe_png(f"comm-b:{handle}", 240, 80)).decode("ascii")
            comm = client.request(
                "POST",
                "/kernel/communities",
                token=owner["token"],
                json_body={
                    "nickname": spec["nickname"],
                    "handle": handle,
                    "description": spec["description"],
                    "profile": profile_b64,
                    "banner": banner_b64,
                },
            )
            state = "criada"
        else:
            state = "reaproveitada"

        assert isinstance(comm, dict)
        comm_id = comm["id"]

        for topic_handle in spec.get("topics", []):
            topic_id = topic_by_handle.get(topic_handle)
            if not topic_id:
                continue
            try:
                client.request(
                    "POST",
                    f"/topics/communities/{comm_id}/topics/{topic_id}",
                    token=owner["token"],
                )
            except ApiError as exc:
                if exc.status != 409:
                    raise

        for member_handle in spec.get("members", []):
            member = sessions[member_handle]
            if member["id"] == comm.get("owner_id"):
                continue
            try:
                client.request(
                    "POST",
                    f"/kernel/communities/{comm_id}/join",
                    token=member["token"],
                )
            except ApiError as exc:
                if exc.status != 409:
                    raise

        communities[handle] = comm
        print(f"  - {spec['nickname']} (#{handle}) [{state}]")

    return communities


def ensure_posts_polls_and_threads(
    client: GatewayClient,
    sessions: dict[str, dict],
    communities: dict[str, dict],
) -> None:
    print("[6/7] Criando posts, enquetes, votos, mensagens e threads encadeadas...")
    posts_cache: dict[str, list[dict]] = {}
    for handle, comm in communities.items():
        any_token = next(iter(sessions.values()))["token"]
        existing = client.request(
            "GET",
            f"/kernel/posts?community_id={comm['id']}&take=100",
            token=any_token,
        )
        posts_cache[handle] = existing if isinstance(existing, list) else []

    created_posts = 0
    created_messages = 0

    for spec in seed_data.POSTS:
        comm_handle = spec["community"]
        comm = communities[comm_handle]
        author = sessions[spec["author"]]

        post = next((p for p in posts_cache[comm_handle] if p.get("title") == spec["title"]), None)
        if post is None:
            payload: dict = {
                "title": spec["title"],
                "content": spec["content"],
                "community_id": comm["id"],
                "sensitive_content": bool(spec.get("sensitive_content", False)),
                "comment_enabled": bool(spec.get("comment_enabled", True)),
            }
            poll_spec = spec.get("poll")
            if poll_spec:
                expires_at = (
                    datetime.now(timezone.utc) + timedelta(days=int(poll_spec.get("expires_days", 14)))
                ).isoformat()
                payload["poll"] = {
                    "question": poll_spec["question"],
                    "options": [{"text": text} for text in poll_spec["options"]],
                    "expires_at": expires_at,
                }
            post = client.request("POST", "/kernel/posts", token=author["token"], json_body=payload)
            assert isinstance(post, dict)
            posts_cache[comm_handle].append(post)
            created_posts += 1

        post_id = post["id"]

        poll_spec = spec.get("poll")
        if poll_spec and post.get("poll"):
            options = post["poll"].get("options", [])
            for voter_handle, opt_idx in poll_spec.get("votes", []):
                if 0 <= opt_idx < len(options):
                    client.request(
                        "POST",
                        f"/kernel/posts/{post_id}/poll/vote",
                        token=sessions[voter_handle]["token"],
                        json_body={"option_id": options[opt_idx]["id"]},
                    )

        for reactor_handle, emoji in spec.get("reactions", []):
            client.request(
                "POST",
                f"/reactions/POST/{post_id}",
                token=sessions[reactor_handle]["token"],
                json_body={"reaction": emoji},
            )

        msg_specs = spec.get("messages", [])
        if msg_specs and post.get("comment_enabled", True):
            existing_msgs = client.request(
                "GET",
                f"/kernel/posts/{post_id}/messages?take=100",
                token=author["token"],
            )
            if isinstance(existing_msgs, list) and len(existing_msgs) == 0:
                key_to_msg: dict[str, dict] = {}
                msg_reactions_queue: list[tuple[str, list[tuple[str, str]]]] = []
                for mspec in msg_specs:
                    m_author = sessions[mspec["author"]]
                    reply_key = mspec.get("reply_to")
                    reply_to_id = key_to_msg[reply_key]["id"] if reply_key else None
                    msg = client.request(
                        "POST",
                        f"/kernel/posts/{post_id}/messages",
                        token=m_author["token"],
                        json_body={
                            "content": mspec["content"],
                            "sensitive_content": bool(mspec.get("sensitive_content", False)),
                            "reply_to_id": reply_to_id,
                        },
                    )
                    assert isinstance(msg, dict)
                    key_to_msg[mspec["key"]] = msg
                    created_messages += 1
                    if mspec.get("reactions"):
                        msg_reactions_queue.append((msg["id"], mspec["reactions"]))

                if msg_reactions_queue:
                    time.sleep(0.3)
                    for msg_id, reactions in msg_reactions_queue:
                        for reactor_handle, emoji in reactions:
                            client.request(
                                "POST",
                                f"/reactions/MESSAGE/{msg_id}",
                                token=sessions[reactor_handle]["token"],
                                json_body={"reaction": emoji},
                            )

    print(f"  - {created_posts} novos posts e {created_messages} novas mensagens/respostas inseridos.")


def refresh_recommendations(client: GatewayClient, sessions: dict[str, dict]) -> None:
    print("[7/7] Atualizando recomendações...")
    for ctx in sessions.values():
        try:
            client.request("POST", "/recommendation/refresh", token=ctx["token"])
        except ApiError:
            pass


def main() -> int:
    parser = argparse.ArgumentParser(description="Popula o AbacaChat com usuários, notas, comunidades, posts e threads.")
    parser.add_argument("--url", default=os.getenv("SEED_URL", "http://localhost:3030"))
    parser.add_argument("--password", default=os.getenv("SEED_PASSWORD", "Abaca@123"))
    args = parser.parse_args()

    client = GatewayClient(args.url)
    wait_for_gateway(client)

    sessions = ensure_users(client, args.password)
    topic_by_handle = ensure_topics_and_interests(client, sessions)
    ensure_follows(client, sessions)
    ensure_notes_and_note_reactions(client, sessions)
    communities = ensure_communities(client, sessions, topic_by_handle)
    ensure_posts_polls_and_threads(client, sessions, communities)
    refresh_recommendations(client, sessions)

    print("\nSeed concluído com sucesso!")
    print(f"Senha padrão de todos os usuários seedados: {args.password}")
    print("Contas disponíveis para login (email ou handle):")
    for spec in seed_data.USERS:
        print(f"  - {spec['nickname']:15s} | handle: {spec['handle']:22s} | email: {spec['email']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
