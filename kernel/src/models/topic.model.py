from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class Topic(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    handle: str
    description: str

    icon: bytes | None = None

    slug: str
    followers_count: int = 0

    parent_id: UUID | None = None

    created_at: datetime
    updated_at: datetime
    deleted_at: datetime | None = None