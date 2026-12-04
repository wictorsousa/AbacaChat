import React, { useState } from 'react';
import { base64ToImageSrc } from '../utils/media.js';
import { ProfileAvatar } from '../components/DefaultMedia.jsx';
import '../styles/WelcomeScreen.css';

// --- SUBCOMPONENTES MODULARES (Fáceis de extrair depois) ---

function SidebarItem({ label, handle = '', avatarSrc = '', onClick, isActive = false }) {
  return (
    <button
      type="button"
      className={`wf-sidebar-item ${isActive ? 'is-active' : ''}`}
      onClick={onClick}
    >
      <ProfileAvatar
        src={avatarSrc}
        nickname={label}
        handle={handle}
        className="wf-circle-thumb"
        imgClassName="wf-circle-thumb-img"
      />
      <span className="wf-item-label">{label}</span>
    </button>
  );
}

function SidebarSection({ title, items, activeId, onSelectItem, headerAction = null }) {
  const [isOpen, setIsOpen] = useState(true);

  return (
    <div className="wf-sidebar-section">
      <div className="wf-section-top-row">
        <button
          type="button"
          className="wf-section-header"
          onClick={() => setIsOpen((prev) => !prev)}
          aria-expanded={isOpen}
        >
          <span>{isOpen ? 'v' : '>'}</span>
          <span>{title}</span>
        </button>
        {headerAction}
      </div>

      {isOpen && (
        <div className="wf-section-list">
          {items.length === 0 ? (
            <p className="wf-sidebar-empty">Nenhum item.</p>
          ) : (
            items.map((item) => (
              <SidebarItem
                key={item.id}
                label={item.label}
                handle={item.handle || item.raw?.handle}
                avatarSrc={item.avatarSrc}
                isActive={activeId === item.id}
                onClick={() => onSelectItem(item)}
              />
            ))
          )}
        </div>
      )}
    </div>
  );
}

function SidebarSearchBox({ value, onChange, placeholder = 'Buscar...' }) {
  return (
    <div className="wf-sidebar-search">
      <span className="wf-search-icon" aria-hidden="true">
        🔍
      </span>
      <input
        type="text"
        className="wf-search-input"
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        aria-label="Pesquisar na barra lateral"
      />
    </div>
  );
}

function SidebarSettingsButton({ onClick, isActive = false }) {
  return (
    <button
      type="button"
      className={`wf-settings-btn ${isActive ? 'is-active' : ''}`}
      onClick={onClick}
      aria-label="Configurações"
      aria-pressed={isActive}
      title="Configurações"
    >
      ⚙
    </button>
  );
}

function SidebarUserFooter({
  user,
  userAvatarUrl = '',
  isProfileActive = false,
  isSettingsActive = false,
  searchQuery,
  onSearchChange,
  onOpenProfile,
  onOpenSettings,
  onLogout,
}) {
  return (
    <div className="wf-sidebar-footer">
      <div className="wf-user-row">
        <button
          type="button"
          className={`wf-user-profile-btn ${isProfileActive ? 'is-active' : ''}`}
          onClick={onOpenProfile}
          aria-pressed={isProfileActive}
          title="Abrir meu perfil"
        >
          <ProfileAvatar
            src={userAvatarUrl}
            nickname={user?.nickname}
            handle={user?.handle}
            className="wf-circle-thumb"
            imgClassName="wf-circle-thumb-img"
          />
          <span className="wf-item-label">
            {user?.nickname || 'Usuário'}
          </span>
        </button>
        {onLogout ? (
          <button
            type="button"
            className="wf-logout-btn"
            onClick={onLogout}
            aria-label="Sair"
          >
            Sair
          </button>
        ) : null}
      </div>

      <div className="wf-footer-actions">
        <SidebarSearchBox value={searchQuery} onChange={onSearchChange} />
        <SidebarSettingsButton onClick={onOpenSettings} isActive={isSettingsActive} />
      </div>
    </div>
  );
}

function WelcomeWall() {
  return (
    <div className="wf-welcome-wall">
      <h1>BEM VINDO!</h1>
    </div>
  );
}

// --- COMPONENTE PRINCIPAL (LAYOUT COM PAREDE TROCÁVEL) ---

