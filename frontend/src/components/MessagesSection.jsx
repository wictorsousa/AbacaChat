import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiRequest } from '../api/client.js';
import { fileToBase64 } from '../utils/media.js';
import { AttachmentPicker, AttachmentPreview } from './AttachmentBlock.jsx';
import ReactionBar from './ReactionBar.jsx';
import SensitiveContentGate from './SensitiveContentGate.jsx';
import { ProfileAvatar } from './DefaultMedia.jsx';
import { useRealtimeSubscription } from '../hooks/useRealtimeSubscription.js';

function MessageItem({
  msg,
  parentMsg,
  commentEnabled,
  isMember,
  currentUserId,
  communityOwnerId,
  resolveUserLabel,
  resolveUserProfile,
  onSelectUser,
  onReply,
  onUpdated,
  onDeleted,
}) {
  const [revealSensitive, setRevealSensitive] = useState(!msg.sensitive_content);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    if (msg.sensitive_content) {
      setRevealSensitive(false);
    }
  }, [msg.sensitive_content]);
  const [editContent, setEditContent] = useState(msg.content);
  const [editSensitive, setEditSensitive] = useState(Boolean(msg.sensitive_content));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const isAuthor = msg.author_id === currentUserId;
  const canDelete = isAuthor || communityOwnerId === currentUserId;
  const wasEdited =
    msg.updated_at &&
    msg.created_at &&
    new Date(msg.updated_at).getTime() - new Date(msg.created_at).getTime() > 1000;

  async function handleSaveEdit(e) {
    e.preventDefault();
    if (!editContent.trim() || busy) return;
    setError('');
    setBusy(true);
    try {
      const updated = await apiRequest(`/kernel/messages/${msg.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          content: editContent.trim(),
          sensitive_content: editSensitive,
        }),
      });
      onUpdated?.(updated);
      setEditing(false);
      setRevealSensitive(!updated.sensitive_content);
    } catch (err) {
      setError(err.message || 'Não foi possível editar a mensagem.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete() {
    if (!canDelete || busy) return;
    setBusy(true);
    setError('');
    try {
      await apiRequest(`/kernel/messages/${msg.id}`, { method: 'DELETE' });
      onDeleted?.(msg.id);
    } catch (err) {
      setError(err.message || 'Não foi possível excluir a mensagem.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={`wf-message-item ${msg.reply_to_ids?.length ? 'is-reply' : ''}`}>
      {parentMsg ? (
        <div className="wf-reply-quote">
          ↳ Em resposta a {resolveUserLabel(parentMsg.author_id)}:{' '}
          &ldquo;{parentMsg.content.slice(0, 60)}
          {parentMsg.content.length > 60 ? '…' : ''}&rdquo;
        </div>
      ) : msg.reply_to_ids?.length ? (
        <div className="wf-reply-quote">↳ Em resposta a uma mensagem anterior</div>
      ) : null}

      <div className="wf-message-meta">
        <div className="wf-message-author-row">
          <button
            type="button"
            className="wf-author-avatar-btn"
            onClick={() => onSelectUser?.(msg.author_id)}
            title={`Ver perfil de ${resolveUserLabel(msg.author_id)}`}
          >
            <ProfileAvatar
              src={resolveUserProfile?.(msg.author_id)?.avatarUrl}
              nickname={resolveUserProfile?.(msg.author_id)?.nickname}
              handle={resolveUserProfile?.(msg.author_id)?.handle}
              alt={`Avatar de ${resolveUserLabel(msg.author_id)}`}
              className="wf-circle-thumb wf-message-author-thumb"
              imgClassName="wf-circle-thumb-img"
              initialClassName="wf-message-author-initial"
            />
          </button>
          <button
            type="button"
            className="wf-user-link-btn"
            onClick={() => onSelectUser?.(msg.author_id)}
          >
            {resolveUserLabel(msg.author_id)}
          </button>
          {msg.sensitive_content ? (
            <span className="wf-badge wf-inline-badge">SENSÍVEL</span>
          ) : null}
        </div>
        <span className="wf-meta">
          {new Date(msg.created_at).toLocaleString('pt-BR')}
          {wasEdited ? ' · (editado)' : ''}
        </span>
      </div>

      {editing ? (
        <form className="wf-inline-edit-form" onSubmit={handleSaveEdit}>
          <textarea
            className="wf-textarea"
            rows={2}
            value={editContent}
            onChange={(e) => setEditContent(e.target.value)}
            required
          />
          <label className="wf-checkbox-label">
            <input
              type="checkbox"
              checked={editSensitive}
              onChange={(e) => setEditSensitive(e.target.checked)}
            />
            <span>Conteúdo sensível</span>
          </label>
          {error ? <p className="wf-error">{error}</p> : null}
          <div className="wf-form-actions">
            <button
              type="button"
              className="wf-mini-btn"
              onClick={() => setEditing(false)}
              disabled={busy}
            >
              Cancelar
            </button>
            <button type="submit" className="wf-mini-btn" disabled={busy}>
              {busy ? 'Salvando…' : 'Salvar'}
            </button>
          </div>
        </form>
      ) : (
        <SensitiveContentGate
          isSensitive={Boolean(msg.sensitive_content)}
          revealed={revealSensitive}
          onReveal={() => setRevealSensitive(true)}
          onHide={() => setRevealSensitive(false)}
          label="MENSAGEM SENSÍVEL · CLIQUE PARA MOSTRAR"
        >
          <p className="wf-message-content">{msg.content}</p>
          <AttachmentPreview files={msg.files} />
        </SensitiveContentGate>
      )}

      {!editing && error ? <p className="wf-error">{error}</p> : null}

      <div className="wf-message-actions">
        <ReactionBar targetType="MESSAGE" targetId={msg.id} />

        <div className="wf-action-group">
          {commentEnabled && isMember ? (
            <button
              type="button"
              className="wf-mini-btn"
              onClick={() => onReply(msg)}
            >
              Responder
            </button>
          ) : null}
          {isAuthor && !editing ? (
            <button
              type="button"
              className="wf-mini-btn"
              disabled={busy}
              onClick={() => {
                setEditContent(msg.content);
                setEditSensitive(Boolean(msg.sensitive_content));
                setError('');
                setEditing(true);
              }}
            >
              Editar
            </button>
          ) : null}
          {canDelete ? (
            <button
              type="button"
              className="wf-mini-btn"
              disabled={busy}
              onClick={handleDelete}
            >
              Excluir
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export default function MessagesSection({
  postId,
  commentEnabled,
  isMember,
  currentUserId,
  communityOwnerId,
  resolveUserLabel,
  resolveUserProfile,
  ensureUsersLoaded,
  onSelectUser,
}) {
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [content, setContent] = useState('');
  const [sensitiveContent, setSensitiveContent] = useState(false);
  const [attachmentFile, setAttachmentFile] = useState(null);
  const [replyTo, setReplyTo] = useState(null);
  const [sending, setSending] = useState(false);
  const mountedRef = useRef(true);
  const reqIdRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadMessages = useCallback(async ({ silent = false } = {}) => {
    const reqId = ++reqIdRef.current;
    if (!silent) {
      setLoading(true);
      setError('');
    }
    try {
      const list = await apiRequest(`/kernel/posts/${postId}/messages?take=100`);
      if (!mountedRef.current || reqId !== reqIdRef.current) return;
      const items = Array.isArray(list) ? list : [];
      setMessages(items);
      ensureUsersLoaded?.(items.map((m) => m.author_id));
    } catch (err) {
      if (!mountedRef.current || reqId !== reqIdRef.current) return;
      if (!silent) {
        setError(err.message || 'Erro ao carregar mensagens.');
      }
    } finally {
      if (!silent && mountedRef.current && reqId === reqIdRef.current) {
        setLoading(false);
      }
    }
  }, [postId, ensureUsersLoaded]);

  useEffect(() => {
    loadMessages();
  }, [loadMessages]);

  useRealtimeSubscription((event) => {
    if (
      (event?.type === 'MESSAGE_CREATED' ||
        event?.type === 'MESSAGE_UPDATED' ||
        event?.type === 'MESSAGE_DELETED') &&
      event.postId === postId
    ) {
      if (event.type === 'MESSAGE_DELETED' && event.messageId) {
        setMessages((prev) => prev.filter((m) => m.id !== event.messageId));
        setReplyTo((prev) => (prev?.id === event.messageId ? null : prev));
        return;
      }
      void loadMessages({ silent: true });
    }
  });

  const messagesById = useMemo(() => {
    const map = new Map();
    messages.forEach((msg) => map.set(msg.id, msg));
    return map;
  }, [messages]);

  async function handleSubmit(e) {
    e.preventDefault();
    if (!content.trim() || sending) return;
    setError('');
    setSending(true);
    try {
      const files = attachmentFile ? await fileToBase64(attachmentFile) : null;
      const created = await apiRequest(`/kernel/posts/${postId}/messages`, {
        method: 'POST',
        body: JSON.stringify({
          content: content.trim(),
          files,
          sensitive_content: sensitiveContent,
          reply_to_id: replyTo ? replyTo.id : null,
        }),
      });
      setMessages((prev) =>
        prev.some((m) => m.id === created.id) ? prev : [...prev, created]
      );
      setContent('');
      setSensitiveContent(false);
      setAttachmentFile(null);
      setReplyTo(null);
      ensureUsersLoaded?.([created.author_id]);
    } catch (err) {
      setError(err.message || 'Erro ao enviar comentário.');
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="wf-messages-section">
      <div className="wf-messages-header">
        <strong>MENSAGENS ({messages.length})</strong>
        <button type="button" className="wf-mini-btn" onClick={() => loadMessages()}>
          Atualizar
        </button>
      </div>

      {loading ? <p className="wf-meta">Carregando mensagens…</p> : null}
      {error ? <p className="wf-error">{error}</p> : null}

      {!loading && messages.length === 0 ? (
        <p className="wf-meta">Nenhuma mensagem ainda.</p>
      ) : null}

      <div className="wf-messages-list">
        {messages.map((msg) => {
          const parentId = msg.reply_to_ids?.[0];
          const parentMsg = parentId ? messagesById.get(parentId) : null;
          return (
            <MessageItem
              key={msg.id}
              msg={msg}
              parentMsg={parentMsg}
              commentEnabled={commentEnabled}
              isMember={isMember}
              currentUserId={currentUserId}
              communityOwnerId={communityOwnerId}
              resolveUserLabel={resolveUserLabel}
              resolveUserProfile={resolveUserProfile}
              onSelectUser={onSelectUser}
              onReply={setReplyTo}
              onUpdated={(updated) =>
                setMessages((prev) =>
                  prev.map((m) => (m.id === updated.id ? updated : m))
                )
              }
              onDeleted={(deletedId) => {
                setMessages((prev) => prev.filter((m) => m.id !== deletedId));
                if (replyTo?.id === deletedId) setReplyTo(null);
              }}
            />
          );
        })}
      </div>

      {!commentEnabled ? (
        <p className="wf-meta wf-locked-note">
          Comentários desativados neste post.
        </p>
      ) : !isMember ? (
        <p className="wf-meta">Entre na comunidade para comentar.</p>
      ) : (
        <form className="wf-message-form" onSubmit={handleSubmit}>
          {replyTo ? (
            <div className="wf-replying-banner">
              <span>Respondendo a {resolveUserLabel(replyTo.author_id)}</span>
              <button
                type="button"
                className="wf-mini-btn"
                onClick={() => setReplyTo(null)}
              >
                Cancelar ×
              </button>
            </div>
          ) : null}

          <div className="wf-message-input-row">
            <input
              type="text"
              className="wf-input"
              placeholder={
                replyTo ? 'Escreva sua resposta...' : 'Escreva um comentário...'
              }
              value={content}
              onChange={(e) => setContent(e.target.value)}
              disabled={sending}
            />
            <button
              type="submit"
              className="wf-btn"
              disabled={sending || !content.trim()}
            >
              {sending ? '…' : 'Enviar'}
            </button>
          </div>

          <div className="wf-message-form-extras">
            <label className="wf-checkbox-label">
              <input
                type="checkbox"
                checked={sensitiveContent}
                onChange={(e) => setSensitiveContent(e.target.checked)}
                disabled={sending}
              />
              <span>Conteúdo sensível</span>
            </label>

            <AttachmentPicker
              file={attachmentFile}
              onSelect={setAttachmentFile}
              onClear={() => setAttachmentFile(null)}
              onError={setError}
              disabled={sending}
              buttonLabel="+ Imagem / PDF"
            />
          </div>
        </form>
      )}
    </div>
  );
}
