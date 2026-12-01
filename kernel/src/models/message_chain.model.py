from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict


class MessageChain(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    replied_id: UUID
    replying_id: UUID

    created_at: datetime
    updated_at: datetime
    deleted_at: datetime | None = None