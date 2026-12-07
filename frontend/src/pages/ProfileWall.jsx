import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiFetchBlobUrl, apiRequest } from '../api/client.js';
import { base64ToImageSrc } from '../utils/media.js';
import { HandleBanner, ProfileAvatar } from '../components/DefaultMedia.jsx';
import ReactionBar from '../components/ReactionBar.jsx';
import { useRealtimeSubscription } from '../hooks/useRealtimeSubscription.js';
import '../styles/CommunityWall.css';

const GENDER_LABELS = {
  MALE: 'Masculino',
  FEMALE: 'Feminino',
  NON_BINARY: 'Não-binário',
  OTHER: 'Outro',
  PREFER_NOT_TO_SAY: 'Prefiro não informar',
};

const PRONOUN_LABELS = {
  HE_HIM: 'Ele/Dele',
  SHE_HER: 'Ela/Dela',
  THEY_THEM: 'Elu/Delu',
  ANY: 'Qualquer pronome',
  OTHER: 'Outro',
};

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(value) {
  return UUID_REGEX.test(String(value || ''));
}

function formatRemainingTime(expiresAt) {
  if (!expiresAt) return '';
  const diffMs = new Date(expiresAt).getTime() - Date.now();
  if (!Number.isFinite(diffMs) || diffMs <= 0) return 'expirada';
  const totalMinutes = Math.floor(diffMs / 60000);
  if (totalMinutes < 1) return 'expira em menos de 1 min';
  if (totalMinutes < 60) return `expira em ${totalMinutes} min`;
  const totalHours = Math.floor(totalMinutes / 60);
  if (totalHours < 24) return `expira em ${totalHours}h`;
  const days = Math.floor(totalHours / 24);
  return `expira em ${days}d`;
}

