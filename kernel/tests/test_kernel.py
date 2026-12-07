import base64
import hashlib
import hmac
import json
import sys
import time
import unittest
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import uuid4

from fastapi.testclient import TestClient
from prisma import fields
from prisma.errors import UniqueViolationError

import src.database as database_module
import src.server as server_module
from src.auth import JWT_SECRET
from src.rabbitmq import mq_manager
from src.server import app


def _make_jwt(sub: str, nickname: str = "User Test") -> str:
    header = base64.urlsafe_b64encode(json.dumps({"alg": "HS256", "typ": "JWT"}).encode()).rstrip(b"=")
    payload = base64.urlsafe_b64encode(
        json.dumps({"sub": sub, "nickname": nickname, "exp": int(time.time()) + 3600}).encode()
    ).rstrip(b"=")
    signing_input = header + b"." + payload
    sig = base64.urlsafe_b64encode(
        hmac.new(JWT_SECRET.encode("utf-8"), signing_input, hashlib.sha256).digest()
    ).rstrip(b"=")
    return f"{header.decode()}.{payload.decode()}.{sig.decode()}"


class InMemoryDB:
    def __init__(self) -> None:
        self.communities: dict[str, SimpleNamespace] = {}
        self.memberships: dict[str, SimpleNamespace] = {}
        self.posts: dict[str, SimpleNamespace] = {}
        self.poll_votes: dict[str, SimpleNamespace] = {}
        self.messages: dict[str, SimpleNamespace] = {}
        self.message_chains: dict[str, SimpleNamespace] = {}

        self.community = _CommunityTable(self)
        self.membership = _MembershipTable(self)
        self.post = _PostTable(self)
        self.pollvote = _PollVoteTable(self)
        self.message = _MessageTable(self)
        self.message_chain = _MessageChainTable(self)

    async def connect(self) -> None:
        return None

    async def disconnect(self) -> None:
        return None

    @asynccontextmanager
    async def tx(self):
        yield self


class _CommunityTable:
    def __init__(self, store: InMemoryDB) -> None:
        self.store = store

    async def create(self, data: dict) -> SimpleNamespace:
        for existing in self.store.communities.values():
            if existing.handle == data["handle"] or existing.slug == data["slug"]:
                raise UniqueViolationError({"user_facing_error": {"message": "unique"}})
        now = datetime.now(timezone.utc)
        record = SimpleNamespace(
            id=str(uuid4()),
            nickname=data["nickname"],
            handle=data["handle"],
            description=data["description"],
            profile=data.get("profile"),
            banner=data.get("banner"),
            slug=data["slug"],
            user_count=data.get("user_count", 0),
            owner_id=data["owner_id"],
            created_at=now,
            updated_at=now,
            deleted_at=None,
        )
        self.store.communities[record.id] = record
        return record

    async def find_first(self, where: dict) -> SimpleNamespace | None:
        for item in self.store.communities.values():
            if "id" in where and item.id != where["id"]:
                continue
            if "deleted_at" in where and item.deleted_at != where["deleted_at"]:
                continue
            return item
        return None

    async def find_many(self, where: dict, skip: int = 0, take: int = 50, order: dict | None = None):
        items = list(self.store.communities.values())
        if "deleted_at" in where:
            items = [i for i in items if i.deleted_at == where["deleted_at"]]
        if "OR" in where:
            term = where["OR"][0]["nickname"]["contains"].lower()
            items = [i for i in items if term in i.nickname.lower() or term in i.handle.lower()]
        items.sort(key=lambda x: x.created_at, reverse=True)
        return items[skip : skip + take]

    async def update(self, where: dict, data: dict) -> SimpleNamespace | None:
        item = self.store.communities.get(where["id"])
        if item is None:
            return None
        for key, value in data.items():
            if key == "user_count" and isinstance(value, dict) and "increment" in value:
                item.user_count += value["increment"]
            else:
                setattr(item, key, value)
        item.updated_at = datetime.now(timezone.utc)
        return item


