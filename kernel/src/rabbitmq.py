import asyncio
import json
import logging
import os
from datetime import datetime, timezone
from typing import Any

try:
    import aio_pika
except ImportError:  # Permite importar e rodar testes locais sem aio-pika instalado
    aio_pika = None

logger = logging.getLogger(__name__)

RABBITMQ_URL = os.getenv("RABBITMQ_URL", "amqp://guest:guest@localhost:5672/")
EVENTS_EXCHANGE_NAME = os.getenv("RABBITMQ_EXCHANGE_EVENTS", "abacachat.events")
AUDIT_EXCHANGE_NAME = os.getenv("RABBITMQ_EXCHANGE_AUDIT", "audit.exchange")


class KernelMQ:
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
                self.connection = await aio_pika.connect_robust(RABBITMQ_URL)
                self.channel = await self.connection.channel()
                self.events_exchange = await self.channel.declare_exchange(
                    EVENTS_EXCHANGE_NAME,
                    aio_pika.ExchangeType.TOPIC,
                    durable=True,
                )
                self.audit_exchange = await self.channel.declare_exchange(
                    AUDIT_EXCHANGE_NAME,
                    aio_pika.ExchangeType.TOPIC,
                    durable=True,
                )
                logger.info("Kernel conectado ao RabbitMQ.")
                return
            except Exception as exc:
                if attempt == retries:
                    logger.warning(
                        "Não foi possível conectar ao RabbitMQ após %d tentativas (%s). "
                        "O serviço seguirá sem publicação de eventos até reconectar.",
                        retries,
                        exc,
                    )
                    return
                logger.warning(
                    "RabbitMQ indisponível (tentativa %d/%d): %s. Aguardando %.1fs...",
                    attempt,
                    retries,
                    exc,
                    delay_seconds,
                )
                await asyncio.sleep(delay_seconds)

    async def close(self) -> None:
        if self.connection is not None:
            await self.connection.close()
            self.connection = None
            self.channel = None
            self.events_exchange = None
            self.audit_exchange = None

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

    async def publish_room_created(
        self,
        *,
        room_id: str,
        room_name: str,
        creator_id: str,
        creator_name: str,
        member_ids: list[str] | None = None,
    ) -> None:
        await self._publish(
            self.events_exchange,
            "chat.room.created",
            {
                "event": "ROOM_CREATED",
                "roomId": room_id,
                "roomName": room_name,
                "creatorId": creator_id,
                "creatorName": creator_name,
                "memberIds": member_ids or [creator_id],
            },
        )

    async def publish_room_member_joined(
        self,
        *,
        room_id: str,
        room_name: str,
        user_id: str,
    ) -> None:
        await self._publish(
            self.events_exchange,
            "chat.room.member_joined",
            {
                "event": "ROOM_MEMBER_JOINED",
                "roomId": room_id,
                "roomName": room_name,
                "userId": user_id,
            },
        )

    async def publish_room_member_left(
        self,
        *,
        room_id: str,
        user_id: str,
    ) -> None:
        await self._publish(
            self.events_exchange,
            "chat.room.member_left",
            {
                "event": "ROOM_MEMBER_LEFT",
                "roomId": room_id,
                "userId": user_id,
            },
        )

    async def publish_message_created(
        self,
        *,
        message_id: str,
        post_id: str,
        room_id: str,
        room_name: str,
        sender_id: str,
        sender_name: str,
        preview: str,
    ) -> None:
        await self._publish(
            self.events_exchange,
            "chat.message.created",
            {
                "event": "MESSAGE_CREATED",
                "messageId": message_id,
                "postId": post_id,
                "roomId": room_id,
                "roomName": room_name,
                "senderId": sender_id,
                "senderName": sender_name,
                "preview": preview[:80],
            },
        )

    async def publish_event(self, routing_key: str, payload: dict[str, Any]) -> None:
        await self._publish(self.events_exchange, routing_key, payload)

    async def publish_audit(
        self,
        *,
        routing_key: str,
        action: str,
        entity_type: str,
        entity_id: str,
        actor_id: str,
        metadata: dict[str, Any] | None = None,
    ) -> None:
        await self._publish(
            self.audit_exchange,
            routing_key,
            {
                "service": "kernel-service",
                "action": action,
                "entityType": entity_type,
                "entityId": entity_id,
                "actorId": actor_id,
                "metadata": metadata or {},
                "timestamp": datetime.now(timezone.utc).isoformat(),
            },
        )


mq_manager = KernelMQ()
