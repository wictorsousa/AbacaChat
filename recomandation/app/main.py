import asyncio
from contextlib import asynccontextmanager
from fastapi import FastAPI, Depends, Query
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import engine, Base, get_db
from app.auth import get_current_user_id
from app.consumer import recommendation_mq
from app.recommender import recommend_users, recommend_communities
from app.models import (
    RecDismissedDB,
    UserRecommendationResponse,
    CommunityRecommendationResponse,
    DismissRequest,
    RefreshResponse,
)


@asynccontextmanager
async def lifespan(app: FastAPI):
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    await recommendation_mq.connect()
    consumer_task = asyncio.create_task(recommendation_mq.start())

    yield

    consumer_task.cancel()
    await recommendation_mq.close()


app = FastAPI(title="AbacaChat - Recommendation Service", lifespan=lifespan)


@app.get("/health")
async def health():
    return {"status": "ok", "service": "recommendation"}


@app.get("/users", response_model=list[UserRecommendationResponse])
async def get_user_recommendations(
    limit: int = Query(default=10, ge=1, le=50),
    user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
):
    return await recommend_users(db, user_id, limit=limit)


@app.get("/communities", response_model=list[CommunityRecommendationResponse])
async def get_community_recommendations(
    limit: int = Query(default=10, ge=1, le=50),
    user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
):
    return await recommend_communities(db, user_id, limit=limit)


@app.post("/refresh", response_model=RefreshResponse)
async def refresh_recommendations(
    user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
):
    recs = await recommend_users(db, user_id, limit=1)
    if not recs:
        return RefreshResponse(notified=False, recommendation=None)

    top_rec = recs[0]
    await recommendation_mq.publish_recommendation_created(user_id, top_rec)
    return RefreshResponse(notified=True, recommendation=top_rec)


@app.post("/dismiss", status_code=204)
async def dismiss_recommendation(
    body: DismissRequest,
    user_id: str = Depends(get_current_user_id),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        select(RecDismissedDB).where(
            RecDismissedDB.user_id == user_id,
            RecDismissedDB.target_id == body.targetId,
            RecDismissedDB.target_type == body.targetType,
        )
    )
    if not res.scalar_one_or_none():
        db.add(
            RecDismissedDB(
                user_id=user_id,
                target_id=body.targetId,
                target_type=body.targetType,
            )
        )
        await db.commit()
