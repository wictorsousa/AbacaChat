import React, { useEffect, useState } from 'react';
import { apiRequest } from '../api/client.js';
import { fileToBase64 } from '../utils/media.js';
import { AttachmentPicker, AttachmentPreview } from './AttachmentBlock.jsx';
import PollBlock from './PollBlock.jsx';
import ReactionBar from './ReactionBar.jsx';
import MessagesSection from './MessagesSection.jsx';
import SensitiveContentGate from './SensitiveContentGate.jsx';
import { ProfileAvatar } from './DefaultMedia.jsx';

export default function PostCard({
  post,
  reactionSummary,
  currentUserId,
  communityOwnerId,
  isMember,
  resolveUserLabel,
  resolveUserProfile,
  ensureUsersLoaded,
  onSelectUser,
  onPostUpdated,
  onPostDeleted,
}) {
  const [showMessages, setShowMessages] = useState(true);
  const [revealSensitive, setRevealSensitive] = useState(!post.sensitive_content);
  const [editing, setEditing] = useState(false);
  const [editTitle, setEditTitle] = useState(post.title);
  const [editContent, setEditContent] = useState(post.content);
  const [editSensitive, setEditSensitive] = useState(Boolean(post.sensitive_content));
  const [editComments, setEditComments] = useState(Boolean(post.comment_enabled));
  const [editFile, setEditFile] = useState(null);
  const [removeExistingFile, setRemoveExistingFile] = useState(false);
  const [editError, setEditError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (post.sensitive_content) {
      setRevealSensitive(false);
    }
  }, [post.sensitive_content]);

  const isAuthor = post.author_id === currentUserId;
  const canDelete = isAuthor || communityOwnerId === currentUserId;
  const wasEdited =
    post.updated_at &&
    post.created_at &&
    new Date(post.updated_at).getTime() - new Date(post.created_at).getTime() > 1000;

  function handleOpenEdit() {
    setEditTitle(post.title);
    setEditContent(post.content);
    setEditSensitive(Boolean(post.sensitive_content));
    setEditComments(Boolean(post.comment_enabled));
    setEditFile(null);
    setRemoveExistingFile(false);
    setEditError('');
    setEditing(true);
  }

  async function handleSaveEdit(e) {
    e.preventDefault();
    if (!editTitle.trim() || !editContent.trim() || busy) return;
    setEditError('');
    setBusy(true);
    try {
      const payload = {
        title: editTitle.trim(),
        content: editContent.trim(),
        sensitive_content: editSensitive,
        comment_enabled: editComments,
      };
      if (editFile) {
        payload.files = await fileToBase64(editFile);
      } else if (removeExistingFile) {
        payload.files = null;
      }

      const updated = await apiRequest(`/kernel/posts/${post.id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      onPostUpdated?.(updated);
      setEditing(false);
      setRevealSensitive(!updated.sensitive_content);
    } catch (err) {
      setEditError(err.message || 'Não foi possível editar o post.');
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleComments() {
    if (!isAuthor || busy) return;
    setEditError('');
    setBusy(true);
    try {
      const updated = await apiRequest(`/kernel/posts/${post.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ comment_enabled: !post.comment_enabled }),
      });
      onPostUpdated?.(updated);
    } catch (err) {
      setEditError(err.message || 'Não foi possível alterar os comentários do post.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete() {
    if (!canDelete || busy) return;
    setEditError('');
    setBusy(true);
    try {
      await apiRequest(`/kernel/posts/${post.id}`, { method: 'DELETE' });
      onPostDeleted?.(post.id);
    } catch (err) {
      setEditError(err.message || 'Não foi possível excluir o post.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="wf-post-card">
      <header className="wf-post-header">
        <div className="wf-post-author-row">
          <button
            type="button"
            className="wf-author-avatar-btn"
            onClick={() => onSelectUser?.(post.author_id)}
            title={`Ver perfil de ${resolveUserLabel(post.author_id)}`}
          >
            <ProfileAvatar
              src={resolveUserProfile?.(post.author_id)?.avatarUrl}
              nickname={resolveUserProfile?.(post.author_id)?.nickname}
              handle={resolveUserProfile?.(post.author_id)?.handle}
              alt={`Avatar de ${resolveUserLabel(post.author_id)}`}
              className="wf-circle-thumb wf-post-author-thumb"
              imgClassName="wf-circle-thumb-img"
            />
          </button>
          <div>
            <h3 className="wf-post-title">{post.title}</h3>
            <p className="wf-meta">
              Por{' '}
              <button
                type="button"
                className="wf-user-link-btn"
                onClick={() => onSelectUser?.(post.author_id)}
              >
                {resolveUserLabel(post.author_id)}
              </button>{' '}
              · {new Date(post.created_at).toLocaleString('pt-BR')}
              {wasEdited ? ' · (editado)' : ''}
            </p>
          </div>
        </div>

        <div className="wf-post-badges">
          {post.sensitive_content ? (
            <span className="wf-badge">SENSÍVEL</span>
          ) : null}
          {!post.comment_enabled ? (
            <span className="wf-badge">COMENTÁRIOS FECHADOS</span>
          ) : null}
        </div>
      </header>

      {editing ? (
        <form className="wf-inline-edit-form" onSubmit={handleSaveEdit}>
          <input
            type="text"
            className="wf-input"
            value={editTitle}
            onChange={(e) => setEditTitle(e.target.value)}
            placeholder="Título"
            required
          />
          <textarea
            className="wf-textarea"
            rows={3}
            value={editContent}
            onChange={(e) => setEditContent(e.target.value)}
            placeholder="Conteúdo"
            required
          />

          <AttachmentPicker
            file={editFile}
            onSelect={(file) => {
              setEditFile(file);
              setRemoveExistingFile(false);
            }}
            onClear={() => setEditFile(null)}
            onError={setEditError}
            disabled={busy}
            buttonLabel={
              post.files && !removeExistingFile
                ? 'Substituir imagem / PDF'
                : '+ Imagem / PDF'
            }
          />

          {post.files && !editFile && !removeExistingFile ? (
            <div className="wf-action-group">
              <span className="wf-meta">Este post possui um anexo atual.</span>
              <button
                type="button"
                className="wf-mini-btn"
                onClick={() => setRemoveExistingFile(true)}
                disabled={busy}
              >
                Remover anexo atual
              </button>
            </div>
          ) : null}

          <div className="wf-checkbox-row">
            <label className="wf-checkbox-label">
              <input
                type="checkbox"
                checked={editComments}
                onChange={(e) => setEditComments(e.target.checked)}
              />
              <span>Permitir comentários</span>
            </label>
            <label className="wf-checkbox-label">
              <input
                type="checkbox"
                checked={editSensitive}
                onChange={(e) => setEditSensitive(e.target.checked)}
              />
              <span>Conteúdo sensível</span>
            </label>
          </div>
          {editError ? <p className="wf-error">{editError}</p> : null}
          <div className="wf-form-actions">
            <button
              type="button"
              className="wf-mini-btn"
              onClick={() => setEditing(false)}
              disabled={busy}
            >
              Cancelar
            </button>
            <button type="submit" className="wf-btn" disabled={busy}>
              {busy ? 'Salvando…' : 'Salvar'}
            </button>
          </div>
        </form>
      ) : (
        <SensitiveContentGate
          isSensitive={Boolean(post.sensitive_content)}
          revealed={revealSensitive}
          onReveal={() => setRevealSensitive(true)}
          onHide={() => setRevealSensitive(false)}
          label="CONTEÚDO SENSÍVEL · CLIQUE PARA MOSTRAR"
        >
          <p className="wf-post-body">{post.content}</p>
          <AttachmentPreview files={post.files} />
          <PollBlock
            postId={post.id}
            poll={post.poll}
            isMember={isMember}
            onPollUpdated={(updatedPoll) =>
              onPostUpdated?.({ ...post, poll: updatedPoll })
            }
          />
        </SensitiveContentGate>
      )}

      <div className="wf-post-footer">
        <ReactionBar
          targetType="POST"
          targetId={post.id}
          initialSummary={reactionSummary}
        />

        <div className="wf-action-group">
          <button
            type="button"
            className="wf-mini-btn"
            onClick={() => setShowMessages((prev) => !prev)}
          >
            {showMessages ? 'Ocultar mensagens' : 'Ver mensagens'}
          </button>

          {isAuthor && !editing ? (
            <>
              <button
                type="button"
                className="wf-mini-btn"
                disabled={busy}
                onClick={handleOpenEdit}
              >
                Editar
              </button>
              <button
                type="button"
                className="wf-mini-btn"
                disabled={busy}
                onClick={handleToggleComments}
              >
                {post.comment_enabled ? 'Fechar comentários' : 'Abrir comentários'}
              </button>
            </>
          ) : null}

          {canDelete ? (
            <button
              type="button"
              className="wf-mini-btn"
              disabled={busy}
              onClick={handleDelete}
            >
              Excluir post
            </button>
          ) : null}
        </div>
      </div>

      {showMessages ? (
        <MessagesSection
          postId={post.id}
          commentEnabled={post.comment_enabled}
          isMember={isMember}
          currentUserId={currentUserId}
          communityOwnerId={communityOwnerId}
          resolveUserLabel={resolveUserLabel}
          resolveUserProfile={resolveUserProfile}
          ensureUsersLoaded={ensureUsersLoaded}
          onSelectUser={onSelectUser}
        />
      ) : null}
    </article>
  );
}
