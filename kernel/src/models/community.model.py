import base64
from datetime import datetime
from typing import Annotated
from uuid import UUID

from prisma import fields
from pydantic import BaseModel, BeforeValidator, ConfigDict, Field, PlainSerializer


def _decode_base64(value: object) -> object:
    if isinstance(value, fields.Base64):
        return value.decode()

    if not isinstance(value, str):
        return value

    try:
        return base64.b64decode(value, validate=True)
    except Exception as exc:
        raise ValueError("valor base64 invalido") from exc


def _encode_base64(value: bytes | None) -> str | None:
    if value is None:
        return None
    return base64.b64encode(value).decode("ascii")


Base64Bytes = Annotated[
    bytes,
    BeforeValidator(_decode_base64),
    PlainSerializer(_encode_base64, when_used="json"),
]


class CommunityCreate(BaseModel):
    nickname: str = Field(min_length=1, max_length=100)
    handle: str = Field(min_length=1, max_length=50)
    description: str = Field(min_length=1, max_length=5000)
    owner_id: UUID
    profile: Base64Bytes | None = None
    banner: Base64Bytes | None = None


class CommunityUpdate(BaseModel):
    nickname: str | None = Field(default=None, min_length=1, max_length=100)
    handle: str | None = Field(default=None, min_length=1, max_length=50)
    description: str | None = Field(default=None, min_length=1, max_length=5000)
    profile: Base64Bytes | None = None
    banner: Base64Bytes | None = None


class Community(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    nickname: str
    handle: str
    description: str

    profile: Base64Bytes | None = None
    banner: Base64Bytes | None = None

    slug: str
    user_count: int = 0
    owner_id: UUID

    created_at: datetime
    updated_at: datetime
    deleted_at: datetime | None = None