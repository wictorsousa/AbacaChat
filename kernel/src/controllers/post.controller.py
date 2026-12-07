from collections import Counter
from datetime import datetime, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from prisma import fields
from prisma.errors import UniqueViolationError

from src.auth import AuthenticatedUser, get_current_user, get_optional_user
from src.database import db
from src.models import (
    PollCreate,
    PollOptionResult,
    PollView,
    PollVoteCreate,
    Post,
    PostCreate,
    PostUpdate,
)
from src.rabbitmq import mq_manager
from src.utils import generate_slug

router = APIRouter(prefix="/posts", tags=["posts"])


def _serialize_poll_definition(poll: PollCreate) -> dict:
    expires_at = None
    if poll.expires_at is not None:
        dt = poll.expires_at
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        expires_at = dt.astimezone(timezone.utc).isoformat()

    return {
        "question": poll.question,
        "options": [
            {"id": f"opt_{idx}", "text": option.text}
            for idx, option in enumerate(poll.options, start=1)
        ],
        "expires_at": expires_at,
    }


def _parse_expires_at(raw: str | None) -> datetime | None:
    if not raw:
        return None
    dt = datetime.fromisoformat(raw)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt


def _build_poll_view(
    raw_poll: dict | None,
    votes: list,
    current_user_id: str | None = None,
) -> PollView | None:
    if not raw_poll:
        return None

    counts = Counter(vote.option_id for vote in votes)
    user_vote = None
    if current_user_id is not None:
        for vote in votes:
            if vote.user_id == current_user_id:
                user_vote = vote.option_id
                break

    options = [
        PollOptionResult(
            id=opt["id"],
            text=opt["text"],
            votes=counts.get(opt["id"], 0),
        )
        for opt in raw_poll.get("options", [])
    ]

    return PollView(
        question=raw_poll["question"],
        options=options,
        total_votes=sum(opt.votes for opt in options),
        expires_at=_parse_expires_at(raw_poll.get("expires_at")),
        user_vote=user_vote,
    )


async def _hydrate_post(post, current_user_id: str | None = None, votes: list | None = None) -> Post:
    if votes is None and post.poll:
        votes = await db.pollvote.find_many(where={"post_id": post.id})
    poll_view = _build_poll_view(post.poll, votes or [], current_user_id=current_user_id)
    return Post(
        id=UUID(post.id),
        title=post.title,
        content=post.content,
        files=post.files,
        poll=poll_view,
        sensitive_content=post.sensitive_content,
        comment_enabled=post.comment_enabled,
        community_id=UUID(post.community_id),
        author_id=UUID(post.author_id),
        slug=post.slug,
        created_at=post.created_at,
        updated_at=post.updated_at,
        deleted_at=post.deleted_at,
    )


async def _get_active_post(post_id: UUID, include_community: bool = False):
    post = await db.post.find_first(
        where={"id": str(post_id), "deleted_at": None},
        include={"community": include_community} if include_community else None,
    )
    if post is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Post não encontrado",
        )
    return post


async def _ensure_community_member(community_id: str, user_id: str, owner_id: str) -> None:
    if user_id == owner_id:
        return
    membership = await db.membership.find_first(
        where={"community_id": community_id, "user_id": user_id, "deleted_at": None},
    )
    if membership is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Usuário precisa ser membro da comunidade para realizar esta ação",
        )


