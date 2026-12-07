import asyncio
from collections import Counter, defaultdict
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from uuid import UUID

from fastapi import Depends, FastAPI, HTTPException, Query, Response, status
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import AuthenticatedUser, get_current_user, get_optional_user
from app.database import Base, engine, get_db
from app.models import (
    ReactionCreate,
    ReactionDB,
    ReactionResponse,
    ReactionSummaryResponse,
    ReactionTargetMetaDB,
    TargetType,
)
from app.rabbitmq import mq_manager


@asynccontextmanager
async def lifespan(_: FastAPI):
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    await mq_manager.connect()
    consumer_task = asyncio.create_task(mq_manager.start())
    try:
        yield
    finally:
        consumer_task.cancel()
        await mq_manager.close()


app = FastAPI(
    title="AbacaChat - Reactions Service",
    description="Serviço centralizado de reações (notes, posts, messages, communities e topics)",
    version="1.0.0",
    lifespan=lifespan,
)


def _build_summary(
    target_type: TargetType,
    target_id: UUID,
    rows: list[ReactionDB],
    current_user_id: str | None = None,
) -> ReactionSummaryResponse:
    counts = Counter(row.reaction for row in rows)
    user_reaction = None
    if current_user_id is not None:
        for row in rows:
            if row.user_id == current_user_id:
                user_reaction = row.reaction
                break
    return ReactionSummaryResponse(
        target_type=target_type,
        target_id=target_id,
        total=len(rows),
        counts=dict(counts),
        user_reaction=user_reaction,
    )


async def _ensure_target_active(db: AsyncSession, target_type: str, target_id: str) -> ReactionTargetMetaDB | None:
    meta = await db.get(ReactionTargetMetaDB, (target_type, target_id))
    if meta is None:
        return None
    if meta.deleted:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Alvo não encontrado ou removido",
        )
    if meta.expires_at is not None:
        expires_at = meta.expires_at
        if expires_at.tzinfo is None:
            expires_at = expires_at.replace(tzinfo=timezone.utc)
        if expires_at <= datetime.now(timezone.utc):
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Alvo expirado",
            )
    return meta


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok", "service": "reactions"}


