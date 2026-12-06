import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiFetchBlobUrl, apiRequest } from '../api/client.js';
import { base64ToImageSrc } from '../utils/media.js';
import { HandleBanner, ProfileAvatar } from '../components/DefaultMedia.jsx';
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

export default function ProfileWall({
  user = null,
  currentUser = null,
  currentUserAvatarUrl = '',
  communities = [],
  onSelectCommunity,
  onOpenCreateCommunity,
  onOpenSettings,
  onUserUpdated,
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

  const [editingBio, setEditingBio] = useState(false);
  const [editNickname, setEditNickname] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [savingBio, setSavingBio] = useState(false);
  const [bioError, setBioError] = useState('');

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
    setError('');
    setEditingBio(false);
    setLocalFollowingVisitor(false);
    setProfileDetails(targetUser || null);

    if (!profileUserId || !isUuid(profileUserId)) {
      setTrackedMediaUrl('avatar', '');
      setTrackedMediaUrl('banner', '');
      setFollowers([]);
      setFollowing([]);
      setInterests([]);
      setUserCommunities(
        communities.filter((c) => c.owner_id === profileUserId)
      );
      setLoading(false);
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
      setUserCommunities(
        memberChecks.filter((entry) => entry.isMember).map((entry) => entry.community)
      );
    } catch (err) {
      if (!mountedRef.current) return;
      setError(err.message || 'Não foi possível carregar dados do perfil.');
    } finally {
      if (mountedRef.current) setLoading(false);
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

  function handleOpenBioEdit() {
    if (!isOwnProfile) return;
    setEditNickname(displayedProfile.nickname || '');
    setEditDescription(displayedProfile.description || '');
    setBioError('');
    setEditingBio(true);
  }

  async function handleSaveBio(e) {
    e.preventDefault();
    if (!isOwnProfile || savingBio) return;

    const cleanNickname = editNickname.trim();
    if (!cleanNickname) {
      setBioError('O apelido não pode ficar em branco.');
      return;
    }

    setBioError('');
    setSavingBio(true);

    try {
      if (isUuid(profileUserId)) {
        const updated = await apiRequest(`/user/${profileUserId}`, {
          method: 'PUT',
          body: JSON.stringify({
            nickname: cleanNickname,
            description: editDescription.trim(),
            gender: displayedProfile.gender || null,
            pronouns: displayedProfile.pronouns || null,
          }),
        });
        setProfileDetails(updated);
        onUserUpdated?.(updated);
      } else {
        const updatedLocal = {
          ...displayedProfile,
          nickname: cleanNickname,
          description: editDescription.trim(),
        };
        setProfileDetails(updatedLocal);
        onUserUpdated?.(updatedLocal);
      }
      setEditingBio(false);
    } catch (err) {
      setBioError(err.message || 'Não foi possível atualizar o perfil.');
    } finally {
      setSavingBio(false);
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
                    className="wf-btn"
                    onClick={editingBio ? () => setEditingBio(false) : handleOpenBioEdit}
                  >
                    {editingBio ? 'Cancelar edição' : 'Editar Perfil'}
                  </button>

                  {onOpenSettings ? (
                    <button
                      type="button"
                      className="wf-btn"
                      onClick={onOpenSettings}
                    >
                      Configurações
                    </button>
                  ) : null}

                  {onOpenCreateCommunity ? (
                    <button
                      type="button"
                      className="wf-btn wf-btn-primary"
                      onClick={onOpenCreateCommunity}
                    >
                      + Nova Comunidade
                    </button>
                  ) : null}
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

          {editingBio && isOwnProfile ? (
            <form className="wf-inline-edit-form" onSubmit={handleSaveBio}>
              <input
                type="text"
                className="wf-input"
                placeholder="Seu apelido"
                value={editNickname}
                onChange={(e) => setEditNickname(e.target.value)}
                required
              />
              <textarea
                className="wf-textarea"
                rows={3}
                placeholder="Escreva uma descrição sobre você..."
                value={editDescription}
                onChange={(e) => setEditDescription(e.target.value)}
              />
              {bioError ? <p className="wf-error">{bioError}</p> : null}
              <div className="wf-form-actions">
                <button
                  type="button"
                  className="wf-mini-btn"
                  onClick={() => setEditingBio(false)}
                  disabled={savingBio}
                >
                  Cancelar
                </button>
                <button type="submit" className="wf-btn wf-btn-primary" disabled={savingBio}>
                  {savingBio ? 'Salvando…' : 'Salvar perfil'}
                </button>
              </div>
            </form>
          ) : displayedProfile.description ? (
            <p className="wf-community-desc">{displayedProfile.description}</p>
          ) : (
            <p className="wf-meta">
              {isOwnProfile
                ? 'Nenhuma bio informada ainda. Clique em "Editar Perfil" para adicionar.'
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

            {isOwnProfile && onOpenSettings ? (
              <button
                type="button"
                className="wf-mini-btn"
                onClick={onOpenSettings}
              >
                Gerenciar interesses
              </button>
            ) : null}
          </div>
        </header>

        {error ? <p className="wf-error">{error}</p> : null}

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
