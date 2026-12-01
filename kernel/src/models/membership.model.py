from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict


class Membership(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    user_id: UUID
    community_id: UUID

    created_at: datetime
    updated_at: datetime
    deleted_at: datetime | None = None