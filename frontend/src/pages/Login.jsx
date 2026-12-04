import React, { useState } from 'react';
import { apiRequest } from '../api/client.js';
import '../styles/Login.css';

// --- SUBCOMPONENTES MODULARES (Fáceis de extrair depois) ---

function LogoPlaceholder({ label = 'Ícone Abacachat' }) {
  return (
    <div className="wf-logo-box" aria-label={label}>
      <span>{label}</span>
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

function SubmitCircleButton({ disabled }) {
  return (
    <button
      type="submit"
      className="wf-submit-btn"
      aria-label="Entrar"
      disabled={disabled}
    >
      {disabled ? '…' : '→'}
    </button>
  );
}

function CreateAccountLink({ onClick }) {
  return (
    <button
      type="button"
      className="wf-link-btn"
      onClick={onClick}
    >
      Criar conta
    </button>
  );
}

// --- COMPONENTE PRINCIPAL ---

export default function Login({ onAuthenticated, onCreateAccount }) {
  const [formData, setFormData] = useState({
    login: '',
    senha: '',
  });
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
    setError('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isLoading) return;
    if (!formData.login.trim() || !formData.senha) {
      setError('Informe login e senha.');
      return;
    }
    setError('');
    setIsLoading(true);
    try {
      const data = await apiRequest('/authentication/login', {
        method: 'POST',
        body: JSON.stringify({
          identifier: formData.login.trim(),
          password: formData.senha,
        }),
      });
      onAuthenticated?.(data.accessToken, data.user);
    } catch (err) {
      setError(err.message || 'Não foi possível entrar.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleCreateAccount = () => {
    if (onCreateAccount) {
      onCreateAccount();
      return;
    }
    console.log('Navegar para Criar conta');
  };

  return (
    <main className="wf-screen">
      <form className="wf-content" onSubmit={handleSubmit}>
        <LogoPlaceholder label="Ícone Abacachat" />

        <div className="wf-inputs-group">
          <WireframeInput
            name="login"
            placeholder="LOGIN"
            value={formData.login}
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
        </div>

        {error ? <p className="wf-error" role="alert">{error}</p> : null}

        <SubmitCircleButton disabled={isLoading} />

        <CreateAccountLink onClick={handleCreateAccount} />
      </form>
    </main>
  );
}
