import React, { useEffect, useRef, useState } from 'react';
import '../styles/CreateAccount.css';

const MAX_AVATAR_BYTES = 2 * 1024 * 1024;

// --- SUBCOMPONENTES MODULARES ---

function AvatarPicker({ previewUrl, fileName, onFileChange }) {
  const inputRef = useRef(null);

  const handleOpenPicker = () => {
    inputRef.current?.click();
  };

  return (
    <div className="wf-avatar-wrapper">
      <button
        type="button"
        className="wf-avatar-box"
        onClick={handleOpenPicker}
        aria-label="Selecionar foto de perfil"
      >
        {previewUrl ? (
          <img src={previewUrl} alt="Prévia da foto de perfil" className="wf-avatar-img" />
        ) : (
          <span>Foto de perfil</span>
        )}
      </button>

      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="wf-hidden-input"
        onChange={onFileChange}
      />

      <span className="wf-avatar-hint">
        {fileName ? fileName : 'Clique para escolher arquivo (opcional)'}
      </span>
    </div>
  );
}

function WireframeInput({ type = 'text', placeholder, value, onChange, name, required = false }) {
  return (
    <input
      className="wf-input"
      type={type}
      name={name}
      placeholder={placeholder}
      value={value}
      onChange={onChange}
      required={required}
    />
  );
}

function NextStepCircleButton() {
  return (
    <button
      type="submit"
      className="wf-submit-btn"
      aria-label="Próxima etapa"
    >
      →
    </button>
  );
}

// --- COMPONENTE PRINCIPAL (ETAPA 1) ---

export default function CreateAccountStepOne({
  onNext,
  onBackToLogin,
  initialData = {},
  error = '',
}) {
  const [formData, setFormData] = useState({
    avatarFile: initialData.avatarFile || null,
    nickname: initialData.nickname || '',
    handle: initialData.handle || '',
    senha: initialData.senha || '',
    confirmarSenha: initialData.confirmarSenha || '',
    email: initialData.email || '',
  });
  const [localError, setLocalError] = useState('');
  const [previewUrl, setPreviewUrl] = useState('');

  useEffect(() => {
    if (!formData.avatarFile) {
      setPreviewUrl('');
      return undefined;
    }
    const objectUrl = URL.createObjectURL(formData.avatarFile);
    setPreviewUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [formData.avatarFile]);

  const handleFileChange = (e) => {
    const file = e.target.files?.[0] || null;
    if (file && file.size > MAX_AVATAR_BYTES) {
      setLocalError('A foto de perfil deve ter no máximo 2 MB.');
      e.target.value = '';
      return;
    }
    setFormData((prev) => ({ ...prev, avatarFile: file }));
    setLocalError('');
  };

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
    setLocalError('');
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    const nickname = formData.nickname.trim();
    const handle = formData.handle.trim();
    const email = formData.email.trim();

    if (!nickname) {
      setLocalError('Nickname é obrigatório.');
      return;
    }
    if (handle.length < 3 || handle.length > 30) {
      setLocalError('Handle deve ter entre 3 e 30 caracteres.');
      return;
    }
    if (!email || !email.includes('@')) {
      setLocalError('Informe um e-mail válido.');
      return;
    }
    if (formData.senha.length < 6) {
      setLocalError('A senha deve ter no mínimo 6 caracteres.');
      return;
    }
    if (formData.senha !== formData.confirmarSenha) {
      setLocalError('As senhas não coincidem.');
      return;
    }

    setLocalError('');
    onNext?.({
      ...formData,
      nickname,
      handle,
      email,
    });
  };

  return (
    <main className="wf-screen">
      <form className="wf-content" onSubmit={handleSubmit}>
        <AvatarPicker
          previewUrl={previewUrl}
          fileName={formData.avatarFile?.name}
          onFileChange={handleFileChange}
        />

        <div className="wf-inputs-group">
          <WireframeInput
            name="nickname"
            placeholder="NICKNAME"
            value={formData.nickname}
            onChange={handleChange}
            required
          />
          <WireframeInput
            name="handle"
            placeholder="HANDLE"
            value={formData.handle}
            onChange={handleChange}
            required
          />
          <WireframeInput
            type="password"
            name="senha"
            placeholder="SENHA"
            value={formData.senha}
            onChange={handleChange}
            required
          />
          <WireframeInput
            type="password"
            name="confirmarSenha"
            placeholder="CONFIRMAR SENHA"
            value={formData.confirmarSenha}
            onChange={handleChange}
            required
          />
          <WireframeInput
            type="email"
            name="email"
            placeholder="E-MAIL"
            value={formData.email}
            onChange={handleChange}
            required
          />
        </div>

        {localError || error ? <p className="wf-error" role="alert">{localError || error}</p> : null}

        <NextStepCircleButton />

        {onBackToLogin ? (
          <button type="button" className="wf-link-btn" onClick={onBackToLogin}>
            Voltar para login
          </button>
        ) : null}
      </form>
    </main>
  );
}