@router.post("", response_model=Post, status_code=status.HTTP_201_CREATED)
async def create_post(
    payload: PostCreate,
    user: AuthenticatedUser = Depends(get_current_user),
) -> Post:
    comm_id = str(payload.community_id)
    community = await db.community.find_first(
        where={"id": comm_id, "deleted_at": None},
    )
    if community is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Comunidade não encontrada",
        )

    user_id = str(user.id)
    await _ensure_community_member(comm_id, user_id, community.owner_id)

    data: dict = {
        "title": payload.title,
        "content": payload.content,
        "sensitive_content": payload.sensitive_content,
        "comment_enabled": payload.comment_enabled,
        "community_id": comm_id,
        "author_id": user_id,
        "slug": generate_slug("post", payload.title),
    }
    if payload.files is not None:
        data["files"] = fields.Base64.encode(payload.files)
    if payload.poll is not None:
        data["poll"] = fields.Json(_serialize_poll_definition(payload.poll))

    post = await db.post.create(data=data)

    await mq_manager.publish_event(
        "chat.post.created",
        {
            "event": "POST_CREATED",
            "postId": post.id,
            "communityId": comm_id,
            "authorId": user_id,
        },
    )
    await mq_manager.publish_audit(
        routing_key="audit.kernel.post",
        action="POST_CREATED",
        entity_type="POST",
        entity_id=post.id,
        actor_id=user_id,
        metadata={"communityId": comm_id, "hasPoll": payload.poll is not None},
    )

    return await _hydrate_post(post, current_user_id=user_id, votes=[])


@router.get("", response_model=list[Post])
async def list_posts(
    skip: int = Query(0, ge=0),
    take: int = Query(50, ge=1, le=100),
    community_id: UUID | None = Query(default=None),
    user: AuthenticatedUser | None = Depends(get_optional_user),
) -> list[Post]:
    where: dict = {"deleted_at": None}
    if community_id is not None:
        where["community_id"] = str(community_id)

    posts = await db.post.find_many(
        where=where,
        skip=skip,
        take=take,
        order={"created_at": "desc"},
    )

    poll_post_ids = [post.id for post in posts if post.poll]
    votes_by_post: dict[str, list] = {}
    if poll_post_ids:
        all_votes = await db.pollvote.find_many(
            where={"post_id": {"in": poll_post_ids}},
        )
        for vote in all_votes:
            votes_by_post.setdefault(vote.post_id, []).append(vote)

    current_user_id = str(user.id) if user else None
    return [
        await _hydrate_post(
            post,
            current_user_id=current_user_id,
            votes=votes_by_post.get(post.id, []),
        )
        for post in posts
    ]


@router.get("/{post_id}", response_model=Post)
async def get_post(
    post_id: UUID,
    user: AuthenticatedUser | None = Depends(get_optional_user),
) -> Post:
    post = await _get_active_post(post_id)
    current_user_id = str(user.id) if user else None
    return await _hydrate_post(post, current_user_id=current_user_id)


@router.patch("/{post_id}", response_model=Post)
async def update_post(
    post_id: UUID,
    payload: PostUpdate,
    user: AuthenticatedUser = Depends(get_current_user),
) -> Post:
    current = await _get_active_post(post_id)
    user_id = str(user.id)
    if current.author_id != user_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Apenas o autor do post pode editá-lo",
        )

    data = payload.model_dump(exclude_unset=True)
    for field in ("title", "content", "sensitive_content", "comment_enabled"):
        if field in data and data[field] is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"{field} não pode ser nulo",
            )

    if not data:
        return await _hydrate_post(current, current_user_id=user_id)

    if "title" in data and data["title"] != current.title:
        data["slug"] = generate_slug("post", data["title"])

    if "files" in data and data["files"] is not None:
        data["files"] = fields.Base64.encode(data["files"])

    updated = await db.post.update(where={"id": str(post_id)}, data=data)
    if updated is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Post não encontrado",
        )

    await mq_manager.publish_event(
        "chat.post.updated",
        {
            "event": "POST_UPDATED",
            "postId": updated.id,
            "communityId": updated.community_id,
            "authorId": user_id,
        },
    )
    await mq_manager.publish_audit(
        routing_key="audit.kernel.post",
        action="POST_UPDATED",
        entity_type="POST",
        entity_id=updated.id,
        actor_id=user_id,
        metadata={"updatedFields": list(data.keys())},
    )

    return await _hydrate_post(updated, current_user_id=user_id)


