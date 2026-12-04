import uuid
from datetime import datetime, timezone
from typing import Literal
from sqlalchemy import String, Boolean, DateTime, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column
from pydantic import BaseModel, Field
from app.database import Base


class RecUserDB(Base):
    __tablename__ = "rec_users"

    user_id: Mapped[str] = mapped_column(String(100), primary_key=True)
    handle: Mapped[str | None] = mapped_column(String(100), nullable=True)
    nickname: Mapped[str | None] = mapped_column(String(150), nullable=True)
    active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )


class RecFollowDB(Base):
    __tablename__ = "rec_follows"
    __table_args__ = (UniqueConstraint("follower_id", "followed_id", name="uq_rec_follow"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    follower_id: Mapped[str] = mapped_column(String(100), index=True, nullable=False)
    followed_id: Mapped[str] = mapped_column(String(100), index=True, nullable=False)


class RecUserInterestDB(Base):
    __tablename__ = "rec_user_interests"
    __table_args__ = (UniqueConstraint("user_id", "topic_id", name="uq_rec_user_interest"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    user_id: Mapped[str] = mapped_column(String(100), index=True, nullable=False)
    topic_id: Mapped[str] = mapped_column(String(100), index=True, nullable=False)


class RecRoomMemberDB(Base):
    __tablename__ = "rec_room_members"
    __table_args__ = (UniqueConstraint("room_id", "user_id", name="uq_rec_room_member"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    room_id: Mapped[str] = mapped_column(String(100), index=True, nullable=False)
    room_name: Mapped[str | None] = mapped_column(String(150), nullable=True)
    user_id: Mapped[str] = mapped_column(String(100), index=True, nullable=False)


class RecCommunityTopicDB(Base):
    __tablename__ = "rec_community_topics"
    __table_args__ = (UniqueConstraint("room_id", "topic_id", name="uq_rec_community_topic"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    room_id: Mapped[str] = mapped_column(String(100), index=True, nullable=False)
    topic_id: Mapped[str] = mapped_column(String(100), index=True, nullable=False)


class RecDismissedDB(Base):
    __tablename__ = "rec_dismissed"
    __table_args__ = (UniqueConstraint("user_id", "target_id", "target_type", name="uq_rec_dismissed"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    user_id: Mapped[str] = mapped_column(String(100), index=True, nullable=False)
    target_id: Mapped[str] = mapped_column(String(100), nullable=False)
    target_type: Mapped[str] = mapped_column(String(20), nullable=False)


class UserRecommendationResponse(BaseModel):
    userId: str
    handle: str | None = None
    nickname: str | None = None
    score: int
    mutualFollows: int
    commonInterests: int
    commonRooms: int
    reason: str


class CommunityRecommendationResponse(BaseModel):
    roomId: str
    roomName: str
    score: int
    followedMembersCount: int
    commonTopics: int = 0
    totalMembers: int
    reason: str


class DismissRequest(BaseModel):
    targetId: str = Field(..., min_length=1)
    targetType: Literal["USER", "COMMUNITY"]


class RefreshResponse(BaseModel):
    notified: bool
    recommendation: UserRecommendationResponse | None = None
