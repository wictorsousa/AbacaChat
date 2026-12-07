import React, { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetchBlobUrl, apiRequest } from '../api/client.js';
import { base64ToImageSrc, fileToBase64 } from '../utils/media.js';
import PostCard from '../components/PostCard.jsx';
import CommunityMembersSidebar from '../components/CommunityMembersSidebar.jsx';
import { AttachmentPicker } from '../components/AttachmentBlock.jsx';
import { HandleBanner, ProfileAvatar } from '../components/DefaultMedia.jsx';
import { useRealtimeSubscription } from '../hooks/useRealtimeSubscription.js';
import '../styles/CommunityWall.css';

function NewPostForm({ communityId, onCreated, onCancel }) {
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [attachmentFile, setAttachmentFile] = useState(null);
  const [sensitiveContent, setSensitiveContent] = useState(false);
  const [commentEnabled, setCommentEnabled] = useState(true);
  const [includePoll, setIncludePoll] = useState(false);
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptions, setPollOptions] = useState(['', '']);
  const [pollExpiresAt, setPollExpiresAt] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  function handleOptionChange(index, value) {
    setPollOptions((prev) => prev.map((opt, idx) => (idx === index ? value : opt)));
  }

  function handleAddOption() {
    if (pollOptions.length >= 10) return;
    setPollOptions((prev) => [...prev, '']);
  }

  function handleRemoveOption(index) {
    if (pollOptions.length <= 2) return;
    setPollOptions((prev) => prev.filter((_, idx) => idx !== index));
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (!title.trim() || !content.trim() || submitting) return;

    let pollPayload = null;
    if (includePoll) {
      const cleanQuestion = pollQuestion.trim();
      const cleanOptions = pollOptions.map((o) => o.trim()).filter(Boolean);
      if (!cleanQuestion || cleanOptions.length < 2) {
        setError('A enquete precisa de uma pergunta e pelo menos 2 opções.');
        return;
      }
      pollPayload = {
        question: cleanQuestion,
        options: cleanOptions.map((text) => ({ text })),
        expires_at: pollExpiresAt ? new Date(pollExpiresAt).toISOString() : null,
      };
    }

    setError('');
    setSubmitting(true);
    try {
      const files = attachmentFile ? await fileToBase64(attachmentFile) : null;
      const created = await apiRequest('/kernel/posts', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          content: content.trim(),
          files,
          community_id: communityId,
          sensitive_content: sensitiveContent,
          comment_enabled: commentEnabled,
          poll: pollPayload,
        }),
      });
      onCreated?.(created);
    } catch (err) {
      setError(err.message || 'Não foi possível criar o post.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form className="wf-new-post-form" onSubmit={handleSubmit}>
      <div className="wf-form-header">
        <strong>NOVO POST</strong>
        <button type="button" className="wf-mini-btn" onClick={onCancel}>
          Cancelar
        </button>
      </div>

      <input
        type="text"
        className="wf-input"
        placeholder="Título do post"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        required
      />

      <textarea
        className="wf-textarea"
        placeholder="Escreva o conteúdo do post..."
        value={content}
        onChange={(e) => setContent(e.target.value)}
        rows={3}
        required
      />

      <AttachmentPicker
        file={attachmentFile}
        onSelect={setAttachmentFile}
        onClear={() => setAttachmentFile(null)}
        onError={setError}
        disabled={submitting}
        buttonLabel="+ Imagem / PDF no post"
      />

      <div className="wf-checkbox-row">
        <label className="wf-checkbox-label">
          <input
            type="checkbox"
            checked={commentEnabled}
            onChange={(e) => setCommentEnabled(e.target.checked)}
          />
          <span>Permitir comentários</span>
        </label>

        <label className="wf-checkbox-label">
          <input
            type="checkbox"
            checked={sensitiveContent}
            onChange={(e) => setSensitiveContent(e.target.checked)}
          />
          <span>Conteúdo sensível</span>
        </label>

        <label className="wf-checkbox-label">
          <input
            type="checkbox"
            checked={includePoll}
            onChange={(e) => setIncludePoll(e.target.checked)}
          />
          <span>Adicionar enquete</span>
        </label>
      </div>

      {includePoll ? (
        <div className="wf-poll-builder">
          <input
            type="text"
            className="wf-input"
            placeholder="Pergunta da enquete"
            value={pollQuestion}
            onChange={(e) => setPollQuestion(e.target.value)}
          />

          {pollOptions.map((opt, idx) => (
            <div key={idx} className="wf-poll-option-input-row">
              <input
                type="text"
                className="wf-input"
                placeholder={`Opção ${idx + 1}`}
                value={opt}
                onChange={(e) => handleOptionChange(idx, e.target.value)}
              />
              {pollOptions.length > 2 ? (
                <button
                  type="button"
                  className="wf-mini-btn"
                  onClick={() => handleRemoveOption(idx)}
                >
                  ×
                </button>
              ) : null}
            </div>
          ))}

          {pollOptions.length < 10 ? (
            <button
              type="button"
              className="wf-mini-btn"
              onClick={handleAddOption}
            >
              + Opção
            </button>
          ) : null}

          <label className="wf-poll-expiry-label">
            <span className="wf-meta">Encerramento da enquete (opcional):</span>
            <input
              type="datetime-local"
              className="wf-input"
              value={pollExpiresAt}
              onChange={(e) => setPollExpiresAt(e.target.value)}
            />
          </label>
        </div>
      ) : null}

      {error ? <p className="wf-error">{error}</p> : null}

      <div className="wf-form-actions">
        <button type="submit" className="wf-btn" disabled={submitting}>
          {submitting ? 'Publicando…' : 'Publicar'}
        </button>
      </div>
    </form>
  );
}

