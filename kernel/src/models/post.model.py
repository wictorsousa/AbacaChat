from datetime import datetime
from uuid import UUID
from typing import Any

from pydantic import BaseModel, ConfigDict


class Post(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    title: str
    content: str

    poll: dict[str, Any] | list[Any] | None = None

    sensitive_content: bool = False
    comment_enabled: bool = True

    community_id: UUID
    slug: str

    created_at: datetime
    updated_at: datetime
    deleted_at: datetime | None = None