@router.delete("/{post_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_post(
    post_id: UUID,
    user: AuthenticatedUser = Depends(get_current_user),
) -> Response:
    current = await _get_active_post(post_id, include_community=True)
    user_id = str(user.id)
    community_owner_id = current.community.owner_id if current.community else None
    if current.author_id != user_id and community_owner_id != user_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Apenas o autor ou o criador da comunidade pode remover o post",
        )

    now = datetime.now(timezone.utc)
    async with db.tx() as tx:
        await tx.post.update(
            where={"id": str(post_id)},
            data={"deleted_at": now},
        )
        await tx.message.update_many(
            where={"post_id": str(post_id), "deleted_at": None},
            data={"deleted_at": now},
        )

    await mq_manager.publish_event(
        "chat.post.deleted",
        {
            "event": "POST_DELETED",
            "postId": str(post_id),
            "communityId": current.community_id,
            "actorId": user_id,
        },
    )
    await mq_manager.publish_audit(
        routing_key="audit.kernel.post",
        action="POST_DELETED",
        entity_type="POST",
        entity_id=str(post_id),
        actor_id=user_id,
    )

    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/{post_id}/poll", response_model=PollView)
async def get_post_poll(
    post_id: UUID,
    user: AuthenticatedUser | None = Depends(get_optional_user),
) -> PollView:
    post = await _get_active_post(post_id)
    if not post.poll:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Este post não possui enquete",
        )

    votes = await db.pollvote.find_many(where={"post_id": post.id})
    poll_view = _build_poll_view(
        post.poll,
        votes,
        current_user_id=str(user.id) if user else None,
    )
    assert poll_view is not None
    return poll_view


@router.post("/{post_id}/poll/vote", response_model=PollView, status_code=status.HTTP_201_CREATED)
async def vote_in_poll(
    post_id: UUID,
    payload: PollVoteCreate,
    user: AuthenticatedUser = Depends(get_current_user),
) -> PollView:
    post = await _get_active_post(post_id, include_community=True)
    if not post.poll:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Este post não possui enquete",
        )

    user_id = str(user.id)
    await _ensure_community_member(
        post.community_id,
        user_id,
        post.community.owner_id if post.community else None,
    )

    expires_at = _parse_expires_at(post.poll.get("expires_at"))
    if expires_at is not None and expires_at < datetime.now(timezone.utc):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Esta enquete já foi encerrada",
        )

    valid_option_ids = {opt["id"] for opt in post.poll.get("options", [])}
    if payload.option_id not in valid_option_ids:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Opção de enquete inválida",
        )

    changed = False
    existing = await db.pollvote.find_unique(
        where={"post_id_user_id": {"post_id": post.id, "user_id": user_id}}
    )
    if existing is None:
        try:
            await db.pollvote.create(
                data={
                    "post_id": post.id,
                    "user_id": user_id,
                    "option_id": payload.option_id,
                }
            )
            changed = True
        except UniqueViolationError:
            existing = await db.pollvote.find_unique(
                where={"post_id_user_id": {"post_id": post.id, "user_id": user_id}}
            )

    if existing is not None and existing.option_id != payload.option_id:
        await db.pollvote.update(
            where={"id": existing.id},
            data={"option_id": payload.option_id},
        )
        changed = True

    if changed:
        await mq_manager.publish_event(
            "chat.poll.voted",
            {
                "event": "POLL_VOTED",
                "postId": post.id,
                "communityId": post.community_id,
                "optionId": payload.option_id,
                "voterId": user_id,
            },
        )
        await mq_manager.publish_audit(
            routing_key="audit.kernel.poll",
            action="POLL_VOTED",
            entity_type="POLL",
            entity_id=post.id,
            actor_id=user_id,
            metadata={"optionId": payload.option_id},
        )

    votes = await db.pollvote.find_many(where={"post_id": post.id})
    poll_view = _build_poll_view(post.poll, votes, current_user_id=user_id)
    assert poll_view is not None
    return poll_view
