export const API_URL = import.meta.env.VITE_API_URL || "http://localhost:3030";

const TOKEN_KEY = "abacachat_token";
const USER_KEY = "abacachat_user";

export function getStoredSession() {
  const token = localStorage.getItem(TOKEN_KEY);
  const rawUser = localStorage.getItem(USER_KEY);
  let user = null;
  if (rawUser) {
    try {
      user = JSON.parse(rawUser);
    } catch {
      user = null;
    }
  }
  return { token, user };
}

export function saveSession(token, user) {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

export async function apiRequest(path, options = {}) {
  const { token: storedToken } = getStoredSession();
  const { token: tokenOverride, ...fetchOptions } = options;
  const token = tokenOverride ?? storedToken;
  const isFormData = typeof FormData !== "undefined" && fetchOptions.body instanceof FormData;
  const headers = {
    ...(!isFormData && fetchOptions.body ? { "Content-Type": "application/json" } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(fetchOptions.headers || {}),
  };

  const response = await fetch(`${API_URL}${path}`, {
    ...fetchOptions,
    headers,
  });

  if (response.status === 204) {
    return null;
  }

  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { message: text };
    }
  }

  if (!response.ok) {
    if (
      response.status === 401 &&
      storedToken &&
      !tokenOverride &&
      typeof window !== "undefined"
    ) {
      clearSession();
      window.dispatchEvent(new CustomEvent("abacachat:unauthorized"));
    }
    const detail =
      data?.detail ||
      data?.message ||
      data?.error ||
      `Erro HTTP ${response.status}`;
    const err = new Error(typeof detail === "string" ? detail : JSON.stringify(detail));
    err.status = response.status;
    throw err;
  }

  return data;
}

export async function apiFetchBlobUrl(path, options = {}) {
  const { token: storedToken } = getStoredSession();
  const { token: tokenOverride, ...fetchOptions } = options;
  const token = tokenOverride ?? storedToken;
  const headers = {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(fetchOptions.headers || {}),
  };

  const response = await fetch(`${API_URL}${path}`, {
    ...fetchOptions,
    headers,
  });

  if (!response.ok) {
    if (
      response.status === 401 &&
      storedToken &&
      !tokenOverride &&
      typeof window !== "undefined"
    ) {
      clearSession();
      window.dispatchEvent(new CustomEvent("abacachat:unauthorized"));
    }
    return null;
  }

  const blob = await response.blob();
  if (!blob || blob.size === 0) {
    return null;
  }

  return URL.createObjectURL(blob);
}
