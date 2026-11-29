import uuid
from datetime import datetime, timezone
from sqlalchemy import String, DateTime, UniqueConstraint, ForeignKey
from sqlalchemy.orm import Mapped, mapped_column
from pydantic import BaseModel, Field
from app.database import Base

class NoteDB(Base):
    __tablename__ = "notes"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    user_id: Mapped[str] = mapped_column(String(100), index=True, nullable=False)
    content: Mapped[str] = mapped_column(String(280), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

class NoteReactionDB(Base):
    __tablename__ = "note_reactions"
    __table_args__ = (UniqueConstraint("note_id", "user_id", name="uq_note_user_reaction"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    note_id: Mapped[str] = mapped_column(String(36), ForeignKey("notes.id", ondelete="CASCADE"), index=True, nullable=False)
    user_id: Mapped[str] = mapped_column(String(100), index=True, nullable=False)
    emoji: Mapped[str] = mapped_column(String(20), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

class NoteCreate(BaseModel):
    content: str = Field(..., min_length=1, max_length=280)

class NoteResponse(BaseModel):
    id: str
    user_id: str
    content: str
    created_at: datetime
    expires_at: datetime

    class Config:
        from_attributes = True

class NoteReactionCreate(BaseModel):
    emoji: str = Field(..., min_length=1, max_length=20)

class NoteReactionResponse(BaseModel):
    id: str
    note_id: str
    user_id: str
    emoji: str
    created_at: datetime

    class Config:
        from_attributes = True