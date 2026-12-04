import React, { useState } from 'react';
import { ProfileAvatar } from './DefaultMedia.jsx';

export default function CommunityMembersSidebar({
  members = [],
  ownerId,
  resolveUserLabel,
  resolveUserProfile,
  onSelectUser,
  isOpenMobile = false,
  onCloseMobile,
}) {
  const [filter, setFilter] = useState('');
  const normalized = filter.trim().toLowerCase();

  const visibleMembers = normalized
    ? members.filter((m) =>
        resolveUserLabel(m.user_id).toLowerCase().includes(normalized)
      )
    : members;

  return (
    <aside className={`wf-members-sidebar ${isOpenMobile ? 'is-open' : ''}`}>
      <div className="wf-members-header">
        <strong>MEMBROS ({members.length})</strong>
        {onCloseMobile ? (
          <button
            type="button"
            className="wf-mini-btn wf-members-close"
            onClick={onCloseMobile}
          >
            ×
          </button>
        ) : null}
      </div>

      <div className="wf-members-search">
        <input
          type="text"
          className="wf-input"
          placeholder="Filtrar membros..."
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
      </div>

      <div className="wf-members-list">
        {visibleMembers.length === 0 ? (
          <p className="wf-meta">Nenhum membro encontrado.</p>
        ) : (
          visibleMembers.map((member) => {
            const isOwner = member.user_id === ownerId;
            const label = resolveUserLabel(member.user_id);
            const profile = resolveUserProfile?.(member.user_id) || {};
            return (
              <button
                key={member.id || member.user_id}
                type="button"
                className="wf-member-row-btn"
                onClick={() => {
                  onCloseMobile?.();
                  onSelectUser?.({
                    id: member.user_id,
                    nickname: profile.nickname || label,
                    handle: profile.handle || '',
                  });
                }}
                title={`Abrir perfil de ${label}`}
              >
                <ProfileAvatar
                  src={profile.avatarUrl || ''}
                  nickname={profile.nickname || label}
                  handle={profile.handle || ''}
                  className="wf-circle-thumb"
                  imgClassName="wf-circle-thumb-img"
                />
                <div className="wf-member-info">
                  <span className="wf-member-name">
                    {label}
                  </span>
                  {isOwner ? <span className="wf-badge">DONO</span> : null}
                </div>
              </button>
            );
          })
        )}
      </div>
    </aside>
  );
}
