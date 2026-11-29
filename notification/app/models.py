import uuid
from datetime import datetime, timezone
from sqlalchemy import String, Boolean, DateTime, JSON, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column
from pydantic import BaseModel
from app.database import Base

# Tabela 1: Histórico de alertas do usuário
class NotificationDB(Base):
    __tablename__ = "notifications"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    user_id: Mapped[str] = mapped_column(String(100), index=True, nullable=False)
    type: Mapped[str] = mapped_column(String(50), nullable=False)
    message: Mapped[str] = mapped_column(String(300), nullable=False)
    payload: Mapped[dict] = mapped_column(JSON, default=dict)
    is_read: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

# Tabela 2: Preferência de "sininho" de notas por autor seguido
class NoteSubscriptionDB(Base):
    __tablename__ = "notification_subscriptions"
    __table_args__ = (UniqueConstraint("follower_id", "author_id", name="uq_follower_author"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    follower_id: Mapped[str] = mapped_column(String(100), index=True, nullable=False)
    author_id: Mapped[str] = mapped_column(String(100), index=True, nullable=False)
    notify_notes: Mapped[bool] = mapped_column(Boolean, default=True)

# Tabela 3: Grafo local de seguidores (para notificar criação de comunidades/grupos)
class UserFollowerDB(Base):
    __tablename__ = "user_followers"
    __table_args__ = (UniqueConstraint("follower_id", "followed_id", name="uq_user_follower"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    follower_id: Mapped[str] = mapped_column(String(100), index=True, nullable=False)
    followed_id: Mapped[str] = mapped_column(String(100), index=True, nullable=False)

# Tabela 4: Membros ativos por grupo/comunidade (para notificar mensagens do grupo)
class RoomMemberDB(Base):
    __tablename__ = "room_members"
    __table_args__ = (UniqueConstraint("room_id", "user_id", name="uq_room_member"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    room_id: Mapped[str] = mapped_column(String(100), index=True, nullable=False)
    user_id: Mapped[str] = mapped_column(String(100), index=True, nullable=False)

# Schemas da API
class SubscriptionToggle(BaseModel):
    notify_notes: bool

class SubscriptionResponse(BaseModel):
    follower_id: str
    author_id: str
    notify_notes: bool

    class Config:
        from_attributes = True

class NotificationResponse(BaseModel):
    id: str
    user_id: str
    type: str
    message: str
    payload: dict
    is_read: bool
    created_at: datetime

    class Config:
        from_attributes = True