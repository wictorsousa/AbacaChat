import re
import secrets
import unicodedata
from uuid import UUID

from fastapi import APIRouter, HTTPException, Query, Response, status
from prisma import fields
from prisma.errors import ForeignKeyViolationError, UniqueViolationError

from src.database import db
from src.models import Community, CommunityCreate, CommunityUpdate

router = APIRouter(prefix="/communities", tags=["communities"])


def _encode_media_for_prisma(data: dict) -> dict:
    for field in ("profile", "banner"):
        if data.get(field) is not None:
            data[field] = fields.Base64.encode(data[field])
    return data


def _generate_slug(nickname: str) -> str:
    normalized = unicodedata.normalize("NFKD", nickname)
    normalized = normalized.encode("ascii", "ignore").decode("ascii")
    normalized = re.sub(r"[^a-zA-Z0-9]+", "-", normalized).strip("-").lower()
    normalized = normalized or "community"
    return f"community-{normalized}-{secrets.token_hex(3)}"


async def _get_community(community_id: UUID):
    community = await db.community.find_unique(where={"id": str(community_id)})
    if community is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Community nao encontrada")
    return community


@router.post("", response_model=Community, status_code=status.HTTP_201_CREATED)
async def create_community(payload: CommunityCreate) -> Community:
    data = payload.model_dump()
    data["owner_id"] = str(payload.owner_id)
    data["slug"] = _generate_slug(payload.nickname)
    data["user_count"] = 0
    data = _encode_media_for_prisma(data)

    try:
        community = await db.community.create(data=data)
    except UniqueViolationError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Handle ou slug ja cadastrado",
        ) from exc

    return Community.model_validate(community)


@router.get("", response_model=list[Community])
async def list_communities(
    skip: int = Query(0, ge=0),
    take: int = Query(50, ge=1, le=100),
) -> list[Community]:
    communities = await db.community.find_many(
        skip=skip,
        take=take,
        order={"created_at": "desc"},
    )
    return [Community.model_validate(community) for community in communities]


@router.get("/{community_id}", response_model=Community)
async def get_community(community_id: UUID) -> Community:
    community = await _get_community(community_id)
    return Community.model_validate(community)


@router.put("/{community_id}", response_model=Community)
async def update_community(community_id: UUID, payload: CommunityUpdate) -> Community:
    current = await _get_community(community_id)
    data = payload.model_dump(exclude_unset=True)

    for field in ("nickname", "handle", "description"):
        if field in data and data[field] is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"{field} nao pode ser nulo",
            )

    if not data:
        return Community.model_validate(current)

    if "nickname" in data and data["nickname"] != current.nickname:
        data["slug"] = _generate_slug(data["nickname"])

    data = _encode_media_for_prisma(data)

    try:
        community = await db.community.update(
            where={"id": str(community_id)},
            data=data,
        )
    except UniqueViolationError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Handle ou slug ja cadastrado",
        ) from exc

    if community is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Community nao encontrada")

    return Community.model_validate(community)


@router.delete("/{community_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_community(community_id: UUID) -> Response:
    try:
        community = await db.community.delete(where={"id": str(community_id)})
    except ForeignKeyViolationError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Community possui dependencias",
        ) from exc

    if community is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Community nao encontrada")

    return Response(status_code=status.HTTP_204_NO_CONTENT)