class _MembershipTable:
    def __init__(self, store: InMemoryDB) -> None:
        self.store = store

    async def create(self, data: dict) -> SimpleNamespace:
        now = datetime.now(timezone.utc)
        record = SimpleNamespace(
            id=str(uuid4()),
            user_id=data["user_id"],
            community_id=data["community_id"],
            created_at=now,
            updated_at=now,
            deleted_at=None,
        )
        self.store.memberships[record.id] = record
        return record

    async def find_unique(self, where: dict) -> SimpleNamespace | None:
        key = where["community_id_user_id"]
        for m in self.store.memberships.values():
            if m.community_id == key["community_id"] and m.user_id == key["user_id"]:
                return m
        return None

    async def find_first(self, where: dict) -> SimpleNamespace | None:
        for m in self.store.memberships.values():
            if "community_id" in where and m.community_id != where["community_id"]:
                continue
            if "user_id" in where and m.user_id != where["user_id"]:
                continue
            if "deleted_at" in where and m.deleted_at != where["deleted_at"]:
                continue
            return m
        return None

    async def find_many(self, where: dict, skip: int = 0, take: int = 50, order: dict | None = None):
        items = [
            m
            for m in self.store.memberships.values()
            if m.community_id == where["community_id"] and m.deleted_at == where.get("deleted_at")
        ]
        items.sort(key=lambda x: x.created_at)
        return items[skip : skip + take]

    async def update(self, where: dict, data: dict) -> SimpleNamespace | None:
        item = self.store.memberships.get(where["id"])
        if item is None:
            return None
        for key, value in data.items():
            setattr(item, key, value)
        item.updated_at = datetime.now(timezone.utc)
        return item

    async def update_many(self, where: dict, data: dict) -> None:
        for item in self.store.memberships.values():
            if item.community_id == where["community_id"] and item.deleted_at == where.get("deleted_at"):
                for key, value in data.items():
                    setattr(item, key, value)


class _PostTable:
    def __init__(self, store: InMemoryDB) -> None:
        self.store = store

    async def create(self, data: dict) -> SimpleNamespace:
        now = datetime.now(timezone.utc)
        poll_val = data.get("poll")
        if isinstance(poll_val, fields.Json):
            poll_val = poll_val.data
        record = SimpleNamespace(
            id=str(uuid4()),
            title=data["title"],
            content=data["content"],
            files=data.get("files"),
            poll=poll_val,
            sensitive_content=data.get("sensitive_content", False),
            comment_enabled=data.get("comment_enabled", True),
            community_id=data["community_id"],
            author_id=data["author_id"],
            slug=data["slug"],
            created_at=now,
            updated_at=now,
            deleted_at=None,
            community=None,
        )
        self.store.posts[record.id] = record
        return record

    async def find_first(self, where: dict, include: dict | None = None) -> SimpleNamespace | None:
        for item in self.store.posts.values():
            if "id" in where and item.id != where["id"]:
                continue
            if "deleted_at" in where and item.deleted_at != where["deleted_at"]:
                continue
            if include and include.get("community"):
                item.community = self.store.communities.get(item.community_id)
            return item
        return None

    async def find_many(self, where: dict, skip: int = 0, take: int = 50, order: dict | None = None):
        items = list(self.store.posts.values())
        if "deleted_at" in where:
            items = [i for i in items if i.deleted_at == where["deleted_at"]]
        if "community_id" in where:
            items = [i for i in items if i.community_id == where["community_id"]]
        items.sort(key=lambda x: x.created_at, reverse=True)
        return items[skip : skip + take]

    async def update(self, where: dict, data: dict) -> SimpleNamespace | None:
        item = self.store.posts.get(where["id"])
        if item is None:
            return None
        for key, value in data.items():
            setattr(item, key, value)
        item.updated_at = datetime.now(timezone.utc)
        return item

    async def update_many(self, where: dict, data: dict) -> None:
        for item in self.store.posts.values():
            if item.community_id == where["community_id"] and item.deleted_at == where.get("deleted_at"):
                for key, value in data.items():
                    setattr(item, key, value)


