from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from src.models.common import Base64Bytes


class PollOptionInput(BaseModel):
    text: str = Field(min_length=1, max_length=200)


class PollCreate(BaseModel):
    question: str = Field(min_length=1, max_length=300)
    options: list[PollOptionInput] = Field(min_length=2, max_length=10)
    expires_at: datetime | None = None


class PollOptionResult(BaseModel):
    id: str
    text: str
    votes: int = 0


class PollView(BaseModel):
    question: str
    options: list[PollOptionResult]
    total_votes: int = 0
    expires_at: datetime | None = None
    user_vote: str | None = None


class PollVoteCreate(BaseModel):
    option_id: str = Field(min_length=1, max_length=64)


class PostCreate(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    title: str = Field(min_length=1, max_length=200)
    content: str = Field(min_length=1, max_length=20000)
    files: Base64Bytes | None = None

    poll: PollCreate | None = None

    sensitive_content: bool = False
    comment_enabled: bool = True

    community_id: UUID


class PostUpdate(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    title: str | None = Field(default=None, min_length=1, max_length=200)
    content: str | None = Field(default=None, min_length=1, max_length=20000)
    files: Base64Bytes | None = None

    sensitive_content: bool | None = None
    comment_enabled: bool | None = None


class Post(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    title: str
    content: str
    files: Base64Bytes | None = None

    poll: PollView | None = None

    sensitive_content: bool = False
    comment_enabled: bool = True

    community_id: UUID
    author_id: UUID
    slug: str

    created_at: datetime
    updated_at: datetime
    deleted_at: datetime | None = None