const MOCK_FRIENDS = [
  { id: 'friend-1', label: 'NICK 1', type: 'friend' },
  { id: 'friend-2', label: 'NICK 2', type: 'friend' },
];

export default function WelcomeScreen({
  user,
  userAvatarUrl = '',
  friends = MOCK_FRIENDS,
  communities = [],
  activeCommunityId = null,
  activeFriendId = null,
  isCreatingCommunity = false,
  isProfileActive = false,
  isSettingsActive = false,
  onSelectCommunity,
  onSelectFriend,
  onSelectHome,
  onOpenCreateCommunity,
  onOpenProfile,
  onOpenSettings,
  onLogout,
  children,
}) {
  const [internalFriendId, setInternalFriendId] = useState(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredFriends = normalizedQuery
    ? friends.filter((f) => f.label.toLowerCase().includes(normalizedQuery))
    : friends;

  const communityItems = communities.map((c) => ({
    id: c.id,
    label: c.nickname || c.label,
    handle: c.handle || '',
    avatarSrc: base64ToImageSrc(c.profile),
    raw: c,
  }));

  const filteredCommunities = normalizedQuery
    ? communityItems.filter((c) => c.label.toLowerCase().includes(normalizedQuery))
    : communityItems;

  const isHomeMode =
    !activeCommunityId && !isCreatingCommunity && !isProfileActive && !isSettingsActive;

  const resolvedActiveFriendId = activeFriendId || (isHomeMode ? internalFriendId : null);

  const handleSelectFriend = (item) => {
    setInternalFriendId(item.id);
    setMobileMenuOpen(false);
    if (onSelectFriend) {
      onSelectFriend(item);
      return;
    }
    onSelectHome?.();
  };

  const handleSelectCommunity = (item) => {
    setInternalFriendId(null);
    setMobileMenuOpen(false);
    onSelectCommunity?.(item.raw);
  };

  const handleOpenProfile = () => {
    setInternalFriendId(null);
    setMobileMenuOpen(false);
    onOpenProfile?.();
  };

  const handleOpenSettings = () => {
    setInternalFriendId(null);
    setMobileMenuOpen(false);
    if (onOpenSettings) {
      onOpenSettings();
      return;
    }
    console.log('Abrir tela de configuração (wireframe)');
  };

  return (
    <div className="wf-layout">
      <div className="wf-mobile-bar">
        <button
          type="button"
          className="wf-mobile-toggle"
          onClick={() => setMobileMenuOpen((prev) => !prev)}
        >
          {mobileMenuOpen ? 'Fechar menu' : 'Menu'}
        </button>
      </div>

      <aside className={`wf-sidebar ${mobileMenuOpen ? 'is-open' : ''}`}>
        <div className="wf-sidebar-scroll">
          <SidebarSection
            title="AMIGOS"
            items={filteredFriends}
            activeId={resolvedActiveFriendId}
            onSelectItem={handleSelectFriend}
          />

          <SidebarSection
            title="COMUNIDADES"
            items={filteredCommunities}
            activeId={activeCommunityId}
            onSelectItem={handleSelectCommunity}
            headerAction={
              onOpenCreateCommunity ? (
                <button
                  type="button"
                  className="wf-mini-btn"
                  onClick={() => {
                    setInternalFriendId(null);
                    setMobileMenuOpen(false);
                    onOpenCreateCommunity();
                  }}
                  title="Nova comunidade"
                >
                  {isCreatingCommunity ? '×' : '+'}
                </button>
              ) : null
            }
          />
        </div>

        <SidebarUserFooter
          user={user}
          userAvatarUrl={userAvatarUrl}
          isProfileActive={isProfileActive}
          isSettingsActive={isSettingsActive}
          searchQuery={searchQuery}
          onSearchChange={(e) => setSearchQuery(e.target.value)}
          onOpenProfile={handleOpenProfile}
          onOpenSettings={handleOpenSettings}
          onLogout={onLogout}
        />
      </aside>

      <main className={`wf-main-wall ${children ? 'has-content' : ''}`}>
        {children || <WelcomeWall />}
      </main>
    </div>
  );
}
