from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from src.models.common import Base64Bytes


class MessageCreate(BaseModel):
    content: str = Field(min_length=1, max_length=10000)
    files: Base64Bytes | None = None
    sensitive_content: bool = False
    reply_to_id: UUID | None = None


class MessageUpdate(BaseModel):
    content: str | None = Field(default=None, min_length=1, max_length=10000)
    sensitive_content: bool | None = None


class Message(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    content: str
    files: Base64Bytes | None = None

    sensitive_content: bool = False
    post_id: UUID
    author_id: UUID
    reply_to_ids: list[UUID] = Field(default_factory=list)

    created_at: datetime
    updated_at: datetime
    deleted_at: datetime | None = None
