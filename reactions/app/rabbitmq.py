import asyncio
import json
import logging
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import delete

from app.config import settings
from app.database import AsyncSessionLocal
from app.models import ReactionDB, ReactionTargetMetaDB

try:
    import aio_pika
except ImportError:
    aio_pika = None

logger = logging.getLogger(__name__)


class ReactionsMQ:
    def __init__(self) -> None:
        self.connection = None
        self.channel = None
        self.events_exchange = None
        self.audit_exchange = None

    async def connect(self, retries: int = 5, delay_seconds: float = 2.0) -> None:
        if aio_pika is None:
            logger.warning("aio-pika não instalado; mensageria RabbitMQ desabilitada.")
            return

        for attempt in range(1, retries + 1):
            try:
                self.connection = await aio_pika.connect_robust(settings.rabbitmq_url)
                self.channel = await self.connection.channel()
                self.events_exchange = await self.channel.declare_exchange(
                    settings.rabbitmq_exchange_events,
                    aio_pika.ExchangeType.TOPIC,
                    durable=True,
                )
                self.audit_exchange = await self.channel.declare_exchange(
                    settings.rabbitmq_exchange_audit,
                    aio_pika.ExchangeType.TOPIC,
                    durable=True,
                )

                queue = await self.channel.declare_queue("reactions.queue", durable=True)
                await queue.bind(self.events_exchange, routing_key="note.created")
                await queue.bind(self.events_exchange, routing_key="note.expired.trigger")
                await queue.bind(self.events_exchange, routing_key="chat.message.created")
                await queue.bind(self.events_exchange, routing_key="chat.room.created")
                await queue.bind(self.audit_exchange, routing_key="audit.kernel.#")
                await queue.bind(self.audit_exchange, routing_key="audit.note.#")
                await queue.bind(self.audit_exchange, routing_key="audit.topics.#")

                logger.info("Reactions conectado ao RabbitMQ.")
                return
            except Exception as exc:
                if attempt == retries:
                    logger.warning("RabbitMQ indisponível (%s); seguindo sem eventos.", exc)
                    return
                await asyncio.sleep(delay_seconds)

    async def close(self) -> None:
        if self.connection is not None:
            await self.connection.close()
            self.connection = None
            self.channel = None
            self.events_exchange = None
            self.audit_exchange = None

    async def _upsert_meta(
        self,
        session,
        *,
        target_type: str,
        target_id: str,
        author_id: str | None = None,
        room_id: str | None = None,
        expires_at: datetime | None = None,
        deleted: bool | None = None,
    ) -> None:
        if not target_id:
            return
        meta = await session.get(ReactionTargetMetaDB, (target_type, target_id))
        if meta is None:
            meta = ReactionTargetMetaDB(
                target_type=target_type,
                target_id=target_id,
                author_id=author_id,
                room_id=room_id,
                expires_at=expires_at,
                deleted=bool(deleted) if deleted is not None else False,
            )
            session.add(meta)
        else:
            if author_id:
                meta.author_id = author_id
            if room_id:
                meta.room_id = room_id
            if expires_at is not None:
                meta.expires_at = expires_at
            if deleted is not None:
                meta.deleted = deleted

    async def _mark_deleted(self, session, target_type: str, target_id: str) -> None:
        if not target_id:
            return
        await self._upsert_meta(session, target_type=target_type, target_id=target_id, deleted=True)
        await session.execute(
            delete(ReactionDB).where(
                ReactionDB.target_type == target_type,
                ReactionDB.target_id == target_id,
            )
        )

    async def handle_event(self, data: dict[str, Any]) -> None:
        event_type = data.get("event") or data.get("action")
        if not event_type and "noteId" in data:
            # Payload do delay queue de expiração de notas: {"noteId": ..., "userId": ...}
            async with AsyncSessionLocal() as session:
                await self._mark_deleted(session, "NOTE", str(data.get("noteId") or ""))
                await session.commit()
            return
        if not event_type:
            return

        async with AsyncSessionLocal() as session:
            if event_type == "NOTE_CREATED":
                expires_raw = data.get("expiresAt")
                expires_at = datetime.fromisoformat(expires_raw) if expires_raw else None
                await self._upsert_meta(
                    session,
                    target_type="NOTE",
                    target_id=str(data.get("noteId") or ""),
                    author_id=str(data.get("authorId") or "") or None,
                    expires_at=expires_at,
                    deleted=False,
                )
            elif event_type == "MESSAGE_CREATED":
                await self._upsert_meta(
                    session,
                    target_type="MESSAGE",
                    target_id=str(data.get("messageId") or ""),
                    author_id=str(data.get("senderId") or "") or None,
                    room_id=str(data.get("roomId") or "") or None,
                    deleted=False,
                )
            elif event_type == "ROOM_CREATED":
                await self._upsert_meta(
                    session,
                    target_type="COMMUNITY",
                    target_id=str(data.get("roomId") or ""),
                    author_id=str(data.get("creatorId") or "") or None,
                    deleted=False,
                )
            elif event_type == "POST_CREATED":
                await self._upsert_meta(
                    session,
                    target_type="POST",
                    target_id=str(data.get("entityId") or ""),
                    author_id=str(data.get("actorId") or "") or None,
                    deleted=False,
                )
            elif event_type in ("NOTE_EXPIRED", "NOTE_DELETED"):
                note_id = str(data.get("noteId") or data.get("entityId") or "")
                await self._mark_deleted(session, "NOTE", note_id)
            elif event_type == "POST_DELETED":
                await self._mark_deleted(session, "POST", str(data.get("entityId") or ""))
            elif event_type == "MESSAGE_DELETED":
                await self._mark_deleted(session, "MESSAGE", str(data.get("entityId") or ""))
            elif event_type == "COMMUNITY_DELETED":
                await self._mark_deleted(session, "COMMUNITY", str(data.get("entityId") or ""))
            elif event_type == "TOPIC_DELETED":
                await self._mark_deleted(session, "TOPIC", str(data.get("entityId") or data.get("topicId") or ""))

            await session.commit()

    async def start(self) -> None:
        if self.channel is None:
            return
        queue = await self.channel.get_queue("reactions.queue")
        async with queue.iterator() as queue_iter:
            async for message in queue_iter:
                async with message.process():
                    try:
                        data = json.loads(message.body.decode("utf-8"))
                        await self.handle_event(data)
                    except Exception as exc:
                        logger.warning("Erro ao processar evento em reactions.queue: %s", exc)

    async def _publish(self, exchange, routing_key: str, payload: dict[str, Any]) -> None:
        if exchange is None or aio_pika is None:
            return
        try:
            await exchange.publish(
                aio_pika.Message(
                    body=json.dumps(payload).encode("utf-8"),
                    content_type="application/json",
                    delivery_mode=aio_pika.DeliveryMode.PERSISTENT,
                ),
                routing_key=routing_key,
            )
        except Exception as exc:
            logger.warning("Falha ao publicar evento '%s': %s", routing_key, exc)

    async def publish_note_reacted(
        self,
        *,
        note_id: str,
        note_author_id: str,
        reactor_id: str,
        emoji: str,
    ) -> None:
        await self._publish(
            self.events_exchange,
            "note.reacted",
            {
                "event": "NOTE_REACTED",
                "noteId": note_id,
                "noteAuthorId": note_author_id,
                "reactorId": reactor_id,
                "emoji": emoji,
                "timestamp": datetime.now(timezone.utc).isoformat(),
            },
        )

    async def publish_message_reacted(
        self,
        *,
        message_id: str,
        room_id: str | None,
        message_author_id: str,
        reactor_id: str,
        reactor_name: str,
        emoji: str,
    ) -> None:
        await self._publish(
            self.events_exchange,
            "chat.message.reacted",
            {
                "event": "MESSAGE_REACTED",
                "messageId": message_id,
                "roomId": room_id,
                "messageAuthorId": message_author_id,
                "reactorId": reactor_id,
                "reactorName": reactor_name,
                "emoji": emoji,
                "timestamp": datetime.now(timezone.utc).isoformat(),
            },
        )

    async def publish_reaction_changed(
        self,
        *,
        action: str,
        target_type: str,
        target_id: str,
        actor_id: str,
        reaction: str | None = None,
    ) -> None:
        await self._publish(
            self.events_exchange,
            "reaction.changed",
            {
                "event": "REACTION_CHANGED",
                "action": action,
                "targetType": target_type,
                "targetId": target_id,
                "actorId": actor_id,
                "reaction": reaction,
                "timestamp": datetime.now(timezone.utc).isoformat(),
            },
        )

    async def publish_audit(
        self,
        *,
        action: str,
        target_type: str,
        target_id: str,
        reaction_id: str,
        actor_id: str,
        reaction: str | None = None,
    ) -> None:
        await self._publish(
            self.audit_exchange,
            "audit.reactions",
            {
                "service": "reactions-service",
                "action": action,
                "entityType": target_type,
                "entityId": target_id,
                "actorId": actor_id,
                "metadata": {
                    "reactionId": reaction_id,
                    **({"reaction": reaction} if reaction is not None else {}),
                },
                "timestamp": datetime.now(timezone.utc).isoformat(),
            },
        )


mq_manager = ReactionsMQ()
