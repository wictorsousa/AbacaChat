import re
import secrets
import unicodedata
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from uuid import UUID

from fastapi import Depends, FastAPI, HTTPException, Query, Response, status
from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import get_current_user_id
from app.database import AsyncSessionLocal, Base, engine, get_db
from app.models import (
    EntityType,
    TopicAssignmentDB,
    TopicAssignmentResponse,
    TopicCreate,
    TopicDB,
    TopicResponse,
    TopicUpdate,
)
from app.rabbitmq import mq_manager


def _generate_slug(name: str) -> str:
    normalized = unicodedata.normalize("NFKD", name)
    normalized = normalized.encode("ascii", "ignore").decode("ascii")
    normalized = re.sub(r"[^a-zA-Z0-9]+", "-", normalized).strip("-").lower()
    normalized = normalized or "topic"
    return f"topic-{normalized[:50]}-{secrets.token_hex(3)}"


DEFAULT_TOPICS = [
    ("Tecnologia", "tecnologia", "Novidades, hardware, software e tendências tech."),
    ("Programação", "programacao", "Linguagens, arquitetura de software e boas práticas."),
    ("Sistemas Distribuídos", "sistemas-distribuidos", "Microsserviços, mensageria, consenso e escala."),
    ("Games", "games", "Jogos digitais, e-sports e desenvolvimento de jogos."),
    ("Música", "musica", "Bandas, álbuns, produção musical e recomendações."),
    ("Filmes e Séries", "filmes-series", "Cinema, animações, documentários e séries."),
    ("Ciência", "ciencia", "Física, biologia, astronomia e pesquisa científica."),
    ("Arte e Design", "arte-design", "Ilustração, UI/UX, fotografia e artes visuais."),
]


async def _seed_default_topics() -> None:
    async with AsyncSessionLocal() as session:
        existing = await session.execute(select(TopicDB.id).limit(1))
        if existing.scalar_one_or_none() is not None:
            return
        for name, handle, description in DEFAULT_TOPICS:
            session.add(
                TopicDB(
                    name=name,
                    handle=handle,
                    description=description,
                    slug=f"topic-{handle}",
                )
            )
        await session.commit()


@asynccontextmanager
async def lifespan(_: FastAPI):
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    await _seed_default_topics()
    await mq_manager.connect()
    try:
        yield
    finally:
        await mq_manager.close()


app = FastAPI(
    title="AbacaChat - Topics & Interests Service",
    description="Serviço centralizado de tópicos e interesses (usuários e comunidades)",
    version="1.0.0",
    lifespan=lifespan,
)


async def _get_active_topic(db: AsyncSession, topic_id: UUID) -> TopicDB:
    res = await db.execute(
        select(TopicDB).where(TopicDB.id == str(topic_id), TopicDB.deleted_at.is_(None))
    )
    topic = res.scalar_one_or_none()
    if topic is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Tópico não encontrado",
        )
    return topic


