import React from 'react';

export default function SensitiveContentGate({
  isSensitive,
  revealed,
  onReveal,
  onHide,
  label = 'CONTEÚDO SENSÍVEL · CLIQUE PARA MOSTRAR',
  children,
}) {
  if (!isSensitive) {
    return <>{children}</>;
  }

  if (!revealed) {
    return (
      <div
        className="wf-sensitive-gate"
        role="button"
        tabIndex={0}
        onClick={onReveal}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onReveal();
          }
        }}
        aria-label={label}
      >
        <div className="wf-sensitive-blurred" aria-hidden="true">
          {children}
        </div>
        <div className="wf-sensitive-overlay">
          <span className="wf-sensitive-pill">{label}</span>
        </div>
      </div>
    );
  }

  return (
    <>
      {children}
      <div>
        <button type="button" className="wf-mini-btn" onClick={onHide}>
          Ocultar conteúdo sensível
        </button>
      </div>
    </>
  );
}