class _PollVoteTable:
    def __init__(self, store: InMemoryDB) -> None:
        self.store = store

    async def create(self, data: dict) -> SimpleNamespace:
        for existing in self.store.poll_votes.values():
            if existing.post_id == data["post_id"] and existing.user_id == data["user_id"]:
                raise UniqueViolationError({"user_facing_error": {"message": "unique vote per user"}})
        now = datetime.now(timezone.utc)
        record = SimpleNamespace(
            id=str(uuid4()),
            post_id=data["post_id"],
            user_id=data["user_id"],
            option_id=data["option_id"],
            created_at=now,
            updated_at=now,
        )
        self.store.poll_votes[record.id] = record
        return record

    async def find_unique(self, where: dict):
        composite = where.get("post_id_user_id")
        if composite:
            for existing in self.store.poll_votes.values():
                if (
                    existing.post_id == composite["post_id"]
                    and existing.user_id == composite["user_id"]
                ):
                    return existing
            return None
        record_id = where.get("id")
        return self.store.poll_votes.get(record_id)

    async def update(self, where: dict, data: dict) -> SimpleNamespace:
        record = self.store.poll_votes[where["id"]]
        for key, value in data.items():
            setattr(record, key, value)
        record.updated_at = datetime.now(timezone.utc)
        return record

    async def find_many(self, where: dict):
        post_filter = where.get("post_id")
        if isinstance(post_filter, dict) and "in" in post_filter:
            allowed = set(post_filter["in"])
            return [v for v in self.store.poll_votes.values() if v.post_id in allowed]
        return [v for v in self.store.poll_votes.values() if v.post_id == post_filter]


class _MessageTable:
    def __init__(self, store: InMemoryDB) -> None:
        self.store = store

    async def create(self, data: dict) -> SimpleNamespace:
        now = datetime.now(timezone.utc)
        record = SimpleNamespace(
            id=str(uuid4()),
            content=data["content"],
            files=data.get("files"),
            sensitive_content=data.get("sensitive_content", False),
            post_id=data["post_id"],
            author_id=data["author_id"],
            created_at=now,
            updated_at=now,
            deleted_at=None,
            replying_chains=[],
            post=None,
        )
        self.store.messages[record.id] = record
        return record

    def _attach_relations(self, item: SimpleNamespace, include: dict | None):
        if not include:
            return item
        if include.get("replying_chains"):
            item.replying_chains = [
                c for c in self.store.message_chains.values() if c.replying_id == item.id
            ]
        if include.get("post"):
            post = self.store.posts.get(item.post_id)
            if post is not None:
                post.community = self.store.communities.get(post.community_id)
            item.post = post
        return item

    async def find_first(self, where: dict, include: dict | None = None) -> SimpleNamespace | None:
        for item in self.store.messages.values():
            if "id" in where and item.id != where["id"]:
                continue
            if "post_id" in where and item.post_id != where["post_id"]:
                continue
            if "deleted_at" in where and item.deleted_at != where["deleted_at"]:
                continue
            return self._attach_relations(item, include)
        return None

    async def find_many(
        self,
        where: dict,
        include: dict | None = None,
        skip: int = 0,
        take: int = 50,
        order: dict | None = None,
    ):
        items = [
            self._attach_relations(m, include)
            for m in self.store.messages.values()
            if m.post_id == where["post_id"] and m.deleted_at == where.get("deleted_at")
        ]
        items.sort(key=lambda x: x.created_at)
        return items[skip : skip + take]

    async def update(self, where: dict, data: dict, include: dict | None = None) -> SimpleNamespace | None:
        item = self.store.messages.get(where["id"])
        if item is None:
            return None
        for key, value in data.items():
            setattr(item, key, value)
        item.updated_at = datetime.now(timezone.utc)
        return self._attach_relations(item, include)

    async def update_many(self, where: dict, data: dict) -> None:
        for item in self.store.messages.values():
            if item.post_id == where["post_id"] and item.deleted_at == where.get("deleted_at"):
                for key, value in data.items():
                    setattr(item, key, value)


class _MessageChainTable:
    def __init__(self, store: InMemoryDB) -> None:
        self.store = store

    async def create(self, data: dict) -> SimpleNamespace:
        now = datetime.now(timezone.utc)
        record = SimpleNamespace(
            id=str(uuid4()),
            replied_id=data["replied_id"],
            replying_id=data["replying_id"],
            created_at=now,
            updated_at=now,
            deleted_at=None,
        )
        self.store.message_chains[record.id] = record
        return record

    async def update_many(self, where: dict, data: dict) -> None:
        for item in self.store.message_chains.values():
            if "OR" in where:
                matches = any(
                    (cond.get("replied_id") == item.replied_id)
                    or (cond.get("replying_id") == item.replying_id)
                    for cond in where["OR"]
                )
                if not matches:
                    continue
            if item.deleted_at == where.get("deleted_at"):
                for key, value in data.items():
                    setattr(item, key, value)