async def _assign_topic(
    db: AsyncSession,
    *,
    topic_id: UUID,
    entity_type: EntityType,
    entity_id: str,
    actor_id: str,
) -> TopicAssignmentResponse:
    topic = await _get_active_topic(db, topic_id)
    topic_id_str = str(topic_id)

    res = await db.execute(
        select(TopicAssignmentDB).where(
            TopicAssignmentDB.topic_id == topic_id_str,
            TopicAssignmentDB.entity_type == entity_type,
            TopicAssignmentDB.entity_id == entity_id,
        )
    )
    existing = res.scalar_one_or_none()
    if existing is not None and existing.deleted_at is None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Vínculo com este tópico já existe",
        )

    if existing is None:
        assignment = TopicAssignmentDB(
            topic_id=topic_id_str,
            entity_type=entity_type,
            entity_id=entity_id,
        )
        db.add(assignment)
    else:
        existing.deleted_at = None
        assignment = existing

    if entity_type == "USER":
        topic.followers_count += 1

    await db.commit()
    await db.refresh(assignment)
    await db.refresh(topic)

    if entity_type == "USER":
        await mq_manager.publish_user_interest_added(entity_id, topic_id_str)
        await mq_manager.publish_audit(
            routing_key="audit.topics.interest",
            action="INTEREST_ADDED",
            entity_type="INTEREST",
            entity_id=assignment.id,
            actor_id=actor_id,
            metadata={"userId": entity_id, "topicId": topic_id_str},
        )
    else:
        await mq_manager.publish_community_topic_added(entity_id, topic_id_str)
        await mq_manager.publish_audit(
            routing_key="audit.topics.community",
            action="COMMUNITY_TOPIC_ADDED",
            entity_type="COMMUNITY_TOPIC",
            entity_id=assignment.id,
            actor_id=actor_id,
            metadata={"communityId": entity_id, "topicId": topic_id_str},
        )

    return TopicAssignmentResponse(
        id=UUID(assignment.id),
        topic_id=UUID(assignment.topic_id),
        entity_type=entity_type,
        entity_id=UUID(assignment.entity_id),
        created_at=assignment.created_at,
        topic=TopicResponse.model_validate(topic),
    )


async def _unassign_topic(
    db: AsyncSession,
    *,
    topic_id: UUID,
    entity_type: EntityType,
    entity_id: str,
    actor_id: str,
) -> None:
    topic = await _get_active_topic(db, topic_id)
    topic_id_str = str(topic_id)

    res = await db.execute(
        select(TopicAssignmentDB).where(
            TopicAssignmentDB.topic_id == topic_id_str,
            TopicAssignmentDB.entity_type == entity_type,
            TopicAssignmentDB.entity_id == entity_id,
            TopicAssignmentDB.deleted_at.is_(None),
        )
    )
    assignment = res.scalar_one_or_none()
    if assignment is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Vínculo com este tópico não encontrado",
        )

    assignment.deleted_at = datetime.now(timezone.utc)
    if entity_type == "USER":
        topic.followers_count = max(0, topic.followers_count - 1)

    await db.commit()

    if entity_type == "USER":
        await mq_manager.publish_user_interest_removed(entity_id, topic_id_str)
        await mq_manager.publish_audit(
            routing_key="audit.topics.interest",
            action="INTEREST_REMOVED",
            entity_type="INTEREST",
            entity_id=assignment.id,
            actor_id=actor_id,
            metadata={"userId": entity_id, "topicId": topic_id_str},
        )
    else:
        await mq_manager.publish_community_topic_removed(entity_id, topic_id_str)
        await mq_manager.publish_audit(
            routing_key="audit.topics.community",
            action="COMMUNITY_TOPIC_REMOVED",
            entity_type="COMMUNITY_TOPIC",
            entity_id=assignment.id,
            actor_id=actor_id,
            metadata={"communityId": entity_id, "topicId": topic_id_str},
        )


async def _list_assigned_topics(
    db: AsyncSession,
    *,
    entity_type: EntityType,
    entity_id: str,
) -> list[TopicAssignmentResponse]:
    res = await db.execute(
        select(TopicAssignmentDB, TopicDB)
        .join(TopicDB, TopicAssignmentDB.topic_id == TopicDB.id)
        .where(
            TopicAssignmentDB.entity_type == entity_type,
            TopicAssignmentDB.entity_id == entity_id,
            TopicAssignmentDB.deleted_at.is_(None),
            TopicDB.deleted_at.is_(None),
        )
        .order_by(TopicAssignmentDB.created_at.desc())
    )
    rows = res.all()
    return [
        TopicAssignmentResponse(
            id=UUID(assignment.id),
            topic_id=UUID(assignment.topic_id),
            entity_type=entity_type,
            entity_id=UUID(assignment.entity_id),
            created_at=assignment.created_at,
            topic=TopicResponse.model_validate(topic),
        )
        for assignment, topic in rows
    ]


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok", "service": "topics"}


