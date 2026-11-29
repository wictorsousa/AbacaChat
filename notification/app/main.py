import asyncio
from contextlib import asynccontextmanager
from fastapi import FastAPI, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, update

from app.database import engine, Base, get_db
from app.models import (
    NotificationDB,
    NoteSubscriptionDB,
    NotificationResponse,
    SubscriptionToggle,
    SubscriptionResponse,
)
from app.auth import get_current_user_id
from app.realtime import realtime_publisher
from app.consumer import notification_consumer


@asynccontextmanager
async def lifespan(app: FastAPI):
    # 1. Cria as tabelas no PostgreSQL caso não existam
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    # 2. Conecta ao Redis Pub/Sub e RabbitMQ
    await realtime_publisher.connect()
    await notification_consumer.connect()
    consumer_task = asyncio.create_task(notification_consumer.start())

    yield

    # 3. Encerra conexões com segurança ao desligar o container
    consumer_task.cancel()
    await notification_consumer.close()
    await realtime_publisher.close()


app = FastAPI(title="AbacaChat - Notification Service", lifespan=lifespan)


@app.get("/health")
async def health():
    return {"status": "ok", "service": "notification"}


# 1. Listar notificações do usuário logado
@app.get("/", response_model=list[NotificationResponse])
async def list_notifications(
    unread_only: bool = False,
    user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
):
    query = (
        select(NotificationDB)
        .where(NotificationDB.user_id == user_id)
        .order_by(NotificationDB.created_at.desc())
    )
    if unread_only:
        query = query.where(NotificationDB.is_read.is_(False))

    result = await db.execute(query)
    return result.scalars().all()


# 2. Marcar notificação como lida
@app.patch("/{notification_id}/read", status_code=204)
async def mark_as_read(
    notification_id: str,
    user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        update(NotificationDB)
        .where(NotificationDB.id == notification_id, NotificationDB.user_id == user_id)
        .values(is_read=True)
    )
    await db.commit()

    if result.rowcount == 0:
        raise HTTPException(status_code=404, detail="Notificação não encontrada")


# 3. Ativar ou desativar o "sininho" de notas de um usuário seguido
@app.put("/subscriptions/{author_id}", response_model=SubscriptionResponse)
async def toggle_note_subscription(
    author_id: str,
    body: SubscriptionToggle,
    user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
):
    if author_id == user_id:
        raise HTTPException(
            status_code=400, detail="Não é possível assinar notificações das próprias notas"
        )

    stmt = select(NoteSubscriptionDB).where(
        NoteSubscriptionDB.follower_id == user_id,
        NoteSubscriptionDB.author_id == author_id,
    )
    result = await db.execute(stmt)
    sub = result.scalar_one_or_none()

    if sub:
        sub.notify_notes = body.notify_notes
    else:
        sub = NoteSubscriptionDB(
            follower_id=user_id, author_id=author_id, notify_notes=body.notify_notes
        )
        db.add(sub)

    await db.commit()
    await db.refresh(sub)
    return sub