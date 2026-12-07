import os
import asyncio
from datetime import datetime, timedelta, timezone
from contextlib import asynccontextmanager
from fastapi import FastAPI, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, delete

from app.database import engine, Base, get_db
from app.models import (
    NoteDB,
    NoteCreate,
    NoteResponse,
)
from app.auth import get_current_user_id
from app.rabbitmq import mq_manager

NOTE_TTL_MS = int(os.getenv("NOTE_TTL_MS", "86400000"))


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Cria tabelas no PostgreSQL
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    # Conecta no RabbitMQ e inicia o worker de expiração em background
    await mq_manager.connect()
    worker_task = asyncio.create_task(mq_manager.start_expiration_worker())

    yield

    worker_task.cancel()
    await mq_manager.close()


app = FastAPI(title="AbacaChat - User Notes Service", lifespan=lifespan)


@app.get("/health")
async def health():
    return {"status": "ok", "service": "notes"}


@app.post("/", response_model=NoteResponse, status_code=201)
async def create_note(
    payload: NoteCreate,
    user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
):
    now = datetime.now(timezone.utc)
    expires_at = now + timedelta(milliseconds=NOTE_TTL_MS)

    note = NoteDB(user_id=user_id, content=payload.content, created_at=now, expires_at=expires_at)
    db.add(note)
    await db.commit()
    await db.refresh(note)

    await mq_manager.publish_note_created(note)
    return note


@app.get("/", response_model=list[NoteResponse])
async def list_active_notes(
    author_id: str | None = None,
    user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
):
    now = datetime.now(timezone.utc)
    query = select(NoteDB).where(NoteDB.expires_at > now).order_by(NoteDB.created_at.desc())

    if author_id:
        query = query.where(NoteDB.user_id == author_id)

    result = await db.execute(query)
    return result.scalars().all()


@app.delete("/{note_id}", status_code=204)
async def delete_note(
    note_id: str,
    user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        delete(NoteDB).where(NoteDB.id == note_id, NoteDB.user_id == user_id)
    )
    await db.commit()

    if result.rowcount == 0:
        raise HTTPException(status_code=404, detail="Nota não encontrada ou não pertence a você")

    await mq_manager.publish_note_removed("NOTE_DELETED", note_id, user_id)
    await mq_manager.publish_audit_event(
        "audit.note.deleted",
        "NOTE_DELETED",
        note_id,
        user_id,
    )
