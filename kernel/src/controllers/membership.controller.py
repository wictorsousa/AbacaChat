from datetime import datetime, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status

from src.auth import AuthenticatedUser, get_current_user
from src.database import db
from src.models import Membership
from src.rabbitmq import mq_manager

router = APIRouter(prefix="/communities", tags=["memberships"])


async def _get_active_community(community_id: UUID):
    community = await db.community.find_first(
        where={"id": str(community_id), "deleted_at": None},
    )
    if community is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Comunidade não encontrada",
        )
    return community


@router.post(
    "/{community_id}/join",
    response_model=Membership,
    status_code=status.HTTP_201_CREATED,
)
async def join_community(
    community_id: UUID,
    user: AuthenticatedUser = Depends(get_current_user),
) -> Membership:
    community = await _get_active_community(community_id)
    user_id = str(user.id)
    comm_id = str(community_id)

    existing = await db.membership.find_unique(
        where={"community_id_user_id": {"community_id": comm_id, "user_id": user_id}},
    )
    if existing is not None and existing.deleted_at is None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Usuário já é membro desta comunidade",
        )

    async with db.tx() as tx:
        if existing is None:
            membership = await tx.membership.create(
                data={"community_id": comm_id, "user_id": user_id},
            )
        else:
            membership = await tx.membership.update(
                where={"id": existing.id},
                data={"deleted_at": None},
            )

        await tx.community.update(
            where={"id": comm_id},
            data={"user_count": {"increment": 1}},
        )

    await mq_manager.publish_room_member_joined(
        room_id=comm_id,
        room_name=community.nickname,
        user_id=user_id,
    )
    await mq_manager.publish_audit(
        routing_key="audit.kernel.membership",
        action="COMMUNITY_MEMBER_JOINED",
        entity_type="MEMBERSHIP",
        entity_id=membership.id,
        actor_id=user_id,
        metadata={"communityId": comm_id},
    )

    return Membership.model_validate(membership)


@router.delete("/{community_id}/leave", status_code=status.HTTP_204_NO_CONTENT)
async def leave_community(
    community_id: UUID,
    user: AuthenticatedUser = Depends(get_current_user),
) -> Response:
    community = await _get_active_community(community_id)
    user_id = str(user.id)
    comm_id = str(community_id)

    if community.owner_id == user_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="O criador da comunidade não pode sair sem removê-la",
        )

    membership = await db.membership.find_first(
        where={"community_id": comm_id, "user_id": user_id, "deleted_at": None},
    )
    if membership is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Usuário não é membro desta comunidade",
        )

    now = datetime.now(timezone.utc)
    async with db.tx() as tx:
        await tx.membership.update(
            where={"id": membership.id},
            data={"deleted_at": now},
        )
        updated_comm = await tx.community.update(
            where={"id": comm_id},
            data={"user_count": {"decrement": 1}},
        )
        if updated_comm is not None and updated_comm.user_count < 0:
            await tx.community.update(
                where={"id": comm_id},
                data={"user_count": 0},
            )

    await mq_manager.publish_room_member_left(room_id=comm_id, user_id=user_id)
    await mq_manager.publish_audit(
        routing_key="audit.kernel.membership",
        action="COMMUNITY_MEMBER_LEFT",
        entity_type="MEMBERSHIP",
        entity_id=membership.id,
        actor_id=user_id,
        metadata={"communityId": comm_id},
    )

    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/{community_id}/members", response_model=list[Membership])
async def list_community_members(
    community_id: UUID,
    skip: int = Query(0, ge=0),
    take: int = Query(50, ge=1, le=100),
) -> list[Membership]:
    await _get_active_community(community_id)
    members = await db.membership.find_many(
        where={"community_id": str(community_id), "deleted_at": None},
        skip=skip,
        take=take,
        order={"created_at": "asc"},
    )
    return [Membership.model_validate(member) for member in members]
