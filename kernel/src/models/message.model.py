from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict


class Message(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    content: str
    files: bytes | None = None

    sensitive_content: bool = False
    post_id: UUID

    created_at: datetime
    updated_at: datetime
    deleted_at: datetime | None = None