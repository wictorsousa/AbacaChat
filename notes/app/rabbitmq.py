import os
import json
import aio_pika
from datetime import datetime, timezone
from sqlalchemy import delete
from app.database import AsyncSessionLocal
from app.models import NoteDB

RABBITMQ_URL = os.getenv("RABBITMQ_URL", "amqp://guest:guest@localhost:5672/")
NOTE_TTL_MS = int(os.getenv("NOTE_TTL_MS", "86400000"))  # 24 horas padrão

class RabbitMQManager:
    def __init__(self):
        self.connection = None
        self.channel = None
        self.events_exchange = None
        self.audit_exchange = None

    async def publish_note_reacted(self, note_id: str, note_author_id: str, reactor_id: str, emoji: str):
            payload = {
                "event": "NOTE_REACTED",
                "noteId": note_id,
                "noteAuthorId": note_author_id,
                "reactorId": reactor_id,
                "emoji": emoji,
                "timestamp": datetime.now(timezone.utc).isoformat(),
            }
            await self.events_exchange.publish(
                aio_pika.Message(body=json.dumps(payload).encode()),
                routing_key="note.reacted",
            )

    async def connect(self):
        self.connection = await aio_pika.connect_robust(RABBITMQ_URL)
        self.channel = await self.connection.channel()

        # Exchange principal de eventos de negócio (consumida por Notification)
        self.events_exchange = await self.channel.declare_exchange(
            "abacachat.events", aio_pika.ExchangeType.TOPIC, durable=True
        )

        # Exchange de auditoria já usada pelo grupo
        self.audit_exchange = await self.channel.declare_exchange(
            "audit.exchange", aio_pika.ExchangeType.TOPIC, durable=True
        )

        # Fila final, onde a nota cai após 24h
        expire_queue = await self.channel.declare_queue("notes.expire.queue", durable=True)
        await expire_queue.bind(self.events_exchange, routing_key="note.expired.trigger")

        # Fila de espera 
        await self.channel.declare_queue(
            "notes.delay.queue",
            durable=True,
            arguments={
                "x-message-ttl": NOTE_TTL_MS,
                "x-dead-letter-exchange": "abacachat.events",
                "x-dead-letter-routing-key": "note.expired.trigger",
            },
        )

    async def publish_note_created(self, note: NoteDB):
        payload = {
            "event": "NOTE_CREATED",
            "noteId": note.id,
            "authorId": note.user_id,
            "content": note.content,
            "createdAt": note.created_at.isoformat(),
            "expiresAt": note.expires_at.isoformat(),
        }
        # 1. Avisa serviço de Notificações (para seguidores que ativaram o sino)
        await self.events_exchange.publish(
            aio_pika.Message(body=json.dumps(payload).encode(), delivery_mode=aio_pika.DeliveryMode.PERSISTENT),
            routing_key="note.created",
        )
        # 2. Avisa serviço de Auditoria
        await self.audit_exchange.publish(
            aio_pika.Message(body=json.dumps(payload).encode(), delivery_mode=aio_pika.DeliveryMode.PERSISTENT),
            routing_key="audit.note.created",
        )
        # 3. Coloca na fila de espera de 24h
        delay_payload = json.dumps({"noteId": note.id, "userId": note.user_id}).encode()
        await self.channel.default_exchange.publish(
            aio_pika.Message(body=delay_payload, delivery_mode=aio_pika.DeliveryMode.PERSISTENT),
            routing_key="notes.delay.queue",
        )

    async def publish_audit(self, routing_key: str, payload: dict):
        await self.audit_exchange.publish(
            aio_pika.Message(body=json.dumps(payload).encode(), delivery_mode=aio_pika.DeliveryMode.PERSISTENT),
            routing_key=routing_key,
        )

    async def start_expiration_worker(self):
        queue = await self.channel.get_queue("notes.expire.queue")
        async with queue.iterator() as queue_iter:
            async for message in queue_iter:
                async with message.process():
                    data = json.loads(message.body.decode())
                    note_id = data["noteId"]
                    user_id = data["userId"]

                    async with AsyncSessionLocal() as session:
                        result = await session.execute(delete(NoteDB).where(NoteDB.id == note_id))
                        await session.commit()

                        if result.rowcount > 0:
                            await self.publish_audit(
                                "audit.note.expired",
                                {"event": "NOTE_EXPIRED", "noteId": note_id, "userId": user_id},
                            )

    async def close(self):
        if self.connection:
            await self.connection.close()

mq_manager = RabbitMQManager()