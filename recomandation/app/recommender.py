from collections import defaultdict
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    RecUserDB,
    RecFollowDB,
    RecUserInterestDB,
    RecRoomMemberDB,
    RecCommunityTopicDB,
    RecDismissedDB,
    UserRecommendationResponse,
    CommunityRecommendationResponse,
)

WEIGHT_MUTUAL_FOLLOW = 3
WEIGHT_COMMON_INTEREST = 2
WEIGHT_COMMON_ROOM = 2
WEIGHT_COMMUNITY_FOLLOWED_MEMBER = 3
WEIGHT_COMMUNITY_TOPIC = 2
WEIGHT_COMMUNITY_MEMBER = 1


def _build_user_reason(mutual: int, interests: int, rooms: int) -> str:
    parts: list[str] = []
    if mutual == 1:
        parts.append("Seguido por 1 pessoa que você segue")
    elif mutual > 1:
        parts.append(f"Seguido por {mutual} pessoas que você segue")

    if interests == 1:
        parts.append("1 interesse em comum")
    elif interests > 1:
        parts.append(f"{interests} interesses em comum")

    if rooms == 1:
        parts.append("participa de 1 comunidade em comum")
    elif rooms > 1:
        parts.append(f"participa de {rooms} comunidades em comum")

    if not parts:
        return "Usuário ativo no AbacaChat"

    if len(parts) == 1:
        return parts[0][0].upper() + parts[0][1:]
    return ", ".join(parts[:-1]) + " e " + parts[-1]


def _build_community_reason(followed_count: int, common_topics: int, total_members: int) -> str:
    parts: list[str] = []
    if followed_count == 1:
        parts.append("1 pessoa que você segue participa")
    elif followed_count > 1:
        parts.append(f"{followed_count} pessoas que você segue participam")

    if common_topics == 1:
        parts.append("1 tópico do seu interesse")
    elif common_topics > 1:
        parts.append(f"{common_topics} tópicos do seu interesse")

    if parts:
        return " e ".join(parts)
    if total_members == 1:
        return "Comunidade ativa no AbacaChat (1 membro)"
    return f"Comunidade popular no AbacaChat ({total_members} membros)"


async def recommend_users(
    session: AsyncSession, user_id: str, limit: int = 10
) -> list[UserRecommendationResponse]:
    followed_res = await session.execute(
        select(RecFollowDB.followed_id).where(RecFollowDB.follower_id == user_id)
    )
    already_followed = set(followed_res.scalars().all())

    dismissed_res = await session.execute(
        select(RecDismissedDB.target_id).where(
            RecDismissedDB.user_id == user_id,
            RecDismissedDB.target_type == "USER",
        )
    )
    dismissed = set(dismissed_res.scalars().all())

    excluded = {user_id} | already_followed | dismissed

    mutual_counts: dict[str, int] = defaultdict(int)
    if already_followed:
        second_deg_res = await session.execute(
            select(RecFollowDB.followed_id).where(
                RecFollowDB.follower_id.in_(already_followed)
            )
        )
        for cand_id in second_deg_res.scalars().all():
            if cand_id not in excluded:
                mutual_counts[cand_id] += 1

    my_topics_res = await session.execute(
        select(RecUserInterestDB.topic_id).where(RecUserInterestDB.user_id == user_id)
    )
    my_topics = set(my_topics_res.scalars().all())

    interest_counts: dict[str, int] = defaultdict(int)
    if my_topics:
        shared_int_res = await session.execute(
            select(RecUserInterestDB.user_id).where(
                RecUserInterestDB.topic_id.in_(my_topics)
            )
        )
        for cand_id in shared_int_res.scalars().all():
            if cand_id not in excluded:
                interest_counts[cand_id] += 1

    my_rooms_res = await session.execute(
        select(RecRoomMemberDB.room_id).where(RecRoomMemberDB.user_id == user_id)
    )
    my_rooms = set(my_rooms_res.scalars().all())

    room_counts: dict[str, int] = defaultdict(int)
    if my_rooms:
        shared_room_res = await session.execute(
            select(RecRoomMemberDB.user_id).where(RecRoomMemberDB.room_id.in_(my_rooms))
        )
        for cand_id in shared_room_res.scalars().all():
            if cand_id not in excluded:
                room_counts[cand_id] += 1

    candidate_ids = set(mutual_counts.keys()) | set(interest_counts.keys()) | set(room_counts.keys())

    profiles: dict[str, RecUserDB] = {}
    if candidate_ids:
        prof_res = await session.execute(
            select(RecUserDB).where(RecUserDB.user_id.in_(candidate_ids))
        )
        for prof in prof_res.scalars().all():
            profiles[prof.user_id] = prof

    scored: list[UserRecommendationResponse] = []
    for cand_id in candidate_ids:
        prof = profiles.get(cand_id)
        if prof is not None and not prof.active:
            continue

        mutual = mutual_counts[cand_id]
        interests = interest_counts[cand_id]
        rooms = room_counts[cand_id]
        score = (
            mutual * WEIGHT_MUTUAL_FOLLOW
            + interests * WEIGHT_COMMON_INTEREST
            + rooms * WEIGHT_COMMON_ROOM
        )
        scored.append(
            UserRecommendationResponse(
                userId=cand_id,
                handle=prof.handle if prof else None,
                nickname=prof.nickname if prof else None,
                score=score,
                mutualFollows=mutual,
                commonInterests=interests,
                commonRooms=rooms,
                reason=_build_user_reason(mutual, interests, rooms),
            )
        )

    scored.sort(
        key=lambda r: (-r.score, -r.mutualFollows, -r.commonInterests, -r.commonRooms, r.userId)
    )

    # Cold-start fallback: completa com usuários ativos recentes caso ainda falte
    if len(scored) < limit:
        already_listed = excluded | {r.userId for r in scored}
        fallback_res = await session.execute(
            select(RecUserDB)
            .where(RecUserDB.active.is_(True))
            .order_by(RecUserDB.updated_at.desc())
            .limit(limit + len(already_listed))
        )
        for prof in fallback_res.scalars().all():
            if prof.user_id in already_listed:
                continue
            scored.append(
                UserRecommendationResponse(
                    userId=prof.user_id,
                    handle=prof.handle,
                    nickname=prof.nickname,
                    score=0,
                    mutualFollows=0,
                    commonInterests=0,
                    commonRooms=0,
                    reason=_build_user_reason(0, 0, 0),
                )
            )
            if len(scored) >= limit:
                break

    return scored[:limit]


