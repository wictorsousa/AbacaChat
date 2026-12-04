import base64
import hashlib
import hmac
import json
import time
from dataclasses import dataclass
from uuid import UUID

from fastapi import Header, HTTPException, status

from app.config import settings

try:
    import jwt as pyjwt
except ImportError:
    pyjwt = None


@dataclass(frozen=True)
class AuthenticatedUser:
    id: str
    nickname: str | None = None
    handle: str | None = None

    @property
    def display_name(self) -> str:
        return self.nickname or (f"@{self.handle}" if self.handle else self.id)


def _decode_hs256_fallback(token: str, secret: str) -> dict:
    parts = token.split(".")
    if len(parts) != 3:
        raise ValueError("Token JWT malformado")

    header_b64, payload_b64, signature_b64 = parts

    def _b64url_decode(segment: str) -> bytes:
        padding = "=" * (-len(segment) % 4)
        return base64.urlsafe_b64decode(segment + padding)

    header = json.loads(_b64url_decode(header_b64))
    if header.get("alg") != "HS256":
        raise ValueError("Algoritmo JWT não suportado")

    expected_sig = hmac.new(
        secret.encode("utf-8"),
        f"{header_b64}.{payload_b64}".encode("ascii"),
        hashlib.sha256,
    ).digest()
    if not hmac.compare_digest(expected_sig, _b64url_decode(signature_b64)):
        raise ValueError("Assinatura JWT inválida")

    payload = json.loads(_b64url_decode(payload_b64))
    exp = payload.get("exp")
    if isinstance(exp, (int, float)) and exp < time.time():
        raise ValueError("Token JWT expirado")
    return payload


def _parse_uuid(raw: str) -> str:
    try:
        return str(UUID(str(raw)))
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Identificador de usuário inválido",
        ) from exc


def get_optional_user(
    x_user_id: str | None = Header(default=None, alias="X-User-Id"),
    x_user_nickname: str | None = Header(default=None, alias="X-User-Nickname"),
    x_user_handle: str | None = Header(default=None, alias="X-User-Handle"),
    authorization: str | None = Header(default=None, alias="Authorization"),
) -> AuthenticatedUser | None:
    if x_user_id:
        return AuthenticatedUser(
            id=_parse_uuid(x_user_id),
            nickname=x_user_nickname,
            handle=x_user_handle,
        )

    if authorization and authorization.startswith("Bearer "):
        token = authorization.split(" ", 1)[1].strip()
        try:
            payload = (
                pyjwt.decode(
                    token,
                    settings.jwt_secret,
                    algorithms=["HS256"],
                    options={"verify_aud": False},
                )
                if pyjwt is not None
                else _decode_hs256_fallback(token, settings.jwt_secret)
            )
            user_id = payload.get("sub") or payload.get("userId") or payload.get("id")
            if user_id:
                return AuthenticatedUser(
                    id=_parse_uuid(str(user_id)),
                    nickname=payload.get("nickname"),
                    handle=payload.get("handle"),
                )
        except HTTPException:
            raise
        except Exception:
            pass

    return None


def get_current_user(
    x_user_id: str | None = Header(default=None, alias="X-User-Id"),
    x_user_nickname: str | None = Header(default=None, alias="X-User-Nickname"),
    x_user_handle: str | None = Header(default=None, alias="X-User-Handle"),
    authorization: str | None = Header(default=None, alias="Authorization"),
) -> AuthenticatedUser:
    user = get_optional_user(
        x_user_id=x_user_id,
        x_user_nickname=x_user_nickname,
        x_user_handle=x_user_handle,
        authorization=authorization,
    )
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Usuário não identificado (X-User-Id ou Bearer Token ausente)",
        )
    return user
