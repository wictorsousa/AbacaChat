from uuid import UUID
import jwt
from fastapi import Header, HTTPException
from app.config import settings


def _validate_uuid(raw_id: str) -> str:
    try:
        return str(UUID(str(raw_id)))
    except ValueError as exc:
        raise HTTPException(status_code=401, detail="Identificador de usuário inválido") from exc


def get_current_user_id(
    x_user_id: str | None = Header(default=None, alias="X-User-Id"),
    authorization: str | None = Header(default=None, alias="Authorization"),
) -> str:
    if x_user_id:
        return _validate_uuid(x_user_id)

    if authorization and authorization.startswith("Bearer "):
        token = authorization.split(" ", 1)[1]
        try:
            payload = jwt.decode(token, settings.jwt_secret, algorithms=["HS256"])
            user_id = payload.get("sub") or payload.get("userId") or payload.get("id")
            if user_id:
                return _validate_uuid(str(user_id))
        except Exception:
            pass

    raise HTTPException(status_code=401, detail="Usuário não identificado")