@app.post("/me/interests/{topic_id}", response_model=TopicAssignmentResponse, status_code=201)
async def add_my_interest(
    topic_id: UUID,
    user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
) -> TopicAssignmentResponse:
    return await _assign_topic(
        db,
        topic_id=topic_id,
        entity_type="USER",
        entity_id=user_id,
        actor_id=user_id,
    )


@app.delete("/me/interests/{topic_id}", status_code=204)
async def remove_my_interest(
    topic_id: UUID,
    user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
) -> Response:
    await _unassign_topic(
        db,
        topic_id=topic_id,
        entity_type="USER",
        entity_id=user_id,
        actor_id=user_id,
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@app.get("/me/interests", response_model=list[TopicAssignmentResponse])
async def list_my_interests(
    user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
) -> list[TopicAssignmentResponse]:
    return await _list_assigned_topics(db, entity_type="USER", entity_id=user_id)


@app.post(
    "/users/{user_id}/interests/{topic_id}",
    response_model=TopicAssignmentResponse,
    status_code=201,
)
async def add_user_interest(
    user_id: UUID,
    topic_id: UUID,
    current_user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
) -> TopicAssignmentResponse:
    if str(user_id) != current_user_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Só é possível gerenciar interesses do próprio usuário",
        )
    return await _assign_topic(
        db,
        topic_id=topic_id,
        entity_type="USER",
        entity_id=str(user_id),
        actor_id=current_user_id,
    )


