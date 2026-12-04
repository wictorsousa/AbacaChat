import React, { useEffect, useState } from 'react';
import { apiRequest } from '../api/client.js';
import '../styles/InterestsSelection.css';

// --- SUBCOMPONENTES MODULARES ---

function InterestItemCard({ interest, isSelected, onToggle }) {
  return (
    <button
      type="button"
      className={`wf-interest-item ${isSelected ? 'is-selected' : ''}`}
      onClick={() => onToggle(interest.id)}
      aria-pressed={isSelected}
    >
      <span className="wf-interest-icon" aria-hidden="true">
        {interest.icon}
      </span>
      <span className="wf-interest-title">{interest.title}</span>
    </button>
  );
}

function InterestsGrid({ interests, selectedIds, onToggle }) {
  if (interests.length === 0) {
    return (
      <p className="wf-status">
        Nenhum tópico disponível no momento. Você pode continuar mesmo assim.
      </p>
    );
  }

  return (
    <div className="wf-interests-grid" role="group" aria-label="Interesses">
      {interests.map((interest) => (
        <InterestItemCard
          key={interest.id}
          interest={interest}
          isSelected={selectedIds.includes(interest.id)}
          onToggle={onToggle}
        />
      ))}
    </div>
  );
}

function ContinueCircleButton({ onClick, disabled }) {
  return (
    <button
      type="button"
      className="wf-submit-btn"
      onClick={onClick}
      aria-label="Continuar"
      disabled={disabled}
    >
      {disabled ? '…' : '→'}
    </button>
  );
}

// --- COMPONENTE PRINCIPAL ---

export default function InterestsSelection({
  interests: initialInterests,
  initialSelectedIds = [],
  onComplete,
  onSkipAvatar,
  token,
  error = '',
  isLoading = false,
}) {
  const [interests, setInterests] = useState(initialInterests || []);
  const [selectedIds, setSelectedIds] = useState(initialSelectedIds);
  const [loadError, setLoadError] = useState('');
  const [isFetching, setIsFetching] = useState(!initialInterests);

  useEffect(() => {
    if (initialInterests) return;
    let cancelled = false;
    apiRequest('/topics/?take=100', { token })
      .then((data) => {
        if (cancelled) return;
        const items = Array.isArray(data) ? data : [];
        setInterests(items.map((t) => ({ id: t.id, title: t.name, icon: '○' })));
      })
      .catch((err) => {
        if (!cancelled) setLoadError(err.message || 'Não foi possível carregar interesses.');
      })
      .finally(() => {
        if (!cancelled) setIsFetching(false);
      });
    return () => {
      cancelled = true;
    };
  }, [initialInterests, token]);

  const handleToggleInterest = (interestId) => {
    setSelectedIds((prev) =>
      prev.includes(interestId)
        ? prev.filter((id) => id !== interestId)
        : [...prev, interestId]
    );
  };

  const handleContinue = () => {
    const selectedInterests = interests.filter((item) => selectedIds.includes(item.id));
    onComplete?.(selectedIds, selectedInterests);
  };

  return (
    <main className="wf-screen">
      <section className="wf-interests-content">
        {isFetching ? <p className="wf-status">Carregando interesses…</p> : null}
        {!isFetching ? (
          <InterestsGrid
            interests={interests}
            selectedIds={selectedIds}
            onToggle={handleToggleInterest}
          />
        ) : null}

        {loadError || error ? <p className="wf-error" role="alert">{loadError || error}</p> : null}

        <ContinueCircleButton onClick={handleContinue} disabled={isLoading || isFetching} />

        {onSkipAvatar ? (
          <button
            type="button"
            className="wf-link-btn"
            onClick={() => onSkipAvatar(selectedIds)}
            disabled={isLoading}
          >
            Entrar sem foto de perfil
          </button>
        ) : null}
      </section>
    </main>
  );
}
