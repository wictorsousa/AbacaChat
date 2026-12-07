import asyncio
import json
import logging
import aio_pika
from sqlalchemy import select, delete
from app.config import settings
from app.database import AsyncSessionLocal
from app.models import NotificationDB, NoteSubscriptionDB, UserFollowerDB, RoomMemberDB
from app.realtime import realtime_publisher

logger = logging.getLogger(__name__)


class NotificationConsumer:
    def __init__(self):
        self.connection = None
        self.channel = None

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

        events_exchange = await self.channel.declare_exchange(
            "abacachat.events", aio_pika.ExchangeType.TOPIC, durable=True
        )

        queue = await self.channel.declare_queue("notification.queue", durable=True)

        await queue.bind(events_exchange, routing_key="note.created")
        await queue.bind(events_exchange, routing_key="chat.message.*")
        await queue.bind(events_exchange, routing_key="chat.room.*")
        await queue.bind(events_exchange, routing_key="user.followed")
        await queue.bind(events_exchange, routing_key="user.unfollowed")
        await queue.bind(events_exchange, routing_key="recommendation.created")
        await queue.bind(events_exchange, routing_key="note.reacted")

    async def _create_and_push(
        self, session, user_id: str, notif_type: str, message: str, payload: dict
    ):
        notif = NotificationDB(
            user_id=user_id,
            type=notif_type,
            message=message,
            payload=payload,
        )
        session.add(notif)
        await session.commit()
        await session.refresh(notif)

        await realtime_publisher.push_to_user(
            user_id,
            {
                "id": notif.id,
                "type": notif.type,
                "message": notif.message,
                "payload": notif.payload,
                "is_read": notif.is_read,
                "created_at": notif.created_at.isoformat(),
            },
        )

    # 1. Nova Nota (apenas seguidores que ativaram o sininho)
    async def handle_note_created(self, data: dict):
        author_id = data["authorId"]
        note_id = data["noteId"]
        preview = data.get("content", "")[:60]

        async with AsyncSessionLocal() as session:
            stmt = select(NoteSubscriptionDB.follower_id).where(
                NoteSubscriptionDB.author_id == author_id,
                NoteSubscriptionDB.notify_notes.is_(True),
            )
            result = await session.execute(stmt)
            followers = result.scalars().all()

            for follower_id in followers:
                if follower_id == author_id:
                    continue
                await self._create_and_push(
                    session=session,
                    user_id=follower_id,
                    notif_type="NEW_NOTE",
                    message=f'Publicou uma nova nota: "{preview}"',
                    payload={"noteId": note_id, "authorId": author_id},
                )

    # 2. Nova Mensagem (Direta ou em Grupo/Comunidade)
    async def handle_chat_message(self, data: dict):
        sender_id = data.get("senderId")
        sender_name = data.get("senderName", "Alguém")
        room_id = data.get("roomId")
        room_name = data.get("roomName")
        recipient_id = data.get("recipientId")
        preview = data.get("preview", "Nova mensagem")

        async with AsyncSessionLocal() as session:
            # Caso A: Mensagem em Grupo ou Comunidade -> notifica todos os membros ativos
            if room_id:
                stmt = select(RoomMemberDB.user_id).where(RoomMemberDB.room_id == room_id)
                result = await session.execute(stmt)
                members = result.scalars().all()

                label = f' em "{room_name}"' if room_name else " no grupo"
                for member_id in members:
                    if member_id == sender_id:
                        continue
                    await self._create_and_push(
                        session=session,
                        user_id=member_id,
                        notif_type="GROUP_MESSAGE",
                        message=f"{sender_name}{label}: {preview}",
                        payload={
                            "messageId": data.get("messageId"),
                            "roomId": room_id,
                            "senderId": sender_id,
                        },
                    )
    # 3. Reação em Mensagem
    async def handle_message_reacted(self, data: dict):
        author_id = data.get("messageAuthorId")
        reactor_id = data.get("reactorId")
        reactor_name = data.get("reactorName", "Alguém")
        reaction = data.get("emoji") or data.get("reaction")

        if not author_id or author_id == reactor_id or not reaction:
            return

        async with AsyncSessionLocal() as session:
            await self._create_and_push(
                session=session,
                user_id=author_id,
                notif_type="MESSAGE_REACTION",
                message=f"{reactor_name} reagiu com {reaction} à sua mensagem",
                payload={
                    "messageId": data.get("messageId"),
                    "roomId": data.get("roomId"),
                    "reactorId": reactor_id,
                    "reaction": reaction,
                },
            )

    # 4. Reação em Nota
    async def handle_note_reacted(self, data: dict):
        author_id = data.get("noteAuthorId")
        reactor_id = data.get("reactorId")
        reaction = data.get("emoji") or data.get("reaction")

        if not author_id or author_id == reactor_id or not reaction:
            return

        async with AsyncSessionLocal() as session:
            await self._create_and_push(
                session=session,
                user_id=author_id,
                notif_type="NOTE_REACTION",
                message=f"{reactor_id} reagiu com {reaction} à sua nota",
                payload={
                    "noteId": data.get("noteId"),
                    "reactorId": reactor_id,
                    "reaction": reaction,
                },
            )

    # 5. Criação de Grupo / Comunidade (notifica membros adicionados + seguidores do criador)
    async def handle_room_created(self, data: dict):
        room_id = data.get("roomId")
        room_name = data.get("roomName", "Nova comunidade")
        creator_id = data.get("creatorId")
        creator_name = data.get("creatorName", "Alguém")
        member_ids = set(data.get("memberIds", []))

        if not room_id:
            return

        if creator_id:
            member_ids.add(creator_id)

        async with AsyncSessionLocal() as session:
            # Registra todos os membros iniciais na tabela local
            for uid in member_ids:
                exists = await session.execute(
                    select(RoomMemberDB).where(
                        RoomMemberDB.room_id == room_id, RoomMemberDB.user_id == uid
                    )
                )
                if not exists.scalar_one_or_none():
                    session.add(RoomMemberDB(room_id=room_id, user_id=uid))
            await session.commit()

            # Busca os seguidores do criador
            followers = []
            if creator_id:
                res = await session.execute(
                    select(UserFollowerDB.follower_id).where(
                        UserFollowerDB.followed_id == creator_id
                    )
                )
                followers = res.scalars().all()

            notified = set()

            # Notifica membros adicionados diretamente
            for member_id in member_ids:
                if member_id == creator_id:
                    continue
                notified.add(member_id)
                await self._create_and_push(
                    session=session,
                    user_id=member_id,
                    notif_type="GROUP_ADDED",
                    message=f'{creator_name} adicionou você a "{room_name}"',
                    payload={"roomId": room_id, "creatorId": creator_id},
                )

            # Notifica seguidores do criador que ainda não foram notificados como membros
            for follower_id in followers:
                if follower_id == creator_id or follower_id in notified:
                    continue
                await self._create_and_push(
                    session=session,
                    user_id=follower_id,
                    notif_type="COMMUNITY_CREATED",
                    message=f'{creator_name} criou a comunidade "{room_name}"',
                    payload={"roomId": room_id, "creatorId": creator_id},
                )

    # 6. Entrada / Saída de Usuário em Grupo ou Comunidade (e remoção da comunidade)
    async def handle_room_membership(self, event: str, data: dict):
        room_id = data.get("roomId") or data.get("entityId")
        if event == "ROOM_DELETED":
            if not room_id:
                return
            async with AsyncSessionLocal() as session:
                await session.execute(
                    delete(RoomMemberDB).where(RoomMemberDB.room_id == room_id)
                )
                await session.commit()
            return

        user_id = data.get("userId")
        if not room_id or not user_id:
            return

        async with AsyncSessionLocal() as session:
            if event == "ROOM_MEMBER_JOINED":
                exists = await session.execute(
                    select(RoomMemberDB).where(
                        RoomMemberDB.room_id == room_id, RoomMemberDB.user_id == user_id
                    )
                )
                if not exists.scalar_one_or_none():
                    session.add(RoomMemberDB(room_id=room_id, user_id=user_id))
                    await session.commit()
            elif event == "ROOM_MEMBER_LEFT":
                await session.execute(
                    delete(RoomMemberDB).where(
                        RoomMemberDB.room_id == room_id, RoomMemberDB.user_id == user_id
                    )
                )
                await session.commit()

    # 7. Novo Seguidor
    async def handle_user_followed(self, data: dict):
        target_user_id = data.get("targetUserId")
        follower_id = data.get("followerId")
        follower_name = data.get("followerName", "Alguém")

        if not target_user_id or not follower_id or target_user_id == follower_id:
            return

        async with AsyncSessionLocal() as session:
            exists = await session.execute(
                select(UserFollowerDB).where(
                    UserFollowerDB.follower_id == follower_id,
                    UserFollowerDB.followed_id == target_user_id,
                )
            )
            if not exists.scalar_one_or_none():
                session.add(
                    UserFollowerDB(follower_id=follower_id, followed_id=target_user_id)
                )
                await session.commit()

            await self._create_and_push(
                session=session,
                user_id=target_user_id,
                notif_type="NEW_FOLLOWER",
                message=f"{follower_name} começou a seguir você",
                payload={"followerId": follower_id},
            )

    async def handle_user_unfollowed(self, data: dict):
        target_user_id = data.get("targetUserId")
        follower_id = data.get("followerId")

        if not target_user_id or not follower_id:
            return

        async with AsyncSessionLocal() as session:
            await session.execute(
                delete(UserFollowerDB).where(
                    UserFollowerDB.follower_id == follower_id,
                    UserFollowerDB.followed_id == target_user_id,
                )
            )
            await session.commit()

    # 8. Nova Recomendação de usuários
    async def handle_recommendation_created(self, data: dict):
        user_id = data.get("userId")
        rec_user_id = data.get("recommendedUserId")
        rec_user_name = data.get("recommendedUserName", "um novo contato")

        if not user_id or not rec_user_id:
            return

        async with AsyncSessionLocal() as session:
            await self._create_and_push(
                session=session,
                user_id=user_id,
                notif_type="NEW_RECOMMENDATION",
                message=f"Sugestão de conexão: {rec_user_name}",
                payload={
                    "recommendedUserId": rec_user_id,
                    "reason": data.get("reason", ""),
                },
            )

    async def start(self):
        queue = await self.channel.get_queue("notification.queue")
        async with queue.iterator() as queue_iter:
            async for message in queue_iter:
                async with message.process():
                    try:
                        data = json.loads(message.body.decode())
                        event = data.get("event")

                        if event == "NOTE_CREATED":
                            await self.handle_note_created(data)
                        elif event == "MESSAGE_CREATED":
                            await self.handle_chat_message(data)
                        elif event == "MESSAGE_REACTED":
                            await self.handle_message_reacted(data)
                        elif event == "ROOM_CREATED":
                            await self.handle_room_created(data)
                        elif event in ("ROOM_MEMBER_JOINED", "ROOM_MEMBER_LEFT", "ROOM_DELETED"):
                            await self.handle_room_membership(event, data)
                        elif event == "USER_FOLLOWED":
                            await self.handle_user_followed(data)
                        elif event == "USER_UNFOLLOWED":
                            await self.handle_user_unfollowed(data)
                        elif event == "RECOMMENDATION_CREATED":
                            await self.handle_recommendation_created(data)
                        elif event == "NOTE_REACTED":
                            await self.handle_note_reacted(data)
                    except Exception as exc:
                        logger.warning("Erro ao processar evento de notificação: %s", exc)

    async def close(self):
        if self.connection:
            await self.connection.close()


notification_consumer = NotificationConsumer()