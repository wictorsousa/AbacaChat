import React, { useEffect, useState } from 'react';
import { getInitialLetter } from '../components/DefaultMedia.jsx';
import '../styles/CreateAccount.css';

// --- SUBCOMPONENTES MODULARES ---

function SelectedAvatarPreview({
  previewUrl,
  nickname = '',
  handle = '',
  label = 'Foto de perfil',
}) {
  const hasFallbackIdentity = Boolean((nickname || handle || '').trim());

  return (
    <div className="wf-avatar-box" aria-label={label}>
      {previewUrl ? (
        <img src={previewUrl} alt="Foto selecionada pelo usuário" className="wf-avatar-img" />
      ) : hasFallbackIdentity ? (
        <span className="wf-avatar-initial wf-avatar-initial-lg">
          {getInitialLetter(nickname, handle)}
        </span>
      ) : (
        <span>{label}</span>
      )}
    </div>
  );
}

function GenderSelect({ value, onChange, options = [] }) {
  return (
    <select
      className="wf-select"
      name="gender"
      value={value}
      onChange={onChange}
      aria-label="Gênero"
    >
      <option value="">Gênero (opcional)</option>
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

function DescriptionTextarea({ value, onChange, placeholder = 'Descrição (opcional)' }) {
  return (
    <textarea
      className="wf-textarea"
      name="description"
      placeholder={placeholder}
      value={value}
      onChange={onChange}
      rows={4}
    />
  );
}

function FinishCircleButton({ disabled }) {
  return (
    <button
      type="submit"
      className="wf-submit-btn"
      aria-label="Concluir cadastro"
      disabled={disabled}
    >
      {disabled ? '…' : '→'}
    </button>
  );
}

// --- COMPONENTE PRINCIPAL (ETAPA 2) ---

const GENDER_OPTIONS = [
  { value: 'MALE', label: 'Masculino' },
  { value: 'FEMALE', label: 'Feminino' },
  { value: 'NON_BINARY', label: 'Não-binário' },
  { value: 'OTHER', label: 'Outro' },
  { value: 'PREFER_NOT_TO_SAY', label: 'Prefiro não informar' },
];

export default function CreateAccountStepTwo({
  avatarFile = null,
  nickname = '',
  handle = '',
  onBack,
  onFinish,
  initialData = {},
  isLoading = false,
  error = '',
}) {
  const [optionalData, setOptionalData] = useState({
    gender: initialData.gender || '',
    description: initialData.description || '',
  });
  const [previewUrl, setPreviewUrl] = useState('');

  useEffect(() => {
    if (!avatarFile) {
      setPreviewUrl('');
      return undefined;
    }
    const objectUrl = URL.createObjectURL(avatarFile);
    setPreviewUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [avatarFile]);

  const handleChange = (e) => {
    const { name, value } = e.target;
    setOptionalData((prev) => ({ ...prev, [name]: value }));
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    onFinish?.(optionalData);
  };

  return (
    <main className="wf-screen">
      <form className="wf-content" onSubmit={handleSubmit}>
        <SelectedAvatarPreview
          previewUrl={previewUrl}
          nickname={nickname}
          handle={handle}
        />

        <div className="wf-inputs-group">
          <GenderSelect
            value={optionalData.gender}
            onChange={handleChange}
            options={GENDER_OPTIONS}
          />

          <DescriptionTextarea
            value={optionalData.description}
            onChange={handleChange}
          />
        </div>

        {error ? <p className="wf-error" role="alert">{error}</p> : null}

        <FinishCircleButton disabled={isLoading} />

        {onBack ? (
          <button
            type="button"
            className="wf-link-btn"
            onClick={onBack}
            disabled={isLoading}
          >
            Voltar
          </button>
        ) : null}
      </form>
    </main>
  );
}