export default function ProfileWall({
  user = null,
  currentUser = null,
  currentUserAvatarUrl = '',
  communities = [],
  onSelectCommunity,
  onFollowChanged,
}) {
  const targetUser = user || currentUser;
  const profileUserId = targetUser?.id || '';
  const isOwnProfile = Boolean(
    currentUser?.id && (!profileUserId || profileUserId === currentUser.id)
  );

  const [profileDetails, setProfileDetails] = useState(targetUser || null);
  const [profileAvatarUrl, setProfileAvatarUrl] = useState('');
  const [bannerUrl, setBannerUrl] = useState('');
  const [followers, setFollowers] = useState([]);
  const [following, setFollowing] = useState([]);
  const [interests, setInterests] = useState([]);
  const [userCommunities, setUserCommunities] = useState([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [followBusy, setFollowBusy] = useState(false);
  const [leavingCommunityId, setLeavingCommunityId] = useState('');
  const [localFollowingVisitor, setLocalFollowingVisitor] = useState(false);

  const [notes, setNotes] = useState([]);
  const [notesLoading, setNotesLoading] = useState(false);
  const [noteComposerOpen, setNoteComposerOpen] = useState(false);
  const [noteContent, setNoteContent] = useState('');
  const [noteSaving, setNoteSaving] = useState(false);
  const [noteError, setNoteError] = useState('');
  const [deletingNoteId, setDeletingNoteId] = useState('');

  const mediaUrlsRef = useRef({ avatar: '', banner: '' });
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    const mediaUrls = mediaUrlsRef.current;
    return () => {
      mountedRef.current = false;
      if (mediaUrls.avatar) URL.revokeObjectURL(mediaUrls.avatar);
      if (mediaUrls.banner) URL.revokeObjectURL(mediaUrls.banner);
    };
  }, []);

  const setTrackedMediaUrl = useCallback((kind, nextUrl) => {
    const prev = mediaUrlsRef.current[kind];
    if (prev && prev !== nextUrl) {
      URL.revokeObjectURL(prev);
    }
    mediaUrlsRef.current[kind] = nextUrl || '';
    if (kind === 'avatar') {
      setProfileAvatarUrl(nextUrl || '');
    } else {
      setBannerUrl(nextUrl || '');
    }
  }, []);

  const loadProfileData = useCallback(async () => {
    setLoading(true);
    setNotesLoading(true);
    setError('');
    setNoteComposerOpen(false);
    setNoteContent('');
    setNoteError('');
    setLocalFollowingVisitor(false);
    setProfileDetails(targetUser || null);

    if (!profileUserId || !isUuid(profileUserId)) {
      setTrackedMediaUrl('avatar', '');
      setTrackedMediaUrl('banner', '');
      setFollowers([]);
      setFollowing([]);
      setInterests([]);
      setNotes([]);
      setUserCommunities(
        communities.filter((c) => c.owner_id === profileUserId)
      );
      setLoading(false);
      setNotesLoading(false);
      return;
    }

    const cacheBust = Date.now();
    try {
      const [
        userData,
        fetchedAvatarUrl,
        fetchedBannerUrl,
        followersData,
        followingData,
        interestsData,
        fetchedCommunities,
        notesData,
      ] = await Promise.all([
        apiRequest(`/user/${profileUserId}`).catch(() => null),
        isOwnProfile
          ? Promise.resolve('')
          : apiFetchBlobUrl(`/user/profile/${profileUserId}?v=${cacheBust}`),
        apiFetchBlobUrl(`/user/banner/${profileUserId}?v=${cacheBust}`),
        apiRequest(`/user/followers/${profileUserId}`).catch(() => []),
        apiRequest(`/user/following/${profileUserId}`).catch(() => []),
        apiRequest(
          isOwnProfile
            ? '/topics/me/interests'
            : `/topics/users/${profileUserId}/interests`
        ).catch(() => []),
        apiRequest('/kernel/communities?take=100').catch(() => communities),
        apiRequest(
          `/user-notes/?author_id=${encodeURIComponent(profileUserId)}`
        ).catch(() => []),
      ]);

      const allCommunities = Array.isArray(fetchedCommunities)
        ? fetchedCommunities
        : communities;

      const memberChecks = await Promise.all(
        allCommunities.map(async (comm) => {
          if (comm.owner_id === profileUserId) {
            return { community: comm, isMember: true };
          }
          const membersList = await apiRequest(
            `/kernel/communities/${comm.id}/members?take=100`
          ).catch(() => []);
          const memberMatch =
            Array.isArray(membersList) &&
            membersList.some((m) => m.user_id === profileUserId);
          return { community: comm, isMember: memberMatch };
        })
      );

      if (!mountedRef.current) {
        if (fetchedAvatarUrl) URL.revokeObjectURL(fetchedAvatarUrl);
        if (fetchedBannerUrl) URL.revokeObjectURL(fetchedBannerUrl);
        return;
      }

      if (userData) {
        setProfileDetails(userData);
      }

      setTrackedMediaUrl('avatar', fetchedAvatarUrl || '');
      setTrackedMediaUrl('banner', fetchedBannerUrl || '');
      setFollowers(Array.isArray(followersData) ? followersData : []);
      setFollowing(Array.isArray(followingData) ? followingData : []);
      setInterests(Array.isArray(interestsData) ? interestsData : []);
      setNotes(Array.isArray(notesData) ? notesData : []);
      setUserCommunities(
        memberChecks.filter((entry) => entry.isMember).map((entry) => entry.community)
      );
    } catch (err) {
      if (!mountedRef.current) return;
      setError(err.message || 'Não foi possível carregar dados do perfil.');
    } finally {
      if (mountedRef.current) {
        setLoading(false);
        setNotesLoading(false);
      }
    }
  }, [
    communities,
    isOwnProfile,
    profileUserId,
    setTrackedMediaUrl,
    targetUser,
  ]);

  useEffect(() => {
    loadProfileData();
  }, [loadProfileData]);

  useRealtimeSubscription((event) => {
    if (!event?.type || !profileUserId || !isUuid(profileUserId)) return;

    if (
      event.type === 'NOTE_CREATED' ||
      event.type === 'NOTE_DELETED' ||
      event.type === 'NOTE_EXPIRED'
    ) {
      const noteAuthor = String(event.authorId || event.actorId || '');
      if (noteAuthor && noteAuthor !== profileUserId) return;
      if (
        (event.type === 'NOTE_DELETED' || event.type === 'NOTE_EXPIRED') &&
        event.noteId
      ) {
        setNotes((prev) => prev.filter((item) => item.id !== event.noteId));
        return;
      }
      apiRequest(`/user-notes/?author_id=${encodeURIComponent(profileUserId)}`)
        .then((notesData) => {
          if (mountedRef.current && Array.isArray(notesData)) {
            setNotes(notesData);
          }
        })
        .catch(() => {});
      return;
    }

    if (event.type === 'USER_FOLLOWED' || event.type === 'USER_UNFOLLOWED') {
      if (event.targetUserId === profileUserId) {
        apiRequest(`/user/followers/${profileUserId}`)
          .then((list) => {
            if (mountedRef.current && Array.isArray(list)) {
              setFollowers(list);
            }
          })
          .catch(() => {});
      }
      if (event.followerId === profileUserId) {
        apiRequest(`/user/following/${profileUserId}`)
          .then((list) => {
            if (mountedRef.current && Array.isArray(list)) {
              setFollowing(list);
            }
          })
          .catch(() => {});
      }
      return;
    }

    if (
      (event.type === 'USER_UPDATED' ||
        event.type === 'USER_PROFILE_UPDATED' ||
        event.type === 'USER_BANNER_UPDATED') &&
      event.entityId === profileUserId
    ) {
      if (event.type === 'USER_UPDATED') {
        apiRequest(`/user/${profileUserId}`)
          .then((userData) => {
            if (mountedRef.current && userData) {
              setProfileDetails(userData);
            }
          })
          .catch(() => {});
      } else if (event.type === 'USER_PROFILE_UPDATED' && !isOwnProfile) {
        apiFetchBlobUrl(`/user/profile/${profileUserId}?v=${Date.now()}`)
          .then((url) => {
            if (!mountedRef.current) {
              if (url) URL.revokeObjectURL(url);
              return;
            }
            setTrackedMediaUrl('avatar', url || '');
          })
          .catch(() => {});
      } else if (event.type === 'USER_BANNER_UPDATED') {
        apiFetchBlobUrl(`/user/banner/${profileUserId}?v=${Date.now()}`)
          .then((url) => {
            if (!mountedRef.current) {
              if (url) URL.revokeObjectURL(url);
              return;
            }
            setTrackedMediaUrl('banner', url || '');
          })
          .catch(() => {});
      }
      return;
    }

    if (
      (event.type === 'INTEREST_ADDED' || event.type === 'INTEREST_REMOVED') &&
      event.userId === profileUserId
    ) {
      apiRequest(
        isOwnProfile ? '/topics/me/interests' : `/topics/users/${profileUserId}/interests`
      )
        .then((interestsData) => {
          if (mountedRef.current && Array.isArray(interestsData)) {
            setInterests(interestsData);
          }
        })
        .catch(() => {});
      return;
    }

    if (
      (event.type === 'ROOM_MEMBER_JOINED' || event.type === 'ROOM_MEMBER_LEFT') &&
      event.userId === profileUserId
    ) {
      apiRequest(`/kernel/communities?member_id=${encodeURIComponent(profileUserId)}&take=100`)
        .then((list) => {
          if (mountedRef.current && Array.isArray(list)) {
            setUserCommunities(list);
          }
        })
        .catch(() => {});
    }
  });

  const displayedProfile = useMemo(
    () => profileDetails || targetUser || {},
    [profileDetails, targetUser]
  );
  const displayNickname = displayedProfile.nickname || 'Usuário';
  const displayHandle = displayedProfile.handle || '';
  const effectiveAvatarUrl = isOwnProfile
    ? currentUserAvatarUrl || profileAvatarUrl
    : profileAvatarUrl;

  const isFollowingVisitor = useMemo(() => {
    if (isOwnProfile) return false;
    if (currentUser?.id && followers.some((f) => f.id === currentUser.id)) {
      return true;
    }
    return localFollowingVisitor;
  }, [currentUser?.id, followers, isOwnProfile, localFollowingVisitor]);

  async function handleToggleFollow() {
    if (isOwnProfile || followBusy || !currentUser?.id || !profileUserId) return;
    setFollowBusy(true);
    setError('');

    const canCallApi = isUuid(currentUser.id) && isUuid(profileUserId);

    try {
      if (isFollowingVisitor) {
        if (canCallApi) {
          await apiRequest(`/user/${currentUser.id}/follow/${profileUserId}`, {
            method: 'DELETE',
          });
        }
        setLocalFollowingVisitor(false);
        setFollowers((prev) => prev.filter((f) => f.id !== currentUser.id));
        onFollowChanged?.();
      } else {
        if (canCallApi) {
          await apiRequest(`/user/${currentUser.id}/follow/${profileUserId}`, {
            method: 'POST',
          });
        }
        setLocalFollowingVisitor(true);
        setFollowers((prev) =>
          prev.some((f) => f.id === currentUser.id)
            ? prev
            : [
                {
                  id: currentUser.id,
                  nickname: currentUser.nickname,
                  handle: currentUser.handle,
                },
                ...prev,
              ]
        );
        onFollowChanged?.();
      }
    } catch (err) {
      setError(err.message || 'Não foi possível atualizar o status de seguidor.');
    } finally {
      setFollowBusy(false);
    }
  }

  async function handleLeaveCommunity(comm) {
    if (!isOwnProfile || leavingCommunityId || comm.owner_id === profileUserId) {
      return;
    }
    setLeavingCommunityId(comm.id);
    setError('');
    try {
      await apiRequest(`/kernel/communities/${comm.id}/leave`, {
        method: 'DELETE',
      });
      setUserCommunities((prev) => prev.filter((item) => item.id !== comm.id));
    } catch (err) {
      setError(err.message || 'Não foi possível sair da comunidade.');
    } finally {
      setLeavingCommunityId('');
    }
  }

  function handleToggleNoteComposer() {
    setNoteError('');
    setNoteComposerOpen((prev) => {
      if (prev) setNoteContent('');
      return !prev;
    });
  }

  async function handleCreateNote(e) {
    e.preventDefault();
    if (!isOwnProfile || noteSaving) return;

    const content = noteContent.trim();
    if (!content) {
      setNoteError('Escreva algo para publicar a nota.');
      return;
    }

    setNoteError('');
    setNoteSaving(true);

    try {
      const created = await apiRequest('/user-notes/', {
        method: 'POST',
        body: JSON.stringify({ content }),
      });
      if (created) {
        setNotes((prev) => [created, ...prev]);
      }
      setNoteContent('');
      setNoteComposerOpen(false);
    } catch (err) {
      setNoteError(err.message || 'Não foi possível publicar a nota.');
    } finally {
      setNoteSaving(false);
    }
  }

  async function handleDeleteNote(noteId) {
    if (!noteId || deletingNoteId) return;
    setDeletingNoteId(noteId);
    setError('');
    try {
      await apiRequest(`/user-notes/${encodeURIComponent(noteId)}`, {
        method: 'DELETE',
      });
      setNotes((prev) => prev.filter((note) => note.id !== noteId));
    } catch (err) {
      setError(err.message || 'Não foi possível apagar a nota.');
    } finally {
      setDeletingNoteId('');
    }
  }

  const genderLabel = GENDER_LABELS[displayedProfile.gender] || '';
  const pronounLabel = PRONOUN_LABELS[displayedProfile.pronouns] || '';

  return (
    <div className="wf-community-layout" data-profile-user-id={profileUserId}>
      <div className="wf-community-feed">
        <header className="wf-community-header">
          <HandleBanner
            src={bannerUrl}
            handle={displayHandle || displayNickname}
            alt={`Banner de ${displayNickname}`}
            className="wf-community-banner-box"
            imgClassName="wf-community-banner-img"
          />

          <div className="wf-community-title-row">
            <div className="wf-community-identity">
              <ProfileAvatar
                src={effectiveAvatarUrl}
                nickname={displayNickname}
                handle={displayHandle}
                alt={`Foto de ${displayNickname}`}
                className="wf-community-avatar-box"
                imgClassName="wf-community-avatar-img-fill"
                initialClassName="wf-avatar-initial wf-avatar-initial-md"
              />
              <div>
                <h2>{displayNickname}</h2>
                <p className="wf-meta">
                  {displayHandle ? `@${displayHandle} · ` : ''}
                  {followers.length} seguidor(es) · {following.length} seguindo
                </p>
                {genderLabel || pronounLabel ? (
                  <p className="wf-meta">
                    {[pronounLabel, genderLabel].filter(Boolean).join(' · ')}
                  </p>
                ) : null}
              </div>
            </div>

            <div className="wf-action-group">
              {isOwnProfile ? (
                <>
                  <span className="wf-badge">SEU PERFIL</span>

                  <button
                    type="button"
                    className="wf-btn wf-btn-primary"
                    onClick={handleToggleNoteComposer}
                  >
                    {noteComposerOpen ? 'Cancelar nota' : 'Postar nota'}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className={`wf-btn ${isFollowingVisitor ? '' : 'wf-btn-primary'}`}
                  disabled={followBusy}
                  onClick={handleToggleFollow}
                >
                  {followBusy
                    ? '…'
                    : isFollowingVisitor
                      ? 'Seguindo'
                      : 'Seguir'}
                </button>
              )}
            </div>
          </div>

          {noteComposerOpen && isOwnProfile ? (
            <form className="wf-inline-edit-form" onSubmit={handleCreateNote}>
              <textarea
                className="wf-textarea"
                rows={3}
                maxLength={280}
                placeholder="No que você está pensando? (máx. 280 caracteres)"
                value={noteContent}
                onChange={(e) => setNoteContent(e.target.value)}
              />
              <span className="wf-note-char-count">{noteContent.length}/280</span>
              {noteError ? <p className="wf-error">{noteError}</p> : null}
              <div className="wf-form-actions">
                <button
                  type="button"
                  className="wf-mini-btn"
                  onClick={handleToggleNoteComposer}
                  disabled={noteSaving}
                >
                  Cancelar
                </button>
                <button type="submit" className="wf-btn wf-btn-primary" disabled={noteSaving}>
                  {noteSaving ? 'Publicando…' : 'Publicar nota'}
                </button>
              </div>
            </form>
          ) : displayedProfile.description ? (
            <p className="wf-community-desc">{displayedProfile.description}</p>
          ) : (
            <p className="wf-meta">
              {isOwnProfile
                ? 'Nenhuma bio informada ainda. Você pode adicioná-la nas Configurações.'
                : 'Este usuário ainda não adicionou uma descrição.'}
            </p>
          )}

          <div className="wf-profile-interests-row">
            {interests.length > 0 ? (
              <div className="wf-topics-chips">
                {interests.map((assignment) => (
                  <span key={assignment.id} className="wf-badge">
                    #{assignment.topic?.handle || assignment.topic_id}
                  </span>
                ))}
              </div>
            ) : (
              <span className="wf-meta">Nenhum interesse listado.</span>
            )}
          </div>
        </header>

        {error ? <p className="wf-error">{error}</p> : null}

        <section className="wf-notes-section">
          <div className="wf-form-header">
            <strong>NOTAS ({notes.length})</strong>
          </div>

          {notesLoading ? (
            <p className="wf-status">Carregando notas…</p>
          ) : notes.length === 0 ? (
            <div className="wf-empty-wall">
              <p>
                {isOwnProfile
                  ? 'Você ainda não publicou nenhuma nota.'
                  : 'Este usuário ainda não publicou nenhuma nota.'}
              </p>
            </div>
          ) : (
            <div className="wf-notes-list">
              {notes.map((note) => (
                <article key={note.id} className="wf-note-card">
                  <p className="wf-note-content">{note.content}</p>
                  <div className="wf-action-group wf-note-footer">
                    <span className="wf-meta">{formatRemainingTime(note.expires_at)}</span>
                    <ReactionBar targetType="NOTE" targetId={note.id} />
                    {isOwnProfile ? (
                      <button
                        type="button"
                        className="wf-mini-btn"
                        disabled={deletingNoteId === note.id}
                        onClick={() => handleDeleteNote(note.id)}
                      >
                        {deletingNoteId === note.id ? '…' : 'Apagar'}
                      </button>
                    ) : null}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        <section className="wf-profile-communities-section">
          <div className="wf-form-header">
            <strong>COMUNIDADES QUE PARTICIPA ({userCommunities.length})</strong>
          </div>

          {loading ? (
            <p className="wf-status">Carregando perfil e comunidades…</p>
          ) : userCommunities.length === 0 ? (
            <div className="wf-empty-wall">
              <p>
                {isOwnProfile
                  ? 'Você ainda não participa de nenhuma comunidade.'
                  : 'Este usuário ainda não participa de nenhuma comunidade.'}
              </p>
            </div>
          ) : (
            <div className="wf-profile-communities-list">
              {userCommunities.map((comm) => {
                const isCommOwner = comm.owner_id === profileUserId;
                const commAvatarSrc = base64ToImageSrc(comm.profile);

                return (
                  <article key={comm.id} className="wf-post-card wf-profile-community-card">
                    <div className="wf-community-title-row">
                      <div className="wf-community-identity">
                        <ProfileAvatar
                          src={commAvatarSrc}
                          nickname={comm.nickname}
                          handle={comm.handle}
                          alt={`Foto de ${comm.nickname}`}
                          className="wf-community-avatar-box"
                          imgClassName="wf-community-avatar-img-fill"
                          initialClassName="wf-avatar-initial wf-avatar-initial-md"
                        />
                        <div>
                          <h3 className="wf-post-title">{comm.nickname}</h3>
                          <p className="wf-meta">
                            @{comm.handle} · {comm.user_count || 0} membro(s)
                          </p>
                        </div>
                      </div>

                      <div className="wf-action-group">
                        {isCommOwner ? <span className="wf-badge">DONO</span> : null}

                        {isOwnProfile && !isCommOwner ? (
                          <button
                            type="button"
                            className="wf-mini-btn"
                            disabled={leavingCommunityId === comm.id}
                            onClick={() => handleLeaveCommunity(comm)}
                          >
                            {leavingCommunityId === comm.id ? '…' : 'Sair'}
                          </button>
                        ) : null}

                        <button
                          type="button"
                          className="wf-btn"
                          onClick={() => onSelectCommunity?.(comm)}
                        >
                          Abrir comunidade
                        </button>
                      </div>
                    </div>

                    {comm.description ? (
                      <p className="wf-community-desc">{comm.description}</p>
                    ) : null}
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
