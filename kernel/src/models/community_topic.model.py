from datetime import datetime
from uuid import UUID
from pydantic import BaseModel, ConfigDict


class CommunityTopic(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    community_id: UUID
    topic_id: UUID

    created_at: datetime
    updated_at: datetime
    deleted_at: datetime | None = None