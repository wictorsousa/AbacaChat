import base64
import hashlib
import hmac
import json
import os
import time
from dataclasses import dataclass
from uuid import UUID

from fastapi import Header, HTTPException, status

try:
    import jwt as pyjwt
except ImportError:  # Fallback quando PyJWT não estiver instalado no venv local
    pyjwt = None

JWT_SECRET = os.getenv("JWT_SECRET", "dev-jwt-secret-change-in-production-32bytes!")
JWT_ISSUER = os.getenv("JWT_ISSUER", "abacachat-auth")


@dataclass(frozen=True)
class AuthenticatedUser:
    id: UUID
    nickname: str | None = None
    handle: str | None = None
    email: str | None = None

    @property
    def display_name(self) -> str:
        return self.nickname or (f"@{self.handle}" if self.handle else str(self.id))


def _decode_hs256_fallback(token: str, secret: str) -> dict:
    parts = token.split(".")
    if len(parts) != 3:
        raise ValueError("Token JWT malformado")

    header_b64, payload_b64, signature_b64 = parts
    signing_input = f"{header_b64}.{payload_b64}".encode("ascii")

    def _b64url_decode(segment: str) -> bytes:
        padding = "=" * (-len(segment) % 4)
        return base64.urlsafe_b64decode(segment + padding)

    header = json.loads(_b64url_decode(header_b64))
    if header.get("alg") != "HS256":
        raise ValueError("Algoritmo JWT não suportado")

    expected_sig = hmac.new(
        secret.encode("utf-8"),
        signing_input,
        hashlib.sha256,
    ).digest()
    actual_sig = _b64url_decode(signature_b64)
    if not hmac.compare_digest(expected_sig, actual_sig):
        raise ValueError("Assinatura JWT inválida")

    payload = json.loads(_b64url_decode(payload_b64))
    exp = payload.get("exp")
    if isinstance(exp, (int, float)) and exp < time.time():
        raise ValueError("Token JWT expirado")
    iss = payload.get("iss")
    if iss is not None and JWT_ISSUER and iss != JWT_ISSUER:
        raise ValueError("Emissor JWT inválido")
    return payload


def _decode_token(token: str) -> dict | None:
    try:
        if pyjwt is not None:
            payload = pyjwt.decode(
                token,
                JWT_SECRET,
                algorithms=["HS256"],
                options={"verify_aud": False},
            )
            iss = payload.get("iss")
            if iss is not None and JWT_ISSUER and iss != JWT_ISSUER:
                return None
            return payload
        return _decode_hs256_fallback(token, JWT_SECRET)
    except Exception:
        return None


def _parse_uuid(raw: str, detail: str) -> UUID:
    try:
        return UUID(str(raw))
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=detail,
        ) from exc


def get_optional_user(
    x_user_id: str | None = Header(default=None, alias="X-User-Id"),
    x_user_handle: str | None = Header(default=None, alias="X-User-Handle"),
    x_user_nickname: str | None = Header(default=None, alias="X-User-Nickname"),
    x_user_email: str | None = Header(default=None, alias="X-User-Email"),
    authorization: str | None = Header(default=None, alias="Authorization"),
) -> AuthenticatedUser | None:
    if x_user_id:
        return AuthenticatedUser(
            id=_parse_uuid(x_user_id, "Cabeçalho X-User-Id inválido"),
            nickname=x_user_nickname,
            handle=x_user_handle,
            email=x_user_email,
        )

    if authorization and authorization.startswith("Bearer "):
        token = authorization.split(" ", 1)[1].strip()
        payload = _decode_token(token)
        if payload:
            raw_id = payload.get("sub") or payload.get("userId") or payload.get("id")
            if raw_id:
                return AuthenticatedUser(
                    id=_parse_uuid(str(raw_id), "Identificador de usuário inválido no token"),
                    nickname=payload.get("nickname"),
                    handle=payload.get("handle"),
                    email=payload.get("email"),
                )

    return None


def get_current_user(
    x_user_id: str | None = Header(default=None, alias="X-User-Id"),
    x_user_handle: str | None = Header(default=None, alias="X-User-Handle"),
    x_user_nickname: str | None = Header(default=None, alias="X-User-Nickname"),
    x_user_email: str | None = Header(default=None, alias="X-User-Email"),
    authorization: str | None = Header(default=None, alias="Authorization"),
) -> AuthenticatedUser:
    user = get_optional_user(
        x_user_id=x_user_id,
        x_user_handle=x_user_handle,
        x_user_nickname=x_user_nickname,
        x_user_email=x_user_email,
        authorization=authorization,
    )
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Usuário não identificado (X-User-Id ou Bearer Token ausente)",
        )
    return user
