from datetime import datetime, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from prisma import fields

from src.auth import AuthenticatedUser, get_current_user
from src.database import db
from src.models import Message, MessageCreate, MessageUpdate
from src.rabbitmq import mq_manager

router = APIRouter(tags=["messages"])


def _to_message_schema(record) -> Message:
    chains = getattr(record, "replying_chains", None) or []
    reply_to_ids = [
        UUID(chain.replied_id)
        for chain in chains
        if getattr(chain, "deleted_at", None) is None
    ]
    return Message(
        id=UUID(record.id),
        content=record.content,
        files=record.files,
        sensitive_content=record.sensitive_content,
        post_id=UUID(record.post_id),
        author_id=UUID(record.author_id),
        reply_to_ids=reply_to_ids,
        created_at=record.created_at,
        updated_at=record.updated_at,
        deleted_at=record.deleted_at,
    )


async def _get_active_post_with_community(post_id: UUID):
    post = await db.post.find_first(
        where={"id": str(post_id), "deleted_at": None},
        include={"community": True},
    )
    if post is None or post.community is None or post.community.deleted_at is not None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Post não encontrado",
        )
    return post


async def _get_active_message(message_id: UUID, include_post: bool = False):
    include: dict = {"replying_chains": True}
    if include_post:
        include["post"] = {"include": {"community": True}}

    message = await db.message.find_first(
        where={"id": str(message_id), "deleted_at": None},
        include=include,
    )
    if message is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Mensagem não encontrada",
        )
    return message


@router.post(
    "/posts/{post_id}/messages",
    response_model=Message,
    status_code=status.HTTP_201_CREATED,
)
async def create_message(
    post_id: UUID,
    payload: MessageCreate,
    user: AuthenticatedUser = Depends(get_current_user),
) -> Message:
    post = await _get_active_post_with_community(post_id)
    if not post.comment_enabled:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Comentários estão desabilitados neste post",
        )

    user_id = str(user.id)
    community = post.community
    if community.owner_id != user_id:
        membership = await db.membership.find_first(
            where={
                "community_id": community.id,
                "user_id": user_id,
                "deleted_at": None,
            },
        )
        if membership is None:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Usuário precisa ser membro da comunidade para comentar",
            )

    reply_to_id = str(payload.reply_to_id) if payload.reply_to_id else None
    if reply_to_id is not None:
        replied = await db.message.find_first(
            where={"id": reply_to_id, "post_id": post.id, "deleted_at": None},
        )
        if replied is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Mensagem respondida não encontrada neste post",
            )

    create_data: dict = {
        "content": payload.content,
        "sensitive_content": payload.sensitive_content,
        "post_id": post.id,
        "author_id": user_id,
    }
    if payload.files is not None:
        create_data["files"] = fields.Base64.encode(payload.files)

    async with db.tx() as tx:
        created = await tx.message.create(data=create_data)
        if reply_to_id is not None:
            await tx.message_chain.create(
                data={"replied_id": reply_to_id, "replying_id": created.id},
            )

    hydrated = await _get_active_message(UUID(created.id))

    await mq_manager.publish_message_created(
        message_id=created.id,
        post_id=post.id,
        room_id=community.id,
        room_name=community.nickname,
        sender_id=user_id,
        sender_name=user.display_name,
        preview=payload.content,
    )
    await mq_manager.publish_audit(
        routing_key="audit.kernel.message",
        action="MESSAGE_CREATED",
        entity_type="MESSAGE",
        entity_id=created.id,
        actor_id=user_id,
        metadata={
            "postId": post.id,
            "communityId": community.id,
            "replyToId": reply_to_id,
        },
    )

    return _to_message_schema(hydrated)


@router.get("/posts/{post_id}/messages", response_model=list[Message])
async def list_post_messages(
    post_id: UUID,
    skip: int = Query(0, ge=0),
    take: int = Query(50, ge=1, le=100),
) -> list[Message]:
    await _get_active_post_with_community(post_id)
    messages = await db.message.find_many(
        where={"post_id": str(post_id), "deleted_at": None},
        include={"replying_chains": True},
        skip=skip,
        take=take,
        order={"created_at": "asc"},
    )
    return [_to_message_schema(msg) for msg in messages]


@router.get("/messages/{message_id}", response_model=Message)
async def get_message(message_id: UUID) -> Message:
    message = await _get_active_message(message_id)
    return _to_message_schema(message)


@router.patch("/messages/{message_id}", response_model=Message)
async def update_message(
    message_id: UUID,
    payload: MessageUpdate,
    user: AuthenticatedUser = Depends(get_current_user),
) -> Message:
    current = await _get_active_message(message_id, include_post=True)
    user_id = str(user.id)
    if current.author_id != user_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Apenas o autor da mensagem pode editá-la",
        )

    data = payload.model_dump(exclude_unset=True)
    for field in ("content", "sensitive_content"):
        if field in data and data[field] is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"{field} não pode ser nulo",
            )

    if not data:
        return _to_message_schema(current)

    updated = await db.message.update(
        where={"id": str(message_id)},
        data=data,
        include={"replying_chains": True},
    )
    if updated is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Mensagem não encontrada",
        )

    community_id = current.post.community_id if current.post else None
    await mq_manager.publish_event(
        "chat.message.updated",
        {
            "event": "MESSAGE_UPDATED",
            "messageId": updated.id,
            "postId": current.post_id,
            "roomId": community_id,
            "senderId": user_id,
        },
    )
    await mq_manager.publish_audit(
        routing_key="audit.kernel.message",
        action="MESSAGE_UPDATED",
        entity_type="MESSAGE",
        entity_id=updated.id,
        actor_id=user_id,
        metadata={
            "postId": current.post_id,
            "communityId": community_id,
            "updatedFields": list(data.keys()),
        },
    )

    return _to_message_schema(updated)


@router.delete("/messages/{message_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_message(
    message_id: UUID,
    user: AuthenticatedUser = Depends(get_current_user),
) -> Response:
    current = await _get_active_message(message_id, include_post=True)
    user_id = str(user.id)
    community_owner_id = (
        current.post.community.owner_id
        if current.post and current.post.community
        else None
    )
    if current.author_id != user_id and community_owner_id != user_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Apenas o autor ou o criador da comunidade pode remover a mensagem",
        )

    now = datetime.now(timezone.utc)
    async with db.tx() as tx:
        await tx.message.update(
            where={"id": str(message_id)},
            data={"deleted_at": now},
        )
        await tx.message_chain.update_many(
            where={
                "OR": [
                    {"replied_id": str(message_id)},
                    {"replying_id": str(message_id)},
                ],
                "deleted_at": None,
            },
            data={"deleted_at": now},
        )

    community_id = current.post.community_id if current.post else None
    await mq_manager.publish_event(
        "chat.message.deleted",
        {
            "event": "MESSAGE_DELETED",
            "messageId": str(message_id),
            "postId": current.post_id,
            "roomId": community_id,
            "actorId": user_id,
        },
    )
    await mq_manager.publish_audit(
        routing_key="audit.kernel.message",
        action="MESSAGE_DELETED",
        entity_type="MESSAGE",
        entity_id=str(message_id),
        actor_id=user_id,
        metadata={"postId": current.post_id, "communityId": community_id},
    )

    return Response(status_code=status.HTTP_204_NO_CONTENT)
