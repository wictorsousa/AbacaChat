import asyncio
import json
import logging
import aio_pika
from datetime import datetime, timezone
from sqlalchemy import select, delete, update

from app.config import settings
from app.database import AsyncSessionLocal
from app.models import (
    RecUserDB,
    RecFollowDB,
    RecUserInterestDB,
    RecRoomMemberDB,
    RecCommunityTopicDB,
    UserRecommendationResponse,
)

logger = logging.getLogger(__name__)


class RecommendationMQ:
    def __init__(self):
        self.connection = None
        self.channel = None
        self.events_exchange = None
        self.audit_exchange = None

    async def connect(self, retries: int = 10, delay_seconds: float = 2.0):
        for attempt in range(1, retries + 1):
            try:
                self.connection = await aio_pika.connect_robust(settings.rabbitmq_url)
                break
            except Exception as exc:
                if attempt == retries:
                    raise
                logger.warning(
                    "RabbitMQ ainda indisponível (tentativa %d/%d): %s. Aguardando %.1fs...",
                    attempt,
                    retries,
                    exc,
                    delay_seconds,
                )
                await asyncio.sleep(delay_seconds)

        self.channel = await self.connection.channel()

        self.events_exchange = await self.channel.declare_exchange(
            "abacachat.events", aio_pika.ExchangeType.TOPIC, durable=True
        )
        self.audit_exchange = await self.channel.declare_exchange(
            "audit.exchange", aio_pika.ExchangeType.TOPIC, durable=True
        )

        queue = await self.channel.declare_queue("recommendation.queue", durable=True)

        # Eventos já publicados pelo user-service (sem precisar alterar o user-service)
        await queue.bind(self.audit_exchange, routing_key="audit.user")

        # Eventos de negócio publicados na abacachat.events (salas/comunidades, tópicos e follows)
        await queue.bind(self.events_exchange, routing_key="chat.room.*")
        await queue.bind(self.events_exchange, routing_key="user.followed")
        await queue.bind(self.events_exchange, routing_key="user.unfollowed")
        await queue.bind(self.events_exchange, routing_key="user.interest.*")
        await queue.bind(self.events_exchange, routing_key="community.topic.*")

    async def _upsert_user(
        self,
        session,
        user_id: str,
        handle: str | None = None,
        nickname: str | None = None,
        active: bool | None = None,
    ):
        if not user_id or user_id == "SYSTEM":
            return
        user = await session.get(RecUserDB, user_id)
        if not user:
            user = RecUserDB(
                user_id=user_id,
                handle=handle,
                nickname=nickname,
                active=True if active is None else active,
                updated_at=datetime.now(timezone.utc),
            )
            session.add(user)
        else:
            if handle:
                user.handle = handle
            if nickname:
                user.nickname = nickname
            if active is not None:
                user.active = active
            user.updated_at = datetime.now(timezone.utc)

    async def _add_follow(self, session, follower_id: str, followed_id: str):
        if not follower_id or not followed_id or follower_id == followed_id:
            return
        res = await session.execute(
            select(RecFollowDB).where(
                RecFollowDB.follower_id == follower_id,
                RecFollowDB.followed_id == followed_id,
            )
        )
        if not res.scalar_one_or_none():
            session.add(RecFollowDB(follower_id=follower_id, followed_id=followed_id))

    async def _remove_follow(self, session, follower_id: str, followed_id: str):
        if not follower_id or not followed_id:
            return
        await session.execute(
            delete(RecFollowDB).where(
                RecFollowDB.follower_id == follower_id,
                RecFollowDB.followed_id == followed_id,
            )
        )

    async def _add_interest(self, session, user_id: str, topic_id: str):
        if not user_id or not topic_id:
            return
        res = await session.execute(
            select(RecUserInterestDB).where(
                RecUserInterestDB.user_id == user_id,
                RecUserInterestDB.topic_id == topic_id,
            )
        )
        if not res.scalar_one_or_none():
            session.add(RecUserInterestDB(user_id=user_id, topic_id=topic_id))

    async def _remove_interest(self, session, user_id: str, topic_id: str):
        if not user_id or not topic_id:
            return
        await session.execute(
            delete(RecUserInterestDB).where(
                RecUserInterestDB.user_id == user_id,
                RecUserInterestDB.topic_id == topic_id,
            )
        )

    async def _add_room_member(
        self, session, room_id: str, user_id: str, room_name: str | None = None
    ):
        if not room_id or not user_id:
            return
        res = await session.execute(
            select(RecRoomMemberDB).where(
                RecRoomMemberDB.room_id == room_id,
                RecRoomMemberDB.user_id == user_id,
            )
        )
        existing = res.scalar_one_or_none()
        if not existing:
            session.add(RecRoomMemberDB(room_id=room_id, room_name=room_name, user_id=user_id))
        elif room_name and not existing.room_name:
            existing.room_name = room_name

    async def _remove_room_member(self, session, room_id: str, user_id: str):
        if not room_id or not user_id:
            return
        await session.execute(
            delete(RecRoomMemberDB).where(
                RecRoomMemberDB.room_id == room_id,
                RecRoomMemberDB.user_id == user_id,
            )
        )

    async def _add_community_topic(self, session, room_id: str, topic_id: str):
        if not room_id or not topic_id:
            return
        res = await session.execute(
            select(RecCommunityTopicDB).where(
                RecCommunityTopicDB.room_id == room_id,
                RecCommunityTopicDB.topic_id == topic_id,
            )
        )
        if not res.scalar_one_or_none():
            session.add(RecCommunityTopicDB(room_id=room_id, topic_id=topic_id))

    async def _remove_community_topic(self, session, room_id: str, topic_id: str):
        if not room_id or not topic_id:
            return
        await session.execute(
            delete(RecCommunityTopicDB).where(
                RecCommunityTopicDB.room_id == room_id,
                RecCommunityTopicDB.topic_id == topic_id,
            )
        )

    async def handle_message(self, data: dict):
        # Eventos do user-service na audit.exchange usam "action"; eventos da abacachat.events usam "event"
        event_type = data.get("event") or data.get("action")
        if not event_type:
            return

        metadata = data.get("metadata") if isinstance(data.get("metadata"), dict) else {}

        async with AsyncSessionLocal() as session:
            if event_type == "USER_CREATED":
                user_id = str(data.get("entityId") or data.get("userId") or "")
                handle = metadata.get("handle") or data.get("handle")
                nickname = metadata.get("nickname") or data.get("nickname")
                await self._upsert_user(session, user_id, handle=handle, nickname=nickname, active=True)

            elif event_type == "USER_UPDATED":
                user_id = str(data.get("entityId") or data.get("userId") or "")
                nickname = metadata.get("nickname") or data.get("nickname")
                handle = metadata.get("handle") or data.get("handle")
                await self._upsert_user(session, user_id, handle=handle, nickname=nickname)

            elif event_type == "USER_DELETED":
                user_id = str(data.get("entityId") or data.get("userId") or "")
                if user_id:
                    await self._upsert_user(session, user_id, active=False)
                    await session.execute(
                        delete(RecFollowDB).where(
                            (RecFollowDB.follower_id == user_id) | (RecFollowDB.followed_id == user_id)
                        )
                    )
                    await session.execute(
                        delete(RecUserInterestDB).where(RecUserInterestDB.user_id == user_id)
                    )
                    await session.execute(
                        delete(RecRoomMemberDB).where(RecRoomMemberDB.user_id == user_id)
                    )

            elif event_type == "USER_FOLLOWED":
                # Formato abacachat.events (followerId, targetUserId) OU audit.exchange (actorId, entityId)
                follower_id = str(data.get("followerId") or data.get("actorId") or "")
                followed_id = str(data.get("targetUserId") or data.get("entityId") or "")
                follower_handle = metadata.get("followerHandle") or data.get("followerName")
                following_handle = metadata.get("followingHandle")
                await self._upsert_user(session, follower_id, handle=follower_handle)
                await self._upsert_user(session, followed_id, handle=following_handle)
                await self._add_follow(session, follower_id, followed_id)

            elif event_type == "USER_UNFOLLOWED":
                follower_id = str(
                    data.get("followerId") or metadata.get("followerId") or data.get("actorId") or ""
                )
                followed_id = str(
                    data.get("targetUserId") or metadata.get("followingId") or data.get("entityId") or ""
                )
                await self._remove_follow(session, follower_id, followed_id)

            elif event_type == "INTEREST_ADDED":
                user_id = str(metadata.get("userId") or data.get("userId") or data.get("actorId") or "")
                topic_id = str(metadata.get("topicId") or data.get("topicId") or "")
                await self._upsert_user(session, user_id)
                await self._add_interest(session, user_id, topic_id)

            elif event_type == "INTEREST_REMOVED":
                user_id = str(metadata.get("userId") or data.get("userId") or data.get("actorId") or "")
                topic_id = str(metadata.get("topicId") or data.get("topicId") or "")
                await self._remove_interest(session, user_id, topic_id)

            elif event_type == "ROOM_CREATED":
                room_id = str(data.get("roomId") or "")
                room_name = data.get("roomName")
                creator_id = data.get("creatorId")
                member_ids = set(str(uid) for uid in data.get("memberIds", []) if uid)
                if creator_id:
                    member_ids.add(str(creator_id))
                for uid in member_ids:
                    await self._upsert_user(session, uid)
                    await self._add_room_member(session, room_id, uid, room_name)

            elif event_type == "ROOM_MEMBER_JOINED":
                room_id = str(data.get("roomId") or "")
                room_name = data.get("roomName")
                user_id = str(data.get("userId") or "")
                await self._upsert_user(session, user_id)
                await self._add_room_member(session, room_id, user_id, room_name)

            elif event_type == "ROOM_MEMBER_LEFT":
                room_id = str(data.get("roomId") or "")
                user_id = str(data.get("userId") or "")
                await self._remove_room_member(session, room_id, user_id)

            elif event_type == "ROOM_UPDATED":
                room_id = str(data.get("roomId") or data.get("entityId") or "")
                room_name = data.get("roomName") or data.get("nickname")
                if room_id and room_name:
                    await session.execute(
                        update(RecRoomMemberDB)
                        .where(RecRoomMemberDB.room_id == room_id)
                        .values(room_name=room_name)
                    )

            elif event_type == "ROOM_DELETED":
                room_id = str(data.get("roomId") or data.get("entityId") or "")
                if room_id:
                    await session.execute(
                        delete(RecRoomMemberDB).where(RecRoomMemberDB.room_id == room_id)
                    )
                    await session.execute(
                        delete(RecCommunityTopicDB).where(RecCommunityTopicDB.room_id == room_id)
                    )

            elif event_type == "COMMUNITY_TOPIC_ADDED":
                room_id = str(data.get("communityId") or data.get("roomId") or "")
                topic_id = str(metadata.get("topicId") or data.get("topicId") or "")
                await self._add_community_topic(session, room_id, topic_id)

            elif event_type == "COMMUNITY_TOPIC_REMOVED":
                room_id = str(data.get("communityId") or data.get("roomId") or "")
                topic_id = str(metadata.get("topicId") or data.get("topicId") or "")
                await self._remove_community_topic(session, room_id, topic_id)

            await session.commit()

    async def publish_recommendation_created(
        self, user_id: str, rec: UserRecommendationResponse
    ):
        if not self.events_exchange:
            return
        display_name = f"@{rec.handle}" if rec.handle else (rec.nickname or rec.userId)
        payload = {
            "event": "RECOMMENDATION_CREATED",
            "userId": user_id,
            "recommendedUserId": rec.userId,
            "recommendedUserName": display_name,
            "reason": rec.reason,
        }
        await self.events_exchange.publish(
            aio_pika.Message(
                body=json.dumps(payload).encode(),
                content_type="application/json",
                delivery_mode=aio_pika.DeliveryMode.PERSISTENT,
            ),
            routing_key="recommendation.created",
        )

    async def start(self):
        queue = await self.channel.get_queue("recommendation.queue")
        async with queue.iterator() as queue_iter:
            async for message in queue_iter:
                async with message.process():
                    try:
                        data = json.loads(message.body.decode())
                        await self.handle_message(data)
                    except Exception as exc:
                        logger.warning("Erro ao processar mensagem no recommendation.queue: %s", exc)

    async def close(self):
        if self.connection:
            await self.connection.close()


recommendation_mq = RecommendationMQ()