@app.get("/me", response_model=list[ReactionResponse])
async def list_my_reactions(
    target_type: TargetType | None = Query(default=None),
    skip: int = Query(0, ge=0),
    take: int = Query(50, ge=1, le=100),
    user: AuthenticatedUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[ReactionResponse]:
    stmt = select(ReactionDB).where(ReactionDB.user_id == user.id)
    if target_type is not None:
        stmt = stmt.where(ReactionDB.target_type == target_type)
    stmt = stmt.order_by(ReactionDB.updated_at.desc()).offset(skip).limit(take)
    res = await db.execute(stmt)
    return [ReactionResponse.model_validate(item) for item in res.scalars().all()]


@app.get("/summary", response_model=list[ReactionSummaryResponse])
async def batch_summary(
    target_type: TargetType = Query(...),
    target_ids: list[str] = Query(...),
    user: AuthenticatedUser | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
) -> list[ReactionSummaryResponse]:
    parsed_ids: list[UUID] = []
    for raw in target_ids:
        for item in raw.split(","):
            item = item.strip()
            if item:
                try:
                    parsed_ids.append(UUID(item))
                except ValueError as exc:
                    raise HTTPException(
                        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                        detail=f"UUID inválido em target_ids: {item}",
                    ) from exc

    if not parsed_ids:
        return []

    str_ids = [str(tid) for tid in parsed_ids]
    res = await db.execute(
        select(ReactionDB).where(
            ReactionDB.target_type == target_type,
            ReactionDB.target_id.in_(str_ids),
        )
    )
    grouped: dict[str, list[ReactionDB]] = defaultdict(list)
    for row in res.scalars().all():
        grouped[row.target_id].append(row)

    current_user_id = user.id if user else None
    return [
        _build_summary(target_type, tid, grouped[str(tid)], current_user_id=current_user_id)
        for tid in parsed_ids
    ]


async def _upsert_reaction(
    target_type: TargetType,
    target_id: UUID,
    payload: ReactionCreate,
    user: AuthenticatedUser,
    db: AsyncSession,
) -> ReactionResponse:
    target_id_str = str(target_id)
    meta = await _ensure_target_active(db, target_type, target_id_str)

    res = await db.execute(
        select(ReactionDB).where(
            ReactionDB.user_id == user.id,
            ReactionDB.target_type == target_type,
            ReactionDB.target_id == target_id_str,
        )
    )
    reaction = res.scalar_one_or_none()

    if reaction is None:
        reaction = ReactionDB(
            user_id=user.id,
            target_type=target_type,
            target_id=target_id_str,
            reaction=payload.reaction,
        )
        db.add(reaction)
    else:
        reaction.reaction = payload.reaction
        reaction.updated_at = datetime.now(timezone.utc)

    await db.commit()
    await db.refresh(reaction)

    if meta is not None and meta.author_id:
        if target_type == "NOTE":
            await mq_manager.publish_note_reacted(
                note_id=target_id_str,
                note_author_id=meta.author_id,
                reactor_id=user.id,
                emoji=payload.reaction,
            )
        elif target_type == "MESSAGE":
            await mq_manager.publish_message_reacted(
                message_id=target_id_str,
                room_id=meta.room_id,
                message_author_id=meta.author_id,
                reactor_id=user.id,
                reactor_name=user.display_name,
                emoji=payload.reaction,
            )

    await mq_manager.publish_reaction_changed(
        action="SET",
        target_type=target_type,
        target_id=target_id_str,
        actor_id=user.id,
        reaction=payload.reaction,
    )
    await mq_manager.publish_audit(
        action="REACTION_SET",
        target_type=target_type,
        target_id=target_id_str,
        reaction_id=reaction.id,
        actor_id=user.id,
        reaction=payload.reaction,
    )

    return ReactionResponse.model_validate(reaction)


@app.post("/{target_type}/{target_id}", response_model=ReactionResponse, status_code=201)
async def create_or_update_reaction(
    target_type: TargetType,
    target_id: UUID,
    payload: ReactionCreate,
    user: AuthenticatedUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ReactionResponse:
    return await _upsert_reaction(target_type, target_id, payload, user, db)


@app.put("/{target_type}/{target_id}", response_model=ReactionResponse)
async def replace_reaction(
    target_type: TargetType,
    target_id: UUID,
    payload: ReactionCreate,
    user: AuthenticatedUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ReactionResponse:
    return await _upsert_reaction(target_type, target_id, payload, user, db)


@app.delete("/{target_type}/{target_id}", status_code=204)
async def remove_reaction(
    target_type: TargetType,
    target_id: UUID,
    user: AuthenticatedUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Response:
    target_id_str = str(target_id)
    res = await db.execute(
        select(ReactionDB).where(
            ReactionDB.user_id == user.id,
            ReactionDB.target_type == target_type,
            ReactionDB.target_id == target_id_str,
        )
    )
    existing = res.scalar_one_or_none()
    if existing is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Reação não encontrada",
        )

    await db.execute(delete(ReactionDB).where(ReactionDB.id == existing.id))
    await db.commit()

    await mq_manager.publish_reaction_changed(
        action="REMOVED",
        target_type=target_type,
        target_id=target_id_str,
        actor_id=user.id,
        reaction=existing.reaction,
    )
    await mq_manager.publish_audit(
        action="REACTION_REMOVED",
        target_type=target_type,
        target_id=target_id_str,
        reaction_id=existing.id,
        actor_id=user.id,
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@app.get("/{target_type}/{target_id}/summary", response_model=ReactionSummaryResponse)
async def get_target_summary(
    target_type: TargetType,
    target_id: UUID,
    user: AuthenticatedUser | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
) -> ReactionSummaryResponse:
    res = await db.execute(
        select(ReactionDB).where(
            ReactionDB.target_type == target_type,
            ReactionDB.target_id == str(target_id),
        )
    )
    return _build_summary(
        target_type,
        target_id,
        list(res.scalars().all()),
        current_user_id=user.id if user else None,
    )


@app.get("/{target_type}/{target_id}", response_model=list[ReactionResponse])
async def list_target_reactions(
    target_type: TargetType,
    target_id: UUID,
    skip: int = Query(0, ge=0),
    take: int = Query(50, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
) -> list[ReactionResponse]:
    res = await db.execute(
        select(ReactionDB)
        .where(
            ReactionDB.target_type == target_type,
            ReactionDB.target_id == str(target_id),
        )
        .order_by(ReactionDB.created_at.desc())
        .offset(skip)
        .limit(take)
    )
    return [ReactionResponse.model_validate(item) for item in res.scalars().all()]
