import React, { useEffect, useRef, useState } from 'react';
import {
  MAX_MESSAGE_FILE_RAW_BYTES,
  base64ToBlobUrl,
  base64ToDownloadHref,
  base64ToImageSrc,
  getDownloadFilename,
  isImageBase64,
  isPdfBase64,
} from '../utils/media.js';

export function AttachmentPicker({
  file,
  onSelect,
  onClear,
  onError,
  disabled = false,
  buttonLabel = '+ Imagem / PDF',
}) {
  const inputRef = useRef(null);
  const [previewUrl, setPreviewUrl] = useState('');

  useEffect(() => {
    if (!file || !file.type?.startsWith('image/')) {
      setPreviewUrl('');
      return undefined;
    }
    const objectUrl = URL.createObjectURL(file);
    setPreviewUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);

  function handleChange(e) {
    const picked = e.target.files?.[0] || null;
    e.target.value = '';
    if (!picked) return;
    if (picked.size > MAX_MESSAGE_FILE_RAW_BYTES) {
      onError?.('O arquivo deve ter no máximo ~1,4 MB (limite de 2 MB no Gateway).');
      return;
    }
    onError?.('');
    onSelect?.(picked);
  }

  return (
    <div className="wf-attachment-picker">
      <div className="wf-action-group">
        <input
          ref={inputRef}
          type="file"
          accept="image/*,application/pdf,.pdf"
          className="wf-hidden-input"
          onChange={handleChange}
        />
        <button
          type="button"
          className="wf-mini-btn"
          disabled={disabled}
          onClick={() => inputRef.current?.click()}
        >
          {file ? `Alterar arquivo (${file.name})` : buttonLabel}
        </button>
        {file ? (
          <button
            type="button"
            className="wf-mini-btn"
            disabled={disabled}
            onClick={onClear}
          >
            Remover ×
          </button>
        ) : null}
      </div>

      {previewUrl ? (
        <img src={previewUrl} alt="Prévia do anexo" className="wf-attachment-thumb" />
      ) : file ? (
        <span className="wf-badge">
          {file.type === 'application/pdf' || file.name?.toLowerCase().endsWith('.pdf')
            ? `PDF: ${file.name}`
            : `ARQUIVO: ${file.name}`}
        </span>
      ) : null}
    </div>
  );
}

export function AttachmentPreview({ files }) {
  const isImage = Boolean(files && isImageBase64(files));
  const [blobHref, setBlobHref] = useState('');

  useEffect(() => {
    if (!files || isImage) {
      setBlobHref('');
      return undefined;
    }
    const objectUrl = base64ToBlobUrl(files);
    setBlobHref(objectUrl);
    return () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [files, isImage]);

  if (!files) return null;

  if (isImage) {
    return (
      <div className="wf-attachment-box">
        <img
          src={base64ToImageSrc(files)}
          alt="Imagem anexada"
          className="wf-attachment-img"
        />
      </div>
    );
  }

  const href = blobHref || base64ToDownloadHref(files);
  const filename = getDownloadFilename(files);

  if (isPdfBase64(files)) {
    return (
      <div className="wf-attachment-pdf-card">
        <span>[PDF] Documento anexado</span>
        <div className="wf-action-group">
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="wf-mini-btn wf-attachment-link"
          >
            Abrir PDF
          </a>
          <a
            href={href}
            download={filename}
            className="wf-mini-btn wf-attachment-link"
          >
            Baixar PDF
          </a>
        </div>
      </div>
    );
  }

  return (
    <div className="wf-attachment-box">
      <a href={href} download={filename} className="wf-mini-btn wf-attachment-link">
        Baixar anexo ({filename})
      </a>
    </div>
  );
}
