import React, { useEffect, useMemo, useState } from 'react';
import { Bell } from 'lucide-react';
import { apiRequest } from '../api/client.js';
import { base64ToImageSrc } from '../utils/media.js';
import { ProfileAvatar } from '../components/DefaultMedia.jsx';
import '../styles/WelcomeScreen.css';

function normalizeSearchText(value = '') {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function parseSearchQuery(rawQuery = '') {
  const trimmed = String(rawQuery || '').trim();
  const userMatch = trimmed.match(/^(?:user|usuario|usuário|u)\s*:\s*(.*)$/i);
  if (userMatch) {
    const rawTerm = userMatch[1].trim();
    return {
      mode: 'user',
      rawTerm,
      cleanTerm: normalizeSearchText(rawTerm).replace(/^@+/, ''),
      startsWithAt: rawTerm.startsWith('@'),
    };
  }

  const communityMatch = trimmed.match(
    /^(?:community|comunidade|comm|c)\s*:\s*(.*)$/i
  );
  if (communityMatch) {
    const rawTerm = communityMatch[1].trim();
    return {
      mode: 'community',
      rawTerm,
      cleanTerm: normalizeSearchText(rawTerm).replace(/^@+/, ''),
      startsWithAt: rawTerm.startsWith('@'),
    };
  }

  return {
    mode: 'all',
    rawTerm: trimmed,
    cleanTerm: normalizeSearchText(trimmed).replace(/^@+/, ''),
    startsWithAt: trimmed.startsWith('@'),
  };
}

function matchesSearchItem(item, parsedQuery) {
  const { cleanTerm, startsWithAt } = parsedQuery;
  if (!cleanTerm) return true;

  const normalizedName = normalizeSearchText(item.label || item.nickname || '');
  const normalizedHandle = normalizeSearchText(
    item.handle || item.raw?.handle || ''
  ).replace(/^@+/, '');

  if (startsWithAt) {
    return (
      normalizedHandle.includes(cleanTerm) ||
      normalizedName.includes(cleanTerm)
    );
  }

  return (
    normalizedName.includes(cleanTerm) ||
    normalizedHandle.includes(cleanTerm)
  );
}

function mergeUniqueById(primary = [], secondary = []) {
  const map = new Map();
  primary.forEach((item) => {
    if (item?.id) map.set(item.id, item);
  });
  secondary.forEach((item) => {
    if (item?.id && !map.has(item.id)) map.set(item.id, item);
  });
  return Array.from(map.values());
}

// --- SUBCOMPONENTES MODULARES (Fáceis de extrair depois) ---

function SidebarItem({ label, handle = '', avatarSrc = '', onClick, isActive = false }) {
  const cleanHandle = String(handle || '').replace(/^@+/, '');
  const tooltip = cleanHandle ? `${label} (@${cleanHandle})` : label;

  return (
    <button
      type="button"
      className={`wf-sidebar-item ${isActive ? 'is-active' : ''}`}
      onClick={onClick}
      title={tooltip}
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
        title="Buscar por nome ou @handle. Use user: ou comunidade: para busca específica."
      />
    </div>
  );
}

function SidebarNotificationsButton({
  onClick,
  isActive = false,
  hasUnread = false,
  unreadCount = 0,
}) {
  const label = hasUnread
    ? `Notificações (${unreadCount} nova${unreadCount > 1 ? 's' : ''})`
    : 'Notificações';

  return (
    <button
      type="button"
      className={`wf-settings-btn wf-notifications-btn ${isActive ? 'is-active' : ''}`}
      onClick={onClick}
      aria-label={label}
      aria-pressed={isActive}
      aria-expanded={isActive}
      title={label}
    >
      <Bell size={15} strokeWidth={2} aria-hidden="true" />
      {hasUnread ? <span className="wf-notification-dot" aria-hidden="true" /> : null}
    </button>
  );
}

function SidebarNotificationsPanel({
  notifications = [],
  totalCount = 0,
  loading = false,
  unreadCount = 0,
  onMarkAsRead,
  onMarkAllAsRead,
}) {
  return (
    <section className="wf-notifications-panel" aria-label="Notificações do sistema">
      <div className="wf-section-top-row">
        <span className="wf-notifications-title">
          NOTIFICAÇÕES{unreadCount > 0 ? ` (${unreadCount})` : ''}
        </span>
        {unreadCount > 0 && onMarkAllAsRead ? (
          <button
            type="button"
            className="wf-mini-btn"
            onClick={onMarkAllAsRead}
            title="Marcar todas as notificações como lidas"
          >
            Marcar lidas
          </button>
        ) : null}
      </div>

      <div className="wf-notifications-list">
        {loading && totalCount === 0 ? (
          <p className="wf-sidebar-empty">Carregando notificações...</p>
        ) : totalCount === 0 ? (
          <p className="wf-sidebar-empty">Nenhuma notificação disponível.</p>
        ) : notifications.length === 0 ? (
          <p className="wf-sidebar-empty">Nenhuma notificação encontrada.</p>
        ) : (
          notifications.map((notif) => {
            const isUnread = !notif.is_read;
            const formattedDate = notif.created_at
              ? new Date(notif.created_at).toLocaleString('pt-BR', {
                  day: '2-digit',
                  month: '2-digit',
                  hour: '2-digit',
                  minute: '2-digit',
                })
              : '';

            return (
              <button
                key={notif.id}
                type="button"
                className={`wf-notification-item ${isUnread ? 'is-unread' : ''}`}
                onClick={() => {
                  if (isUnread) onMarkAsRead?.(notif.id);
                }}
                title={isUnread ? 'Clique para marcar como lida' : 'Notificação lida'}
              >
                <div className="wf-notification-item-head">
                  {isUnread ? <span className="wf-notification-inline-dot" aria-hidden="true" /> : null}
                  <span className="wf-notification-message">{notif.message}</span>
                </div>
                {formattedDate ? (
                  <span className="wf-notification-time">{formattedDate}</span>
                ) : null}
              </button>
            );
          })
        )}
      </div>
    </section>
  );
}

function SidebarSearchResultsPanel({
  mode = 'all',
  results = [],
  onSelectResult,
  onClear,
}) {
  const title =
    mode === 'user'
      ? `BUSCA: USUÁRIOS (${results.length})`
      : mode === 'community'
        ? `BUSCA: COMUNIDADES (${results.length})`
        : `BUSCA (${results.length})`;

  const emptyMessage =
    mode === 'user'
      ? 'Nenhum usuário encontrado.'
      : mode === 'community'
        ? 'Nenhuma comunidade encontrada.'
        : 'Nenhum resultado encontrado.';

  return (
    <section className="wf-notifications-panel" aria-label="Resultados da busca">
      <div className="wf-section-top-row">
        <span className="wf-notifications-title">{title}</span>
        {onClear ? (
          <button
            type="button"
            className="wf-mini-btn"
            onClick={onClear}
            aria-label="Limpar busca"
            title="Limpar busca"
          >
            ×
          </button>
        ) : null}
      </div>

      <div className="wf-notifications-list">
        {results.length === 0 ? (
          <p className="wf-sidebar-empty">{emptyMessage}</p>
        ) : (
          results.map((item) => {
            const cleanHandle = String(item.handle || item.raw?.handle || '').replace(
              /^@+/,
              ''
            );
            const subtitle = [
              cleanHandle ? `@${cleanHandle}` : '',
              item.resultKind === 'community' ? 'Comunidade' : 'Usuário',
            ]
              .filter(Boolean)
              .join(' · ');

            return (
              <button
                key={`${item.resultKind}-${item.id}`}
                type="button"
                className="wf-sidebar-item"
                onClick={() => onSelectResult?.(item)}
                title={cleanHandle ? `${item.label} (@${cleanHandle})` : item.label}
              >
                <ProfileAvatar
                  src={item.avatarSrc || ''}
                  nickname={item.label}
                  handle={cleanHandle}
                  className="wf-circle-thumb"
                  imgClassName="wf-circle-thumb-img"
                />
                <span className="wf-item-label">
                  {item.label}
                  {subtitle ? <span className="wf-search-result-meta"> ({subtitle})</span> : null}
                </span>
              </button>
            );
          })
        )}
      </div>
    </section>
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
  isNotificationsOpen = false,
  hasUnreadNotifications = false,
  unreadNotificationsCount = 0,
  searchQuery,
  onSearchChange,
  onOpenProfile,
  onToggleNotifications,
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
        <SidebarNotificationsButton
          onClick={onToggleNotifications}
          isActive={isNotificationsOpen}
          hasUnread={hasUnreadNotifications}
          unreadCount={unreadNotificationsCount}
        />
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
  searchableUsers = [],
  communities = [],
  activeCommunityId = null,
  activeFriendId = null,
  isCreatingCommunity = false,
  isProfileActive = false,
  isSettingsActive = false,
  notifications = [],
  notificationsLoading = false,
  isNotificationsOpen: controlledNotificationsOpen,
  onToggleNotifications,
  onCloseNotifications,
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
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
  const [internalNotificationsOpen, setInternalNotificationsOpen] = useState(false);
  const [remoteCommunities, setRemoteCommunities] = useState([]);

  const isNotificationsOpen =
    controlledNotificationsOpen !== undefined
      ? controlledNotificationsOpen
      : internalNotificationsOpen;

  const unreadNotificationsCount = notifications.filter((n) => !n.is_read).length;
  const hasSearchQuery = searchQuery.trim().length > 0;
  const parsedSearch = useMemo(() => parseSearchQuery(searchQuery), [searchQuery]);

  // Busca de comunidades em tempo real no backend (/kernel/communities?q=...).
  // Para usuários, como o serviço user não possui endpoint de busca fora de frontend/,
  // utilizamos os usuários carregados via endpoints existentes em searchableUsers + friends.
  useEffect(() => {
    const { mode, cleanTerm } = parsedSearch;
    if (!cleanTerm || !user?.id || mode === 'user') {
      return;
    }

    let cancelled = false;
    const timerId = setTimeout(() => {
      apiRequest(`/kernel/communities?q=${encodeURIComponent(cleanTerm)}&take=50`)
        .then((communitiesList) => {
          if (cancelled) return;
          setRemoteCommunities(Array.isArray(communitiesList) ? communitiesList : []);
        })
        .catch(() => {});
    }, 150);

    return () => {
      cancelled = true;
      clearTimeout(timerId);
    };
  }, [parsedSearch, user?.id]);

  const friendItems = useMemo(
    () =>
      friends.map((f) => ({
        ...f,
        label: f.label || f.nickname || f.handle || 'Usuário',
        handle: f.handle || f.raw?.handle || '',
      })),
    [friends]
  );

  const communityItems = useMemo(
    () =>
      communities.map((c) => ({
        id: c.id,
        label: c.nickname || c.label,
        handle: c.handle || '',
        avatarSrc: base64ToImageSrc(c.profile),
        raw: c,
      })),
    [communities]
  );

  const searchResults = useMemo(() => {
    if (!hasSearchQuery) return [];

    const normalizedSearchUsers = searchableUsers.map((u) => ({
      ...u,
      label: u.label || u.nickname || u.handle || 'Usuário',
      handle: u.handle || u.raw?.handle || '',
    }));

    const userPool = mergeUniqueById(friendItems, normalizedSearchUsers).map((u) => ({
      ...u,
      resultKind: 'user',
    }));

    const combinedCommunities = parsedSearch.cleanTerm
      ? mergeUniqueById(communities, remoteCommunities)
      : communities;

    const communityPool = combinedCommunities.map((c) => ({
      id: c.id,
      label: c.nickname || c.label,
      handle: c.handle || '',
      avatarSrc: base64ToImageSrc(c.profile),
      raw: c,
      resultKind: 'community',
    }));

    const matchingUsers =
      parsedSearch.mode === 'community'
        ? []
        : userPool.filter((item) => matchesSearchItem(item, parsedSearch));

    const matchingCommunities =
      parsedSearch.mode === 'user'
        ? []
        : communityPool.filter((item) => matchesSearchItem(item, parsedSearch));

    if (parsedSearch.mode === 'user') return matchingUsers;
    if (parsedSearch.mode === 'community') return matchingCommunities;
    return [...matchingUsers, ...matchingCommunities];
  }, [
    communities,
    friendItems,
    hasSearchQuery,
    parsedSearch,
    remoteCommunities,
    searchableUsers,
  ]);

  const closeNotificationsPanel = () => {
    if (onCloseNotifications) {
      onCloseNotifications();
      return;
    }
    setInternalNotificationsOpen(false);
  };

  const handleSearchChange = (e) => {
    const nextValue = e.target.value;
    setSearchQuery(nextValue);
    if (nextValue.trim() && isNotificationsOpen) {
      closeNotificationsPanel();
    }
  };

  const handleToggleNotifications = () => {
    if (!isNotificationsOpen && hasSearchQuery) {
      setSearchQuery('');
    }
    if (onToggleNotifications) {
      onToggleNotifications();
      return;
    }
    setInternalNotificationsOpen((prev) => !prev);
  };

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
            items={friendItems}
            activeId={resolvedActiveFriendId}
            onSelectItem={handleSelectFriend}
          />

          <SidebarSection
            title="COMUNIDADES"
            items={communityItems}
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

        {hasSearchQuery ? (
          <SidebarSearchResultsPanel
            mode={parsedSearch.mode}
            results={searchResults}
            onSelectResult={(item) => {
              if (item.resultKind === 'community') {
                handleSelectCommunity(item);
              } else {
                handleSelectFriend(item);
              }
            }}
            onClear={() => setSearchQuery('')}
          />
        ) : isNotificationsOpen ? (
          <SidebarNotificationsPanel
            notifications={notifications}
            totalCount={notifications.length}
            loading={notificationsLoading}
            unreadCount={unreadNotificationsCount}
            onMarkAsRead={onMarkNotificationRead}
            onMarkAllAsRead={onMarkAllNotificationsRead}
          />
        ) : null}

        <SidebarUserFooter
          user={user}
          userAvatarUrl={userAvatarUrl}
          isProfileActive={isProfileActive}
          isSettingsActive={isSettingsActive}
          isNotificationsOpen={isNotificationsOpen}
          hasUnreadNotifications={unreadNotificationsCount > 0}
          unreadNotificationsCount={unreadNotificationsCount}
          searchQuery={searchQuery}
          onSearchChange={handleSearchChange}
          onOpenProfile={handleOpenProfile}
          onToggleNotifications={handleToggleNotifications}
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
