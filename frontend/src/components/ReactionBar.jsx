import React, { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../api/client.js';
import { useRealtimeSubscription } from '../hooks/useRealtimeSubscription.js';

const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '😢'];

export default function ReactionBar({ targetType, targetId, initialSummary = null }) {
  const [summary, setSummary] = useState(
    initialSummary || { total: 0, counts: {}, user_reaction: null }
  );
  const [busy, setBusy] = useState(false);

  const refreshSummary = useCallback(async () => {
    try {
      const data = await apiRequest(`/reactions/${targetType}/${targetId}/summary`);
      if (data) setSummary(data);
    } catch {
      // Silencia falha pontual para não travar o fluxo de leitura
    }
  }, [targetType, targetId]);

  useEffect(() => {
    if (initialSummary) {
      setSummary(initialSummary);
      return;
    }
    let cancelled = false;
    apiRequest(`/reactions/${targetType}/${targetId}/summary`)
      .then((data) => {
        if (!cancelled && data) setSummary(data);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [targetType, targetId, initialSummary]);

  useRealtimeSubscription((event) => {
    if (
      event?.type === 'REACTION_CHANGED' &&
      event.targetType === targetType &&
      event.targetId === targetId
    ) {
      void refreshSummary();
    }
  });

  async function handleToggle(emoji) {
    if (busy) return;
    setBusy(true);
    try {
      if (summary.user_reaction === emoji) {
        await apiRequest(`/reactions/${targetType}/${targetId}`, {
          method: 'DELETE',
        });
      } else {
        await apiRequest(`/reactions/${targetType}/${targetId}`, {
          method: 'POST',
          body: JSON.stringify({ reaction: emoji }),
        });
      }
      const updated = await apiRequest(`/reactions/${targetType}/${targetId}/summary`);
      if (updated) setSummary(updated);
    } catch {
      // Silencia falha pontual para não travar o fluxo de leitura
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="wf-reactions-bar" aria-label="Reações">
      {QUICK_REACTIONS.map((emoji) => {
        const count = summary.counts?.[emoji] || 0;
        const isSelected = summary.user_reaction === emoji;
        return (
          <button
            key={emoji}
            type="button"
            disabled={busy}
            onClick={() => handleToggle(emoji)}
            className={`wf-reaction-btn ${isSelected ? 'is-selected' : ''}`}
            aria-pressed={isSelected}
          >
            <span>{emoji}</span>
            {count > 0 ? <span className="wf-reaction-count">{count}</span> : null}
          </button>
        );
      })}
    </div>
  );
}
