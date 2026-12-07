import React, { useState } from 'react';
import { apiRequest } from '../api/client.js';

export default function PollBlock({ postId, poll, isMember, onPollUpdated }) {
  const [voting, setVoting] = useState(false);
  const [error, setError] = useState('');

  if (!poll) return null;

  const isExpired =
    poll.expires_at ? new Date(poll.expires_at).getTime() < Date.now() : false;
  const hasVoted = Boolean(poll.user_vote);
  const canVoteBase = isMember && !isExpired && !voting;

  async function handleVote(optionId) {
    if (!canVoteBase || poll.user_vote === optionId) return;
    setError('');
    setVoting(true);
    try {
      const updated = await apiRequest(`/kernel/posts/${postId}/poll/vote`, {
        method: 'POST',
        body: JSON.stringify({ option_id: optionId }),
      });
      onPollUpdated?.(updated);
    } catch (err) {
      setError(err.message || 'Não foi possível registrar seu voto.');
    } finally {
      setVoting(false);
    }
  }

  return (
    <div className="wf-poll-box">
      <div className="wf-poll-header">
        <strong>ENQUETE: {poll.question}</strong>
        <span className="wf-meta">
          {poll.total_votes} {poll.total_votes === 1 ? 'voto' : 'votos'}
          {poll.expires_at
            ? ` · ${isExpired ? 'Encerrada em' : 'Encerra em'} ${new Date(poll.expires_at).toLocaleString('pt-BR')}`
            : ''}
        </span>
      </div>

      <div className="wf-poll-options">
        {poll.options.map((opt) => {
          const pct =
            poll.total_votes > 0
              ? Math.round((opt.votes / poll.total_votes) * 100)
              : 0;
          const isMyChoice = poll.user_vote === opt.id;

          return (
            <button
              key={opt.id}
              type="button"
              disabled={!canVoteBase || isMyChoice}
              onClick={() => handleVote(opt.id)}
              className={`wf-poll-option ${isMyChoice ? 'is-selected' : ''}`}
            >
              <span className="wf-poll-option-row">
                <span>
                  {isMyChoice ? '● ' : '○ '}
                  {opt.text}
                </span>
                <span>
                  {opt.votes} ({pct}%)
                </span>
              </span>
              <span className="wf-poll-bar-track" aria-hidden="true">
                <span className="wf-poll-bar-fill" style={{ width: `${pct}%` }} />
              </span>
            </button>
          );
        })}
      </div>

      {!isMember ? (
        <p className="wf-meta">Entre na comunidade para votar nesta enquete.</p>
      ) : null}
      {hasVoted ? (
        <p className="wf-meta">
          {isMember && !isExpired
            ? 'Seu voto foi registrado. Clique em outra opção para trocar de voto.'
            : 'Seu voto foi registrado (1 voto por usuário).'}
        </p>
      ) : null}
      {error ? <p className="wf-error">{error}</p> : null}
    </div>
  );
}
