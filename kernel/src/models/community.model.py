from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from src.models.common import Base64Bytes


class CommunityCreate(BaseModel):
    nickname: str = Field(min_length=1, max_length=100)
    handle: str = Field(min_length=1, max_length=50)
    description: str = Field(min_length=1, max_length=5000)
    owner_id: UUID | None = None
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
