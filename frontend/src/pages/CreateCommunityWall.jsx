import React, { useEffect, useRef, useState } from 'react';
import { apiRequest } from '../api/client.js';
import { formatHandleLabel, getInitialLetter } from '../components/DefaultMedia.jsx';
import { MAX_COMMUNITY_MEDIA_RAW_BYTES, fileToBase64 } from '../utils/media.js';
import '../styles/CommunityWall.css';

function MediaFilePicker({
  label,
  file,
  fallbackPreview = null,
  onSelect,
  onClear,
  variant = 'profile',
}) {
  const inputRef = useRef(null);
  const [previewUrl, setPreviewUrl] = useState('');

  useEffect(() => {
    if (!file) {
      setPreviewUrl('');
      return undefined;
    }
    const objectUrl = URL.createObjectURL(file);
    setPreviewUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);

  return (
    <div className={`wf-media-picker wf-media-${variant}`}>
      <button
        type="button"
        className="wf-media-dropzone"
        onClick={() => inputRef.current?.click()}
      >
        {previewUrl ? (
          <img src={previewUrl} alt={label} className="wf-media-preview" />
        ) : (
          fallbackPreview || <span>{label}</span>
        )}
      </button>

      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="wf-hidden-input"
        onChange={(e) => {
          const picked = e.target.files?.[0] || null;
          if (picked) onSelect(picked);
          e.target.value = '';
        }}
      />

      <div className="wf-media-footer">
        <span className="wf-meta">
          {file ? file.name : `${label} (opcional)`}
        </span>
        {file ? (
          <button type="button" className="wf-mini-btn" onClick={onClear}>
            Remover
          </button>
        ) : null}
      </div>
    </div>
  );
}

export default function CreateCommunityWall({ onCreate, onCancel }) {
  const [nickname, setNickname] = useState('');
  const [handle, setHandle] = useState('');
  const [description, setDescription] = useState('');
  const [profileFile, setProfileFile] = useState(null);
  const [bannerFile, setBannerFile] = useState(null);

  const [topics, setTopics] = useState([]);
  const [selectedTopicIds, setSelectedTopicIds] = useState([]);
  const [loadingTopics, setLoadingTopics] = useState(true);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    apiRequest('/topics/?take=100')
      .then((list) => {
        if (!cancelled && Array.isArray(list)) {
          setTopics(list);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingTopics(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  function validateCombinedSize(nextProfile, nextBanner) {
    const total = (nextProfile?.size || 0) + (nextBanner?.size || 0);
    if (total > MAX_COMMUNITY_MEDIA_RAW_BYTES) {
      setError('Profile + Banner juntos devem ter no máximo ~1,4 MB (limite de 2 MB no Gateway).');
      return false;
    }
    setError('');
    return true;
  }

  function toggleTopic(topicId) {
    setSelectedTopicIds((prev) =>
      prev.includes(topicId)
        ? prev.filter((id) => id !== topicId)
        : [...prev, topicId]
    );
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (submitting) return;

    const cleanNickname = nickname.trim();
    const cleanHandle = handle.trim();
    const cleanDescription = description.trim();

    if (!cleanNickname || !cleanHandle || !cleanDescription) {
      setError('Nome, handle e descrição são obrigatórios.');
      return;
    }

    if (!validateCombinedSize(profileFile, bannerFile)) return;

    setError('');
    setSubmitting(true);
    try {
      const [profile, banner] = await Promise.all([
        profileFile ? fileToBase64(profileFile) : Promise.resolve(null),
        bannerFile ? fileToBase64(bannerFile) : Promise.resolve(null),
      ]);

      await onCreate(
        {
          nickname: cleanNickname,
          handle: cleanHandle,
          description: cleanDescription,
          profile,
          banner,
        },
        selectedTopicIds
      );
    } catch (err) {
      setError(err.message || 'Não foi possível criar a comunidade.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="wf-create-community-wall">
      <form className="wf-create-community-form" onSubmit={handleSubmit}>
        <div className="wf-form-header">
          <h2>CRIAR COMUNIDADE</h2>
          <button type="button" className="wf-btn" onClick={onCancel} disabled={submitting}>
            Cancelar
          </button>
        </div>

        <MediaFilePicker
          label="Banner da comunidade"
          variant="banner"
          file={bannerFile}
          fallbackPreview={
            handle.trim() ? (
              <div className="wf-banner-handle-fallback">
                <span className="wf-banner-handle-pill">{formatHandleLabel(handle)}</span>
              </div>
            ) : null
          }
          onSelect={(file) => {
            if (validateCombinedSize(profileFile, file)) setBannerFile(file);
          }}
          onClear={() => {
            setBannerFile(null);
            setError('');
          }}
        />

        <div className="wf-create-community-identity">
          <MediaFilePicker
            label="Profile"
            variant="profile"
            file={profileFile}
            fallbackPreview={
              nickname.trim() || handle.trim() ? (
                <span className="wf-avatar-initial wf-avatar-initial-lg">
                  {getInitialLetter(nickname, handle)}
                </span>
              ) : null
            }
            onSelect={(file) => {
              if (validateCombinedSize(file, bannerFile)) setProfileFile(file);
            }}
            onClear={() => {
              setProfileFile(null);
              setError('');
            }}
          />

          <div className="wf-inputs-group">
            <input
              type="text"
              className="wf-input"
              placeholder="NOME DA COMUNIDADE"
              maxLength={100}
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              required
            />
            <input
              type="text"
              className="wf-input"
              placeholder="HANDLE (ex: sistemas-distribuidos)"
              maxLength={50}
              value={handle}
              onChange={(e) => setHandle(e.target.value)}
              required
            />
          </div>
        </div>

        <div>
          <label className="wf-field-label" htmlFor="community-description">
            DESCRIÇÃO
          </label>
          <textarea
            id="community-description"
            className="wf-textarea"
            placeholder="Sobre o que é esta comunidade?"
            maxLength={5000}
            rows={4}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            required
          />
        </div>

        <div className="wf-topics-picker">
          <span className="wf-field-label">TÓPICOS (OPCIONAL)</span>
          {loadingTopics ? (
            <p className="wf-meta">Carregando tópicos…</p>
          ) : topics.length === 0 ? (
            <p className="wf-meta">Nenhum tópico cadastrado ainda.</p>
          ) : (
            <div className="wf-topics-chips">
              {topics.map((topic) => {
                const selected = selectedTopicIds.includes(topic.id);
                return (
                  <button
                    key={topic.id}
                    type="button"
                    onClick={() => toggleTopic(topic.id)}
                    className={`wf-topic-chip ${selected ? 'is-selected' : ''}`}
                    aria-pressed={selected}
                  >
                    #{topic.handle} · {topic.name}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {error ? <p className="wf-error" role="alert">{error}</p> : null}

        <div className="wf-form-actions">
          <button
            type="submit"
            className="wf-btn wf-btn-primary"
            disabled={submitting}
          >
            {submitting ? 'Criando…' : 'Criar comunidade'}
          </button>
        </div>
      </form>
    </section>
  );
}
