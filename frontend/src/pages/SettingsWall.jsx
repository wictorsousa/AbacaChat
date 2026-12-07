import React, { useEffect, useRef, useState } from 'react';
import { apiFetchBlobUrl, apiRequest } from '../api/client.js';
import { formatHandleLabel, getInitialLetter } from '../components/DefaultMedia.jsx';
import '../styles/CommunityWall.css';
import '../styles/SettingsWall.css';

const MAX_USER_MEDIA_BYTES = 1800 * 1024; // ~1.75 MB (limite de 2 MB no Gateway)

const GENDER_OPTIONS = [
  { value: '', label: 'Não informado' },
  { value: 'MALE', label: 'Masculino' },
  { value: 'FEMALE', label: 'Feminino' },
  { value: 'NON_BINARY', label: 'Não-binário' },
  { value: 'OTHER', label: 'Outro' },
  { value: 'PREFER_NOT_TO_SAY', label: 'Prefiro não informar' },
];

const PRONOUN_OPTIONS = [
  { value: '', label: 'Não informado' },
  { value: 'HE_HIM', label: 'Ele/Dele' },
  { value: 'SHE_HER', label: 'Ela/Dela' },
  { value: 'THEY_THEM', label: 'Elu/Delu' },
  { value: 'ANY', label: 'Qualquer pronome' },
  { value: 'OTHER', label: 'Outro' },
];

function MediaUploadBox({
  label,
  variant = 'profile',
  previewUrl,
  nickname = '',
  handle = '',
  isUploading,
  onPickFile,
}) {
  const inputRef = useRef(null);

  return (
    <div className={`wf-media-picker wf-media-${variant}`}>
      <button
        type="button"
        className="wf-media-dropzone"
        onClick={() => inputRef.current?.click()}
        disabled={isUploading}
      >
        {previewUrl ? (
          <img src={previewUrl} alt={label} className="wf-media-preview" />
        ) : variant === 'profile' ? (
          <span className="wf-avatar-initial wf-avatar-initial-lg">
            {getInitialLetter(nickname, handle)}
          </span>
        ) : (
          <div className="wf-banner-handle-fallback">
            <span className="wf-banner-handle-pill">{formatHandleLabel(handle)}</span>
          </div>
        )}
      </button>

      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="wf-hidden-input"
        onChange={(e) => {
          const picked = e.target.files?.[0] || null;
          e.target.value = '';
          if (picked) onPickFile(picked);
        }}
      />

      <div className="wf-media-footer">
        <span className="wf-meta">
          {isUploading ? 'Enviando…' : `${label} · Clique para alterar (máx. 1,7 MB)`}
        </span>
      </div>
    </div>
  );
}

function SettingsMediaSection({
  nickname,
  handle,
  profileUrl,
  bannerUrl,
  uploadingKind,
  mediaStatus,
  mediaError,
  onUploadMedia,
}) {
  return (
    <section className="wf-settings-card">
      <h3>FOTO DE PERFIL E BANNER</h3>

      <div className="wf-settings-media-grid">
        <MediaUploadBox
          label="Foto de perfil"
          variant="profile"
          previewUrl={profileUrl}
          nickname={nickname}
          handle={handle}
          isUploading={uploadingKind === 'profile'}
          onPickFile={(file) => onUploadMedia('profile', file)}
        />

        <div className="wf-settings-media-banner-wrap">
          <MediaUploadBox
            label="Banner"
            variant="banner"
            previewUrl={bannerUrl}
            nickname={nickname}
            handle={handle}
            isUploading={uploadingKind === 'banner'}
            onPickFile={(file) => onUploadMedia('banner', file)}
          />
        </div>
      </div>

      {mediaError ? (
        <p className="wf-error" role="alert">
          {mediaError}
        </p>
      ) : null}
      {mediaStatus ? <p className="wf-status">{mediaStatus}</p> : null}
    </section>
  );
}

