import React from 'react';

export function getInitialLetter(nickname = '', handle = '') {
  const raw = String(nickname || handle || '').trim().replace(/^@+/, '');
  if (!raw) return '?';
  return Array.from(raw)[0].toUpperCase();
}

export function formatHandleLabel(handle = '', fallback = 'abacachat') {
  const clean = String(handle || '').trim().replace(/^@+/, '');
  return `@${clean || fallback}`;
}

export function ProfileAvatar({
  src = '',
  nickname = '',
  handle = '',
  alt = '',
  className = 'wf-circle-thumb',
  imgClassName = 'wf-circle-thumb-img',
  initialClassName = 'wf-avatar-initial',
}) {
  return (
    <span className={className} aria-hidden={!alt || undefined}>
      {src ? (
        <img src={src} alt={alt} className={imgClassName} />
      ) : (
        <span className={initialClassName}>{getInitialLetter(nickname, handle)}</span>
      )}
    </span>
  );
}

export function HandleBanner({
  src = '',
  handle = '',
  fallbackLabel = '',
  alt = '',
  className = 'wf-community-banner-box',
  imgClassName = 'wf-community-banner-img',
  fallbackClassName = 'wf-banner-handle-fallback',
}) {
  const label = fallbackLabel || formatHandleLabel(handle);

  return (
    <div className={className}>
      {src ? (
        <img src={src} alt={alt} className={imgClassName} />
      ) : (
        <div className={fallbackClassName}>
          <span className="wf-banner-handle-pill">{label}</span>
        </div>
      )}
    </div>
  );
}