export default function CommunityWall({
  community,
  currentUser,
  currentUserAvatarUrl = '',
  onSelectUser,
  onCommunityUpdated,
}) {
  const [posts, setPosts] = useState([]);
  const [members, setMembers] = useState([]);
  const [communityTopics, setCommunityTopics] = useState([]);
  const [reactionSummaries, setReactionSummaries] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [membershipBusy, setMembershipBusy] = useState(false);
  const [showNewPost, setShowNewPost] = useState(false);
  const [mobileMembersOpen, setMobileMembersOpen] = useState(false);

  const [usersCache, setUsersCache] = useState(() =>
    currentUser?.id ? { [currentUser.id]: currentUser } : {}
  );
  const [memberAvatars, setMemberAvatars] = useState({});
  const requestedUsersRef = useRef(new Set(currentUser?.id ? [currentUser.id] : []));
  const requestedAvatarsRef = useRef(new Set(currentUser?.id ? [currentUser.id] : []));
  const memberAvatarsRef = useRef({});
  const mountedRef = useRef(true);
  const communityReqIdRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      Object.values(memberAvatarsRef.current).forEach((url) => {
        if (url) URL.revokeObjectURL(url);
      });
      memberAvatarsRef.current = {};
    };
  }, []);

  const ensureUsersLoaded = useCallback((ids = []) => {
    const uniqueIds = [...new Set(ids.filter(Boolean))];
    const missing = uniqueIds.filter((id) => !requestedUsersRef.current.has(id));
    if (missing.length > 0) {
      missing.forEach((id) => requestedUsersRef.current.add(id));

      Promise.all(
        missing.map((id) =>
          apiRequest(`/user/${id}`)
            .then((u) => [id, u])
            .catch(() => {
              requestedUsersRef.current.delete(id);
              return [id, null];
            })
        )
      ).then((entries) => {
        if (!mountedRef.current) return;
        setUsersCache((prev) => {
          const next = { ...prev };
          for (const [id, user] of entries) {
            if (user) next[id] = user;
          }
          return next;
        });
      });
    }

    const missingAvatars = uniqueIds.filter(
      (id) => id !== currentUser?.id && !requestedAvatarsRef.current.has(id)
    );
    if (missingAvatars.length > 0) {
      missingAvatars.forEach((id) => requestedAvatarsRef.current.add(id));
      missingAvatars.forEach((id) => {
        apiFetchBlobUrl(`/user/profile/${id}`)
          .then((url) => {
            if (!url) return;
            if (!mountedRef.current) {
              URL.revokeObjectURL(url);
              return;
            }
            if (memberAvatarsRef.current[id] && memberAvatarsRef.current[id] !== url) {
              URL.revokeObjectURL(memberAvatarsRef.current[id]);
            }
            memberAvatarsRef.current[id] = url;
            setMemberAvatars((prev) => ({ ...prev, [id]: url }));
          })
          .catch(() => {
            requestedAvatarsRef.current.delete(id);
          });
      });
    }
  }, [currentUser?.id]);

  const resolveUserProfile = useCallback(
    (userId) => {
      if (!userId) return { avatarUrl: '', nickname: '', handle: '' };
      if (userId === currentUser?.id) {
        return {
          avatarUrl: currentUserAvatarUrl || '',
          nickname: currentUser.nickname || '',
          handle: currentUser.handle || '',
        };
      }
      const cached = usersCache[userId];
      return {
        avatarUrl: memberAvatars[userId] || '',
        nickname: cached?.nickname || '',
        handle: cached?.handle || '',
      };
    },
    [currentUser, currentUserAvatarUrl, memberAvatars, usersCache]
  );

  const resolveUserLabel = useCallback(
    (userId) => {
      if (!userId) return 'Usuário';
      if (userId === currentUser?.id) {
        return `${currentUser.nickname} (@${currentUser.handle})`;
      }
      const cached = usersCache[userId];
      if (cached) {
        return cached.handle
          ? `${cached.nickname} (@${cached.handle})`
          : cached.nickname;
      }
      return `Usuário ${String(userId).slice(0, 8)}`;
    },
    [currentUser, usersCache]
  );

  const handleSelectUserById = useCallback(
    (userId) => {
      if (!userId) return;
      const profile = resolveUserProfile(userId);
      onSelectUser?.({
        id: userId,
        nickname: profile.nickname || resolveUserLabel(userId),
        handle: profile.handle || '',
      });
    },
    [onSelectUser, resolveUserLabel, resolveUserProfile]
  );

  const loadCommunityData = useCallback(async () => {
    const reqId = ++communityReqIdRef.current;
    setLoading(true);
    setError('');
    try {
      const [postsData, membersData, topicsData] = await Promise.all([
        apiRequest(`/kernel/posts?community_id=${community.id}&take=50`),
        apiRequest(`/kernel/communities/${community.id}/members?take=100`),
        apiRequest(`/topics/communities/${community.id}/topics`).catch(() => []),
      ]);
      if (!mountedRef.current || reqId !== communityReqIdRef.current) return;

      const nextPosts = Array.isArray(postsData) ? postsData : [];
      const nextMembers = Array.isArray(membersData) ? membersData : [];
      const nextTopics = Array.isArray(topicsData) ? topicsData : [];

      setPosts(nextPosts);
      setMembers(nextMembers);
      setCommunityTopics(nextTopics);

      ensureUsersLoaded([
        community.owner_id,
        ...nextPosts.map((p) => p.author_id),
        ...nextMembers.map((m) => m.user_id),
      ]);

      if (nextPosts.length > 0) {
        const idsParam = nextPosts.map((p) => p.id).join(',');
        apiRequest(
          `/reactions/summary?target_type=POST&target_ids=${encodeURIComponent(idsParam)}`
        )
          .then((summaries) => {
            if (!mountedRef.current || reqId !== communityReqIdRef.current) return;
            if (!Array.isArray(summaries)) return;
            const byId = {};
            summaries.forEach((s) => {
              byId[s.target_id] = s;
            });
            setReactionSummaries(byId);
          })
          .catch(() => {});
      } else {
        setReactionSummaries({});
      }
    } catch (err) {
      if (!mountedRef.current || reqId !== communityReqIdRef.current) return;
      setError(err.message || 'Não foi possível carregar dados da comunidade.');
    } finally {
      if (mountedRef.current && reqId === communityReqIdRef.current) {
        setLoading(false);
      }
    }
  }, [community.id, community.owner_id, ensureUsersLoaded]);

  useEffect(() => {
    setShowNewPost(false);
    setMobileMembersOpen(false);
    loadCommunityData();
  }, [loadCommunityData]);

  useRealtimeSubscription((event) => {
    if (!event?.type) return;

    if (
      event.type === 'POST_CREATED' ||
      event.type === 'POST_UPDATED' ||
      event.type === 'POST_DELETED' ||
      event.type === 'POLL_VOTED'
    ) {
      const matchesCommunity =
        event.communityId === community.id ||
        (event.postId && posts.some((p) => p.id === event.postId));
      if (!matchesCommunity) return;

      if (event.type === 'POST_DELETED' && event.postId) {
        setPosts((prev) => prev.filter((item) => item.id !== event.postId));
        return;
      }

      if (event.postId) {
        apiRequest(`/kernel/posts/${event.postId}`)
          .then((postObj) => {
            if (!mountedRef.current || !postObj) return;
            ensureUsersLoaded([postObj.author_id]);
            setPosts((prev) => {
              const exists = prev.some((item) => item.id === postObj.id);
              if (exists) {
                return prev.map((item) => (item.id === postObj.id ? postObj : item));
              }
              return [postObj, ...prev];
            });
          })
          .catch(() => {});
      }
      return;
    }

    if (
      (event.type === 'ROOM_MEMBER_JOINED' || event.type === 'ROOM_MEMBER_LEFT') &&
      event.roomId === community.id
    ) {
      apiRequest(`/kernel/communities/${community.id}/members?take=100`)
        .then((nextMembers) => {
          if (!mountedRef.current || !Array.isArray(nextMembers)) return;
          setMembers(nextMembers);
          ensureUsersLoaded(nextMembers.map((m) => m.user_id));
          onCommunityUpdated?.({
            ...community,
            user_count: nextMembers.length,
          });
        })
        .catch(() => {});
      return;
    }

    if (event.type === 'ROOM_UPDATED' && event.roomId === community.id) {
      apiRequest(`/kernel/communities/${community.id}`)
        .then((updated) => {
          if (mountedRef.current && updated) {
            onCommunityUpdated?.(updated);
          }
        })
        .catch(() => {});
      return;
    }

    if (
      (event.type === 'COMMUNITY_TOPIC_ADDED' ||
        event.type === 'COMMUNITY_TOPIC_REMOVED') &&
      (event.communityId === community.id || event.roomId === community.id)
    ) {
      apiRequest(`/topics/communities/${community.id}/topics`)
        .then((topicsData) => {
          if (mountedRef.current && Array.isArray(topicsData)) {
            setCommunityTopics(topicsData);
          }
        })
        .catch(() => {});
      return;
    }

    if (
      (event.type === 'USER_UPDATED' || event.type === 'USER_PROFILE_UPDATED') &&
      event.entityId &&
      event.entityId !== currentUser?.id
    ) {
      const targetUserId = String(event.entityId);
      const isKnownHere =
        Boolean(usersCache[targetUserId]) ||
        members.some((m) => m.user_id === targetUserId) ||
        posts.some((p) => p.author_id === targetUserId);
      if (!isKnownHere) return;

      if (event.type === 'USER_UPDATED') {
        apiRequest(`/user/${targetUserId}`)
          .then((u) => {
            if (mountedRef.current && u) {
              setUsersCache((prev) => ({ ...prev, [targetUserId]: u }));
            }
          })
          .catch(() => {});
      }
      if (event.type === 'USER_PROFILE_UPDATED') {
        apiFetchBlobUrl(`/user/profile/${targetUserId}?v=${Date.now()}`)
          .then((url) => {
            if (!url) return;
            if (!mountedRef.current) {
              URL.revokeObjectURL(url);
              return;
            }
            if (memberAvatarsRef.current[targetUserId] && memberAvatarsRef.current[targetUserId] !== url) {
              URL.revokeObjectURL(memberAvatarsRef.current[targetUserId]);
            }
            memberAvatarsRef.current[targetUserId] = url;
            setMemberAvatars((prev) => ({ ...prev, [targetUserId]: url }));
          })
          .catch(() => {});
      }
    }
  });

  const isOwner = community.owner_id === currentUser?.id;
  const isMember =
    isOwner || members.some((member) => member.user_id === currentUser?.id);

  async function handleJoin() {
    if (membershipBusy) return;
    setMembershipBusy(true);
    setError('');
    try {
      const membership = await apiRequest(
        `/kernel/communities/${community.id}/join`,
        { method: 'POST' }
      );
      setMembers((prev) =>
        prev.some((m) => m.id === membership.id || m.user_id === membership.user_id)
          ? prev
          : [...prev, membership]
      );
      onCommunityUpdated?.({
        ...community,
        user_count: (community.user_count || 0) + 1,
      });
    } catch (err) {
      setError(err.message || 'Não foi possível entrar na comunidade.');
    } finally {
      setMembershipBusy(false);
    }
  }

  async function handleLeave() {
    if (membershipBusy || isOwner) return;
    setMembershipBusy(true);
    setError('');
    try {
      await apiRequest(`/kernel/communities/${community.id}/leave`, {
        method: 'DELETE',
      });
      setMembers((prev) => prev.filter((m) => m.user_id !== currentUser?.id));
      onCommunityUpdated?.({
        ...community,
        user_count: Math.max(0, (community.user_count || 1) - 1),
      });
    } catch (err) {
      setError(err.message || 'Não foi possível sair da comunidade.');
    } finally {
      setMembershipBusy(false);
    }
  }

  const bannerSrc = base64ToImageSrc(community.banner);
  const profileSrc = base64ToImageSrc(community.profile);

  return (
    <div className="wf-community-layout">
      <div className="wf-community-feed">
        <header className="wf-community-header">
          <HandleBanner
            src={bannerSrc}
            handle={community.handle}
            alt={`Banner de ${community.nickname}`}
            className="wf-community-banner-box"
            imgClassName="wf-community-banner-img"
          />

          <div className="wf-community-title-row">
            <div className="wf-community-identity">
              <ProfileAvatar
                src={profileSrc}
                nickname={community.nickname}
                handle={community.handle}
                alt={`Foto de ${community.nickname}`}
                className="wf-community-avatar-box"
                imgClassName="wf-community-avatar-img-fill"
                initialClassName="wf-avatar-initial wf-avatar-initial-md"
              />
              <div>
                <h2>{community.nickname}</h2>
                <p className="wf-meta">
                  @{community.handle} · {members.length} membro(s)
                </p>
              </div>
            </div>

            <div className="wf-action-group">
              <button
                type="button"
                className="wf-mini-btn wf-members-mobile-btn"
                onClick={() => setMobileMembersOpen((prev) => !prev)}
              >
                Membros ({members.length})
              </button>

              {isOwner ? (
                <span className="wf-badge">DONO</span>
              ) : isMember ? (
                <button
                  type="button"
                  className="wf-btn"
                  disabled={membershipBusy}
                  onClick={handleLeave}
                >
                  {membershipBusy ? '…' : 'Sair'}
                </button>
              ) : (
                <button
                  type="button"
                  className="wf-btn wf-btn-primary"
                  disabled={membershipBusy}
                  onClick={handleJoin}
                >
                  {membershipBusy ? '…' : 'Entrar'}
                </button>
              )}

              {isMember ? (
                <button
                  type="button"
                  className="wf-btn wf-btn-primary"
                  onClick={() => setShowNewPost((prev) => !prev)}
                >
                  {showNewPost ? 'Fechar' : '+ Novo Post'}
                </button>
              ) : null}
            </div>
          </div>

          {community.description ? (
            <p className="wf-community-desc">{community.description}</p>
          ) : null}

          {communityTopics.length > 0 ? (
            <div className="wf-topics-chips">
              {communityTopics.map((assignment) => (
                <span key={assignment.id} className="wf-badge">
                  #{assignment.topic?.handle || assignment.topic_id}
                </span>
              ))}
            </div>
          ) : null}
        </header>

        {!isMember ? (
          <div className="wf-join-notice">
            <span>
              Entre na comunidade para criar posts, votar em enquetes e comentar.
            </span>
          </div>
        ) : null}

        {showNewPost ? (
          <NewPostForm
            communityId={community.id}
            onCancel={() => setShowNewPost(false)}
            onCreated={(created) => {
              setPosts((prev) =>
                prev.some((p) => p.id === created.id) ? prev : [created, ...prev]
              );
              setShowNewPost(false);
            }}
          />
        ) : null}

        {error ? <p className="wf-error">{error}</p> : null}

        {loading ? (
          <p className="wf-status">Carregando histórico de posts…</p>
        ) : posts.length === 0 ? (
          <div className="wf-empty-wall">
            <p>Nenhum post nesta comunidade ainda.</p>
          </div>
        ) : (
          <div className="wf-posts-list">
            {posts.map((post) => (
              <PostCard
                key={post.id}
                post={post}
                reactionSummary={reactionSummaries[post.id] || null}
                currentUserId={currentUser?.id}
                communityOwnerId={community.owner_id}
                isMember={isMember}
                resolveUserLabel={resolveUserLabel}
                resolveUserProfile={resolveUserProfile}
                ensureUsersLoaded={ensureUsersLoaded}
                onSelectUser={handleSelectUserById}
                onPostUpdated={(updated) =>
                  setPosts((prev) =>
                    prev.map((item) => (item.id === updated.id ? updated : item))
                  )
                }
                onPostDeleted={(deletedId) =>
                  setPosts((prev) => prev.filter((item) => item.id !== deletedId))
                }
              />
            ))}
          </div>
        )}
      </div>

      <CommunityMembersSidebar
        members={members}
        ownerId={community.owner_id}
        resolveUserLabel={resolveUserLabel}
        resolveUserProfile={resolveUserProfile}
        onSelectUser={onSelectUser}
        isOpenMobile={mobileMembersOpen}
        onCloseMobile={() => setMobileMembersOpen(false)}
      />
    </div>
  );
}