function SettingsProfileForm({
  handle,
  email,
  formState,
  onChangeField,
  onSubmit,
  saving,
  statusMsg,
  errorMsg,
}) {
  return (
    <form className="wf-settings-card" onSubmit={onSubmit}>
      <h3>INFORMAÇÕES DO USUÁRIO</h3>

      <div className="wf-settings-readonly-row">
        <div className="wf-settings-readonly-box">
          <strong>HANDLE:</strong> @{handle || '—'}
        </div>
        <div className="wf-settings-readonly-box">
          <strong>E-MAIL:</strong> {email || '—'}
        </div>
      </div>

      <div>
        <label className="wf-field-label" htmlFor="settings-nickname">
          NICKNAME
        </label>
        <input
          id="settings-nickname"
          type="text"
          className="wf-input"
          maxLength={60}
          value={formState.nickname}
          onChange={(e) => onChangeField('nickname', e.target.value)}
          required
        />
      </div>

      <div className="wf-settings-two-cols">
        <div>
          <label className="wf-field-label" htmlFor="settings-gender">
            GÊNERO
          </label>
          <select
            id="settings-gender"
            className="wf-select"
            value={formState.gender}
            onChange={(e) => onChangeField('gender', e.target.value)}
          >
            {GENDER_OPTIONS.map((opt) => (
              <option key={opt.value || 'empty'} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="wf-field-label" htmlFor="settings-pronouns">
            PRONOMES
          </label>
          <select
            id="settings-pronouns"
            className="wf-select"
            value={formState.pronouns}
            onChange={(e) => onChangeField('pronouns', e.target.value)}
          >
            {PRONOUN_OPTIONS.map((opt) => (
              <option key={opt.value || 'empty'} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div>
        <label className="wf-field-label" htmlFor="settings-description">
          DESCRIÇÃO / BIO
        </label>
        <textarea
          id="settings-description"
          className="wf-textarea"
          rows={4}
          maxLength={1000}
          placeholder="Conte um pouco sobre você…"
          value={formState.description}
          onChange={(e) => onChangeField('description', e.target.value)}
        />
      </div>

      {errorMsg ? (
        <p className="wf-error" role="alert">
          {errorMsg}
        </p>
      ) : null}
      {statusMsg ? <p className="wf-status">{statusMsg}</p> : null}

      <div className="wf-form-actions">
        <button type="submit" className="wf-btn wf-btn-primary" disabled={saving}>
          {saving ? 'Salvando…' : 'Salvar informações'}
        </button>
      </div>
    </form>
  );
}

function SettingsInterestsSection({
  topics,
  selectedIds,
  hasUnsavedChanges,
  onToggleTopic,
  onSaveInterests,
  saving,
  statusMsg,
  errorMsg,
}) {
  return (
    <section className="wf-settings-card">
      <h3>INTERESSES</h3>

      {topics.length === 0 ? (
        <p className="wf-meta">Nenhum tópico disponível no momento.</p>
      ) : (
        <div className="wf-settings-interests-grid" role="group" aria-label="Interesses do usuário">
          {topics.map((topic) => {
            const isSelected = selectedIds.includes(topic.id);
            return (
              <button
                key={topic.id}
                type="button"
                className={`wf-settings-interest-btn ${isSelected ? 'is-selected' : ''}`}
                onClick={() => onToggleTopic(topic.id)}
                aria-pressed={isSelected}
              >
                <span className="wf-settings-interest-name">
                  {isSelected ? '✓ ' : '○ '}
                  {topic.name}
                </span>
                <span className="wf-settings-interest-handle">#{topic.handle}</span>
              </button>
            );
          })}
        </div>
      )}

      {errorMsg ? (
        <p className="wf-error" role="alert">
          {errorMsg}
        </p>
      ) : null}
      {statusMsg ? <p className="wf-status">{statusMsg}</p> : null}

      <div className="wf-form-actions">
        {hasUnsavedChanges ? <span className="wf-meta">Alterações pendentes</span> : null}
        <button
          type="button"
          className="wf-btn wf-btn-primary"
          onClick={onSaveInterests}
          disabled={saving || topics.length === 0}
        >
          {saving ? 'Salvando…' : 'Salvar interesses'}
        </button>
      </div>
    </section>
  );
}

export default function SettingsWall({
  user,
  onClose,
  onUserUpdated,
  onAvatarUpdated,
}) {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [userMeta, setUserMeta] = useState({
    handle: user?.handle || '',
    email: user?.email || '',
  });
  const [profileForm, setProfileForm] = useState({
    nickname: user?.nickname || '',
    description: '',
    gender: '',
    pronouns: '',
  });

  const [profilePreviewUrl, setProfilePreviewUrl] = useState('');
  const [bannerPreviewUrl, setBannerPreviewUrl] = useState('');
  const blobUrlsRef = useRef({ profile: '', banner: '' });

  const [uploadingKind, setUploadingKind] = useState('');
  const [mediaStatus, setMediaStatus] = useState('');
  const [mediaError, setMediaError] = useState('');

  const [savingProfile, setSavingProfile] = useState(false);
  const [profileStatus, setProfileStatus] = useState('');
  const [profileError, setProfileError] = useState('');

  const [topics, setTopics] = useState([]);
  const [savedInterestIds, setSavedInterestIds] = useState([]);
  const [selectedInterestIds, setSelectedInterestIds] = useState([]);
  const [savingInterests, setSavingInterests] = useState(false);
  const [interestsStatus, setInterestsStatus] = useState('');
  const [interestsError, setInterestsError] = useState('');

  function setTrackedBlobUrl(kind, nextUrl) {
    const prev = blobUrlsRef.current[kind];
    if (prev && prev !== nextUrl) {
      URL.revokeObjectURL(prev);
    }
    blobUrlsRef.current[kind] = nextUrl || '';
    if (kind === 'profile') {
      setProfilePreviewUrl(nextUrl || '');
    } else {
      setBannerPreviewUrl(nextUrl || '');
    }
  }

  useEffect(() => {
    return () => {
      if (blobUrlsRef.current.profile) URL.revokeObjectURL(blobUrlsRef.current.profile);
      if (blobUrlsRef.current.banner) URL.revokeObjectURL(blobUrlsRef.current.banner);
    };
  }, []);

  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;
    setLoading(true);
    setLoadError('');

    const cacheBust = Date.now();
    Promise.all([
      apiRequest(`/user/${user.id}`),
      apiFetchBlobUrl(`/user/profile/${user.id}?v=${cacheBust}`),
      apiFetchBlobUrl(`/user/banner/${user.id}?v=${cacheBust}`),
      apiRequest('/topics/?take=100').catch(() => []),
      apiRequest('/topics/me/interests').catch(() => []),
    ])
      .then(([userDetails, fetchedProfileUrl, fetchedBannerUrl, allTopics, myInterests]) => {
        if (cancelled) {
          if (fetchedProfileUrl) URL.revokeObjectURL(fetchedProfileUrl);
          if (fetchedBannerUrl) URL.revokeObjectURL(fetchedBannerUrl);
          return;
        }

        if (userDetails) {
          setUserMeta({
            handle: userDetails.handle || user.handle || '',
            email: userDetails.email || user.email || '',
          });
          setProfileForm({
            nickname: userDetails.nickname || '',
            description: userDetails.description || '',
            gender: userDetails.gender || '',
            pronouns: userDetails.pronouns || '',
          });
        }

        setTrackedBlobUrl('profile', fetchedProfileUrl || '');
        setTrackedBlobUrl('banner', fetchedBannerUrl || '');

        setTopics(Array.isArray(allTopics) ? allTopics : []);
        const currentIds = Array.isArray(myInterests)
          ? myInterests.map((item) => item.topic_id).filter(Boolean)
          : [];
        setSavedInterestIds(currentIds);
        setSelectedInterestIds(currentIds);
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError(err.message || 'Não foi possível carregar as configurações.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  async function handleUploadMedia(kind, file) {
    if (!user?.id || uploadingKind) return;
    if (file.size > MAX_USER_MEDIA_BYTES) {
      setMediaError('A imagem deve ter no máximo ~1,7 MB (limite de 2 MB no Gateway).');
      setMediaStatus('');
      return;
    }

    setMediaError('');
    setMediaStatus('');
    setUploadingKind(kind);

    try {
      const formData = new FormData();
      formData.append('file', file);
      const endpoint =
        kind === 'profile' ? `/user/profile/${user.id}` : `/user/banner/${user.id}`;
      await apiRequest(endpoint, {
        method: 'PATCH',
        body: formData,
      });

      const localPreview = URL.createObjectURL(file);
      setTrackedBlobUrl(kind, localPreview);

      setMediaStatus(
        kind === 'profile'
          ? 'Foto de perfil atualizada com sucesso.'
          : 'Banner atualizado com sucesso.'
      );
      if (kind === 'profile') {
        onAvatarUpdated?.();
      }
    } catch (err) {
      setMediaError(err.message || 'Não foi possível enviar a imagem.');
    } finally {
      setUploadingKind('');
    }
  }

  async function handleSaveProfile(e) {
    e.preventDefault();
    if (!user?.id || savingProfile) return;

    const cleanNickname = profileForm.nickname.trim();
    if (!cleanNickname) {
      setProfileError('Nickname é obrigatório.');
      setProfileStatus('');
      return;
    }

    setProfileError('');
    setProfileStatus('');
    setSavingProfile(true);

    try {
      const updated = await apiRequest(`/user/${user.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          nickname: cleanNickname,
          description: profileForm.description.trim(),
          gender: profileForm.gender || null,
          pronouns: profileForm.pronouns || null,
        }),
      });

      setProfileForm({
        nickname: updated.nickname || cleanNickname,
        description: updated.description || '',
        gender: updated.gender || '',
        pronouns: updated.pronouns || '',
      });
      setProfileStatus('Informações atualizadas com sucesso.');
      onUserUpdated?.(updated);
    } catch (err) {
      setProfileError(err.message || 'Não foi possível atualizar o perfil.');
    } finally {
      setSavingProfile(false);
    }
  }

  function handleToggleTopic(topicId) {
    setInterestsStatus('');
    setInterestsError('');
    setSelectedInterestIds((prev) =>
      prev.includes(topicId)
        ? prev.filter((id) => id !== topicId)
        : [...prev, topicId]
    );
  }

  async function handleSaveInterests() {
    if (savingInterests) return;
    setInterestsError('');
    setInterestsStatus('');
    setSavingInterests(true);

    const toAdd = selectedInterestIds.filter((id) => !savedInterestIds.includes(id));
    const toRemove = savedInterestIds.filter((id) => !selectedInterestIds.includes(id));

    try {
      const addResults = await Promise.allSettled(
        toAdd.map((topicId) =>
          apiRequest(`/topics/me/interests/${encodeURIComponent(topicId)}`, {
            method: 'POST',
          })
            .then(() => ({ topicId, ok: true }))
            .catch((err) => {
              if (err?.status === 409 || /já existe/i.test(err.message)) {
                return { topicId, ok: true };
              }
              return { topicId, ok: false, error: err };
            })
        )
      );

      const removeResults = await Promise.allSettled(
        toRemove.map((topicId) =>
          apiRequest(`/topics/me/interests/${encodeURIComponent(topicId)}`, {
            method: 'DELETE',
          })
            .then(() => ({ topicId, ok: true }))
            .catch((err) => {
              if (err?.status === 404 || /não encontrado/i.test(err.message)) {
                return { topicId, ok: true };
              }
              return { topicId, ok: false, error: err };
            })
        )
      );

      const succeededAdds = new Set(
        addResults
          .filter((r) => r.status === 'fulfilled' && r.value.ok)
          .map((r) => r.value.topicId)
      );
      const succeededRemoves = new Set(
        removeResults
          .filter((r) => r.status === 'fulfilled' && r.value.ok)
          .map((r) => r.value.topicId)
      );

      const nextSaved = [
        ...savedInterestIds.filter((id) => !succeededRemoves.has(id)),
        ...Array.from(succeededAdds).filter((id) => !savedInterestIds.includes(id)),
      ];
      setSavedInterestIds(nextSaved);

      const failedItem = [...addResults, ...removeResults].find(
        (r) => r.status === 'rejected' || !r.value.ok
      );
      if (failedItem) {
        const err =
          failedItem.status === 'rejected' ? failedItem.reason : failedItem.value.error;
        setInterestsError(err?.message || 'Alguns interesses não puderam ser salvos.');
      } else {
        setInterestsStatus('Interesses atualizados com sucesso.');
      }
    } finally {
      setSavingInterests(false);
    }
  }

  const hasUnsavedInterests =
    selectedInterestIds.length !== savedInterestIds.length ||
    selectedInterestIds.some((id) => !savedInterestIds.includes(id));

  return (
    <section className="wf-settings-wall" aria-label="Configurações do usuário">
      <div className="wf-settings-container">
        <header className="wf-settings-topbar">
          <h2>CONFIGURAÇÕES</h2>
          {onClose ? (
            <button type="button" className="wf-btn" onClick={onClose}>
              Voltar
            </button>
          ) : null}
        </header>

        {loading ? <p className="wf-status">Carregando configurações…</p> : null}
        {loadError ? (
          <p className="wf-error" role="alert">
            {loadError}
          </p>
        ) : null}

        {!loading && !loadError ? (
          <>
            <SettingsMediaSection
              nickname={profileForm.nickname || user?.nickname}
              handle={userMeta.handle || user?.handle}
              profileUrl={profilePreviewUrl}
              bannerUrl={bannerPreviewUrl}
              uploadingKind={uploadingKind}
              mediaStatus={mediaStatus}
              mediaError={mediaError}
              onUploadMedia={handleUploadMedia}
            />

            <SettingsProfileForm
              handle={userMeta.handle}
              email={userMeta.email}
              formState={profileForm}
              onChangeField={(field, value) => {
                setProfileStatus('');
                setProfileError('');
                setProfileForm((prev) => ({ ...prev, [field]: value }));
              }}
              onSubmit={handleSaveProfile}
              saving={savingProfile}
              statusMsg={profileStatus}
              errorMsg={profileError}
            />

            <SettingsInterestsSection
              topics={topics}
              selectedIds={selectedInterestIds}
              hasUnsavedChanges={hasUnsavedInterests}
              onToggleTopic={handleToggleTopic}
              onSaveInterests={handleSaveInterests}
              saving={savingInterests}
              statusMsg={interestsStatus}
              errorMsg={interestsError}
            />
          </>
        ) : null}
      </div>
    </section>
  );
}