async def recommend_communities(
    session: AsyncSession, user_id: str, limit: int = 10
) -> list[CommunityRecommendationResponse]:
    my_rooms_res = await session.execute(
        select(RecRoomMemberDB.room_id).where(RecRoomMemberDB.user_id == user_id)
    )
    my_rooms = set(my_rooms_res.scalars().all())

    dismissed_res = await session.execute(
        select(RecDismissedDB.target_id).where(
            RecDismissedDB.user_id == user_id,
            RecDismissedDB.target_type == "COMMUNITY",
        )
    )
    dismissed = set(dismissed_res.scalars().all())

    excluded_rooms = my_rooms | dismissed

    followed_res = await session.execute(
        select(RecFollowDB.followed_id).where(RecFollowDB.follower_id == user_id)
    )
    already_followed = set(followed_res.scalars().all())

    my_topics_res = await session.execute(
        select(RecUserInterestDB.topic_id).where(RecUserInterestDB.user_id == user_id)
    )
    my_topics = set(my_topics_res.scalars().all())

    comm_topics_res = await session.execute(select(RecCommunityTopicDB))
    rooms_topics: dict[str, set[str]] = defaultdict(set)
    for row in comm_topics_res.scalars().all():
        if row.room_id not in excluded_rooms:
            rooms_topics[row.room_id].add(row.topic_id)

    members_res = await session.execute(select(RecRoomMemberDB))
    rooms_members: dict[str, set[str]] = defaultdict(set)
    room_names: dict[str, str] = {}

    for row in members_res.scalars().all():
        if row.room_id in excluded_rooms:
            continue
        rooms_members[row.room_id].add(row.user_id)
        if row.room_name:
            room_names[row.room_id] = row.room_name

    candidate_rooms = set(rooms_members.keys()) | set(rooms_topics.keys())
    results: list[CommunityRecommendationResponse] = []
    for room_id in candidate_rooms:
        members = rooms_members[room_id]
        followed_count = len(members & already_followed)
        common_topics = len(rooms_topics[room_id] & my_topics)
        total = len(members)
        score = (
            followed_count * WEIGHT_COMMUNITY_FOLLOWED_MEMBER
            + common_topics * WEIGHT_COMMUNITY_TOPIC
            + total * WEIGHT_COMMUNITY_MEMBER
        )
        results.append(
            CommunityRecommendationResponse(
                roomId=room_id,
                roomName=room_names.get(room_id, f"Comunidade {room_id[:8]}"),
                score=score,
                followedMembersCount=followed_count,
                commonTopics=common_topics,
                totalMembers=total,
                reason=_build_community_reason(followed_count, common_topics, total),
            )
        )

    results.sort(
        key=lambda r: (-r.score, -r.followedMembersCount, -r.commonTopics, -r.totalMembers, r.roomId)
    )
    return results[:limit]