class KernelApiTests(unittest.TestCase):
    def setUp(self) -> None:
        self.fake_db = InMemoryDB()
        database_module.db = self.fake_db
        server_module.db = self.fake_db
        for mod_name in (
            "community_controller",
            "membership_controller",
            "post_controller",
            "message_controller",
        ):
            if mod_name in sys.modules:
                sys.modules[mod_name].db = self.fake_db

        mq_manager.connect = AsyncMock()
        mq_manager.close = AsyncMock()
        mq_manager.publish_room_created = AsyncMock()
        mq_manager.publish_room_member_joined = AsyncMock()
        mq_manager.publish_room_member_left = AsyncMock()
        mq_manager.publish_message_created = AsyncMock()
        mq_manager.publish_audit = AsyncMock()

        self.owner_id = str(uuid4())
        self.member_id = str(uuid4())
        self.outsider_id = str(uuid4())
        self.client = TestClient(app)

    def test_health(self) -> None:
        resp = self.client.get("/health")
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json(), {"status": "ok", "service": "kernel"})

    def test_full_community_post_poll_and_message_flow(self) -> None:
        # 1. Criar comunidade (via X-User-Id)
        comm_resp = self.client.post(
            "/communities",
            headers={"X-User-Id": self.owner_id, "X-User-Nickname": "Owner"},
            json={
                "nickname": "Sistemas Distribuídos",
                "handle": "sd-2026",
                "description": "Comunidade da disciplina",
            },
        )
        self.assertEqual(comm_resp.status_code, 201)
        comm = comm_resp.json()
        self.assertEqual(comm["owner_id"], self.owner_id)
        self.assertEqual(comm["user_count"], 1)
        mq_manager.publish_room_created.assert_awaited_once()

        # 2. Outro usuário tenta postar sem ser membro -> 403
        forbidden_post = self.client.post(
            "/posts",
            headers={"X-User-Id": self.member_id},
            json={
                "title": "Sem acesso",
                "content": "Teste",
                "community_id": comm["id"],
            },
        )
        self.assertEqual(forbidden_post.status_code, 403)

        # 3. Outro usuário entra na comunidade (via Bearer JWT fallback)
        token = _make_jwt(self.member_id, "Membro")
        join_resp = self.client.post(
            f"/communities/{comm['id']}/join",
            headers={"Authorization": f"Bearer {token}"},
        )
        self.assertEqual(join_resp.status_code, 201)
        mq_manager.publish_room_member_joined.assert_awaited_once()

        # Entrar novamente -> 409
        dup_join = self.client.post(
            f"/communities/{comm['id']}/join",
            headers={"X-User-Id": self.member_id},
        )
        self.assertEqual(dup_join.status_code, 409)

        # 4. Criar post com enquete e anexo PDF Base64
        pdf_b64 = base64.b64encode(b"%PDF-1.4\ntest").decode("ascii")
        post_resp = self.client.post(
            "/posts",
            headers={"X-User-Id": self.owner_id},
            json={
                "title": "Qual melhor horário?",
                "content": "Escolham um horário para a reunião",
                "files": pdf_b64,
                "community_id": comm["id"],
                "poll": {
                    "question": "Melhor dia?",
                    "options": [{"text": "Terça"}, {"text": "Quinta"}],
                    "expires_at": (datetime.now(timezone.utc) + timedelta(days=1)).isoformat(),
                },
            },
        )
        self.assertEqual(post_resp.status_code, 201)
        post = post_resp.json()
        self.assertEqual(post["author_id"], self.owner_id)
        self.assertEqual(post["files"], pdf_b64)
        self.assertEqual(post["poll"]["total_votes"], 0)
        self.assertEqual(len(post["poll"]["options"]), 2)

        # 5. Votar na enquete (1 voto por usuário)
        vote_resp = self.client.post(
            f"/posts/{post['id']}/poll/vote",
            headers={"X-User-Id": self.member_id},
            json={"option_id": "opt_1"},
        )
        self.assertEqual(vote_resp.status_code, 201)
        poll_view = vote_resp.json()
        self.assertEqual(poll_view["total_votes"], 1)
        self.assertEqual(poll_view["user_vote"], "opt_1")
        self.assertEqual(poll_view["options"][0]["votes"], 1)

        # Segundo voto do mesmo usuário em outra opção -> troca o voto mantendo 1 voto total
        switch_vote = self.client.post(
            f"/posts/{post['id']}/poll/vote",
            headers={"X-User-Id": self.member_id},
            json={"option_id": "opt_2"},
        )
        self.assertEqual(switch_vote.status_code, 201)
        switched_poll = switch_vote.json()
        self.assertEqual(switched_poll["total_votes"], 1)
        self.assertEqual(switched_poll["user_vote"], "opt_2")
        votes_by_opt = {opt["id"]: opt["votes"] for opt in switched_poll["options"]}
        self.assertEqual(votes_by_opt, {"opt_1": 0, "opt_2": 1})

        # 6. Mensagens e thread (Message_Chain)
        msg1_resp = self.client.post(
            f"/posts/{post['id']}/messages",
            headers={"X-User-Id": self.owner_id, "X-User-Nickname": "Owner"},
            json={"content": "Prefiro quinta"},
        )
        self.assertEqual(msg1_resp.status_code, 201)
        msg1 = msg1_resp.json()
        mq_manager.publish_message_created.assert_awaited_once()

        msg2_resp = self.client.post(
            f"/posts/{post['id']}/messages",
            headers={"X-User-Id": self.member_id, "X-User-Nickname": "Membro"},
            json={"content": "Concordo!", "reply_to_id": msg1["id"]},
        )
        self.assertEqual(msg2_resp.status_code, 201)
        msg2 = msg2_resp.json()
        self.assertEqual(msg2["reply_to_ids"], [msg1["id"]])

        # Listar mensagens do post
        list_msgs = self.client.get(f"/posts/{post['id']}/messages")
        self.assertEqual(list_msgs.status_code, 200)
        self.assertEqual(len(list_msgs.json()), 2)

        # Usuário de fora não pode editar mensagem nem post
        patch_forbidden = self.client.patch(
            f"/messages/{msg2['id']}",
            headers={"X-User-Id": self.outsider_id},
            json={"content": "Hack"},
        )
        self.assertEqual(patch_forbidden.status_code, 403)

        # Sair da comunidade
        leave_resp = self.client.delete(
            f"/communities/{comm['id']}/leave",
            headers={"X-User-Id": self.member_id},
        )
        self.assertEqual(leave_resp.status_code, 204)
        mq_manager.publish_room_member_left.assert_awaited_once()

        # Verificar user_count decrementado
        comm_after = self.client.get(f"/communities/{comm['id']}")
        self.assertEqual(comm_after.status_code, 200)
        self.assertEqual(comm_after.json()["user_count"], 1)

        # Soft delete do post oculta o post e suas mensagens
        del_post = self.client.delete(
            f"/posts/{post['id']}",
            headers={"X-User-Id": self.owner_id},
        )
        self.assertEqual(del_post.status_code, 204)
        self.assertEqual(self.client.get(f"/posts/{post['id']}").status_code, 404)
        self.assertEqual(self.client.get(f"/messages/{msg1['id']}").status_code, 404)

    def test_expired_poll_and_disabled_comments(self) -> None:
        comm = self.client.post(
            "/communities",
            headers={"X-User-Id": self.owner_id},
            json={"nickname": "Teste", "handle": "teste", "description": "Desc"},
        ).json()

        post = self.client.post(
            "/posts",
            headers={"X-User-Id": self.owner_id},
            json={
                "title": "Enquete expirada",
                "content": "Conteúdo",
                "community_id": comm["id"],
                "comment_enabled": False,
                "poll": {
                    "question": "Pergunta?",
                    "options": [{"text": "Sim"}, {"text": "Não"}],
                    "expires_at": (datetime.now(timezone.utc) - timedelta(minutes=5)).isoformat(),
                },
            },
        ).json()

        expired_vote = self.client.post(
            f"/posts/{post['id']}/poll/vote",
            headers={"X-User-Id": self.owner_id},
            json={"option_id": "opt_1"},
        )
        self.assertEqual(expired_vote.status_code, 400)

        disabled_comment = self.client.post(
            f"/posts/{post['id']}/messages",
            headers={"X-User-Id": self.owner_id},
            json={"content": "Comentário"},
        )
        self.assertEqual(disabled_comment.status_code, 403)


if __name__ == "__main__":
    unittest.main()