@app.delete("/users/{user_id}/interests/{topic_id}", status_code=204)
async def remove_user_interest(
    user_id: UUID,
    topic_id: UUID,
    current_user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
) -> Response:
    if str(user_id) != current_user_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Só é possível gerenciar interesses do próprio usuário",
        )
    await _unassign_topic(
        db,
        topic_id=topic_id,
        entity_type="USER",
        entity_id=str(user_id),
        actor_id=current_user_id,
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@app.get("/users/{user_id}/interests", response_model=list[TopicAssignmentResponse])
async def list_user_interests(
    user_id: UUID,
    db: AsyncSession = Depends(get_db),
) -> list[TopicAssignmentResponse]:
    return await _list_assigned_topics(db, entity_type="USER", entity_id=str(user_id))


@app.post(
    "/communities/{community_id}/topics/{topic_id}",
    response_model=TopicAssignmentResponse,
    status_code=201,
)
async def add_community_topic(
    community_id: UUID,
    topic_id: UUID,
    current_user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
) -> TopicAssignmentResponse:
    return await _assign_topic(
        db,
        topic_id=topic_id,
        entity_type="COMMUNITY",
        entity_id=str(community_id),
        actor_id=current_user_id,
    )


@app.delete("/communities/{community_id}/topics/{topic_id}", status_code=204)
async def remove_community_topic(
    community_id: UUID,
    topic_id: UUID,
    current_user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
) -> Response:
    await _unassign_topic(
        db,
        topic_id=topic_id,
        entity_type="COMMUNITY",
        entity_id=str(community_id),
        actor_id=current_user_id,
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@app.get("/communities/{community_id}/topics", response_model=list[TopicAssignmentResponse])
async def list_community_topics(
    community_id: UUID,
    db: AsyncSession = Depends(get_db),
) -> list[TopicAssignmentResponse]:
    return await _list_assigned_topics(
        db,
        entity_type="COMMUNITY",
        entity_id=str(community_id),
    )


@app.post("/", response_model=TopicResponse, status_code=201)
async def create_topic(
    payload: TopicCreate,
    user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
) -> TopicResponse:
    if payload.parent_id is not None:
        await _get_active_topic(db, payload.parent_id)

    topic = TopicDB(
        name=payload.name,
        handle=payload.handle,
        description=payload.description,
        icon=payload.icon,
        slug=_generate_slug(payload.name),
        parent_id=str(payload.parent_id) if payload.parent_id else None,
    )
    db.add(topic)

    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Handle ou slug já cadastrado",
        ) from exc

    await db.refresh(topic)
    await mq_manager.publish_audit(
        routing_key="audit.topics.topic",
        action="TOPIC_CREATED",
        entity_type="TOPIC",
        entity_id=topic.id,
        actor_id=user_id,
        metadata={"handle": topic.handle, "name": topic.name},
    )
    return TopicResponse.model_validate(topic)


@app.get("/", response_model=list[TopicResponse])
async def list_topics(
    skip: int = Query(0, ge=0),
    take: int = Query(50, ge=1, le=100),
    q: str | None = Query(default=None, min_length=1, max_length=100),
    parent_id: UUID | None = Query(default=None),
    ids: list[str] | None = Query(default=None),
    db: AsyncSession = Depends(get_db),
) -> list[TopicResponse]:
    stmt = select(TopicDB).where(TopicDB.deleted_at.is_(None))
    if ids:
        parsed_ids: list[str] = []
        for raw in ids:
            for item in raw.split(","):
                item = item.strip()
                if item:
                    try:
                        parsed_ids.append(str(UUID(item)))
                    except ValueError as exc:
                        raise HTTPException(
                            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                            detail=f"UUID inválido em ids: {item}",
                        ) from exc
        if parsed_ids:
            stmt = stmt.where(TopicDB.id.in_(parsed_ids))
    if parent_id is not None:
        stmt = stmt.where(TopicDB.parent_id == str(parent_id))
    if q:
        pattern = f"%{q}%"
        stmt = stmt.where(or_(TopicDB.name.ilike(pattern), TopicDB.handle.ilike(pattern)))

    stmt = stmt.order_by(TopicDB.followers_count.desc(), TopicDB.name.asc()).offset(skip).limit(take)
    res = await db.execute(stmt)
    return [TopicResponse.model_validate(topic) for topic in res.scalars().all()]


@app.get("/{topic_id}", response_model=TopicResponse)
async def get_topic(topic_id: UUID, db: AsyncSession = Depends(get_db)) -> TopicResponse:
    topic = await _get_active_topic(db, topic_id)
    return TopicResponse.model_validate(topic)


@app.patch("/{topic_id}", response_model=TopicResponse)
async def update_topic(
    topic_id: UUID,
    payload: TopicUpdate,
    user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
) -> TopicResponse:
    topic = await _get_active_topic(db, topic_id)
    data = payload.model_dump(exclude_unset=True)

    for field in ("name", "handle", "description"):
        if field in data and data[field] is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"{field} não pode ser nulo",
            )

    if "parent_id" in data and data["parent_id"] is not None:
        if str(data["parent_id"]) == str(topic_id):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Um tópico não pode ser pai de si mesmo",
            )
        await _get_active_topic(db, data["parent_id"])
        data["parent_id"] = str(data["parent_id"])

    if "name" in data and data["name"] != topic.name:
        data["slug"] = _generate_slug(data["name"])

    for key, value in data.items():
        setattr(topic, key, value)

    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Handle ou slug já cadastrado",
        ) from exc

    await db.refresh(topic)
    await mq_manager.publish_audit(
        routing_key="audit.topics.topic",
        action="TOPIC_UPDATED",
        entity_type="TOPIC",
        entity_id=topic.id,
        actor_id=user_id,
        metadata={"updatedFields": list(data.keys())},
    )
    return TopicResponse.model_validate(topic)


@app.delete("/{topic_id}", status_code=204)
async def delete_topic(
    topic_id: UUID,
    user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
) -> Response:
    topic = await _get_active_topic(db, topic_id)
    topic.deleted_at = datetime.now(timezone.utc)
    await db.commit()

    await mq_manager.publish_audit(
        routing_key="audit.topics.topic",
        action="TOPIC_DELETED",
        entity_type="TOPIC",
        entity_id=topic.id,
        actor_id=user_id,
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)
