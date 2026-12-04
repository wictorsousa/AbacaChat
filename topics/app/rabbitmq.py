import asyncio
import json
import logging
from datetime import datetime, timezone
from typing import Any

from app.config import settings

try:
    import aio_pika
except ImportError:
    aio_pika = None

logger = logging.getLogger(__name__)


class TopicsMQ:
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
                logger.info("Topics conectado ao RabbitMQ.")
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

    async def publish_user_interest_added(self, user_id: str, topic_id: str) -> None:
        await self._publish(
            self.events_exchange,
            "user.interest.added",
            {"event": "INTEREST_ADDED", "userId": user_id, "topicId": topic_id},
        )

    async def publish_user_interest_removed(self, user_id: str, topic_id: str) -> None:
        await self._publish(
            self.events_exchange,
            "user.interest.removed",
            {"event": "INTEREST_REMOVED", "userId": user_id, "topicId": topic_id},
        )

    async def publish_community_topic_added(self, community_id: str, topic_id: str) -> None:
        await self._publish(
            self.events_exchange,
            "community.topic.added",
            {"event": "COMMUNITY_TOPIC_ADDED", "communityId": community_id, "topicId": topic_id},
        )

    async def publish_community_topic_removed(self, community_id: str, topic_id: str) -> None:
        await self._publish(
            self.events_exchange,
            "community.topic.removed",
            {"event": "COMMUNITY_TOPIC_REMOVED", "communityId": community_id, "topicId": topic_id},
        )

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
                "service": "topics-service",
                "action": action,
                "entityType": entity_type,
                "entityId": entity_id,
                "actorId": actor_id,
                "metadata": metadata or {},
                "timestamp": datetime.now(timezone.utc).isoformat(),
            },
        )


mq_manager = TopicsMQ()
