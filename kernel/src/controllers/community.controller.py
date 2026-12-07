from datetime import datetime, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from prisma import fields
from prisma.errors import UniqueViolationError

from src.auth import AuthenticatedUser, get_current_user
from src.database import db
from src.models import Community, CommunityCreate, CommunityUpdate
from src.rabbitmq import mq_manager
from src.utils import generate_slug

router = APIRouter(prefix="/communities", tags=["communities"])


def _encode_media_for_prisma(data: dict) -> dict:
    for field in ("profile", "banner"):
        if data.get(field) is not None:
            data[field] = fields.Base64.encode(data[field])
    return data


async def get_active_community(community_id: UUID):
    community = await db.community.find_first(
        where={"id": str(community_id), "deleted_at": None},
    )
    if community is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Comunidade não encontrada",
        )
    return community


@router.post("", response_model=Community, status_code=status.HTTP_201_CREATED)
async def create_community(
    payload: CommunityCreate,
    user: AuthenticatedUser = Depends(get_current_user),
) -> Community:
    data = payload.model_dump(exclude={"owner_id"})
    owner_id = str(user.id)
    data["owner_id"] = owner_id
    data["slug"] = generate_slug("community", payload.nickname)
    data["user_count"] = 1
    data = _encode_media_for_prisma(data)

    try:
        async with db.tx() as tx:
            community = await tx.community.create(data=data)
            await tx.membership.create(
                data={
                    "user_id": owner_id,
                    "community_id": community.id,
                }
            )
    except UniqueViolationError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Handle ou slug já cadastrado",
        ) from exc

    await mq_manager.publish_room_created(
        room_id=community.id,
        room_name=community.nickname,
        creator_id=owner_id,
        creator_name=user.display_name,
        member_ids=[owner_id],
    )
    await mq_manager.publish_audit(
        routing_key="audit.kernel.community",
        action="COMMUNITY_CREATED",
        entity_type="COMMUNITY",
        entity_id=community.id,
        actor_id=owner_id,
        metadata={"handle": community.handle, "nickname": community.nickname},
    )

    return Community.model_validate(community)


@router.get("", response_model=list[Community])
async def list_communities(
    skip: int = Query(0, ge=0),
    take: int = Query(50, ge=1, le=100),
    q: str | None = Query(default=None, min_length=1, max_length=100),
    member_id: UUID | None = Query(default=None),
) -> list[Community]:
    where: dict = {"deleted_at": None}
    if q:
        where["OR"] = [
            {"nickname": {"contains": q, "mode": "insensitive"}},
            {"handle": {"contains": q, "mode": "insensitive"}},
        ]
    if member_id is not None:
        where["memberships"] = {
            "some": {"user_id": str(member_id), "deleted_at": None}
        }

    communities = await db.community.find_many(
        where=where,
        skip=skip,
        take=take,
        order={"created_at": "desc"},
    )
    return [Community.model_validate(community) for community in communities]


@router.get("/{community_id}", response_model=Community)
async def get_community(community_id: UUID) -> Community:
    community = await get_active_community(community_id)
    return Community.model_validate(community)


async def _apply_community_update(
    community_id: UUID,
    payload: CommunityUpdate,
    user: AuthenticatedUser,
) -> Community:
    current = await get_active_community(community_id)
    if current.owner_id != str(user.id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Apenas o criador da comunidade pode alterá-la",
        )

    data = payload.model_dump(exclude_unset=True)
    for field in ("nickname", "handle", "description"):
        if field in data and data[field] is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"{field} não pode ser nulo",
            )

    if not data:
        return Community.model_validate(current)

    if "nickname" in data and data["nickname"] != current.nickname:
        data["slug"] = generate_slug("community", data["nickname"])

    data = _encode_media_for_prisma(data)

    try:
        community = await db.community.update(
            where={"id": str(community_id)},
            data=data,
        )
    except UniqueViolationError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Handle ou slug já cadastrado",
        ) from exc

    if community is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Comunidade não encontrada",
        )

    await mq_manager.publish_event(
        "chat.room.updated",
        {
            "event": "ROOM_UPDATED",
            "roomId": community.id,
            "roomName": community.nickname,
        },
    )
    await mq_manager.publish_audit(
        routing_key="audit.kernel.community",
        action="COMMUNITY_UPDATED",
        entity_type="COMMUNITY",
        entity_id=community.id,
        actor_id=str(user.id),
        metadata={"updatedFields": list(data.keys())},
    )

    return Community.model_validate(community)


@router.put("/{community_id}", response_model=Community)
async def replace_community(
    community_id: UUID,
    payload: CommunityUpdate,
    user: AuthenticatedUser = Depends(get_current_user),
) -> Community:
    return await _apply_community_update(community_id, payload, user)


@router.patch("/{community_id}", response_model=Community)
async def update_community(
    community_id: UUID,
    payload: CommunityUpdate,
    user: AuthenticatedUser = Depends(get_current_user),
) -> Community:
    return await _apply_community_update(community_id, payload, user)


@router.delete("/{community_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_community(
    community_id: UUID,
    user: AuthenticatedUser = Depends(get_current_user),
) -> Response:
    current = await get_active_community(community_id)
    if current.owner_id != str(user.id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Apenas o criador da comunidade pode removê-la",
        )

    now = datetime.now(timezone.utc)
    async with db.tx() as tx:
        await tx.community.update(
            where={"id": str(community_id)},
            data={"deleted_at": now},
        )
        await tx.membership.update_many(
            where={"community_id": str(community_id), "deleted_at": None},
            data={"deleted_at": now},
        )
        await tx.post.update_many(
            where={"community_id": str(community_id), "deleted_at": None},
            data={"deleted_at": now},
        )
        await tx.message.update_many(
            where={"post": {"is": {"community_id": str(community_id)}}, "deleted_at": None},
            data={"deleted_at": now},
        )

    await mq_manager.publish_event(
        "chat.room.deleted",
        {
            "event": "ROOM_DELETED",
            "roomId": str(community_id),
        },
    )
    await mq_manager.publish_audit(
        routing_key="audit.kernel.community",
        action="COMMUNITY_DELETED",
        entity_type="COMMUNITY",
        entity_id=str(community_id),
        actor_id=str(user.id),
    )

    return Response(status_code=status.HTTP_204_NO_CONTENT)
