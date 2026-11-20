const STORAGE_KEY = 'takmir_device_token_v1';
const CLIENT_COOKIE_NAME = 'takmir_device_client';

export function getStoredDeviceToken(): string {
  try {
    const fromLs = window.localStorage.getItem(STORAGE_KEY);
    if (fromLs) return fromLs;
  } catch {
    // ignore storage restriction
  }
  try {
    const parts = document.cookie.split(';');
    for (const part of parts) {
      const idx = part.indexOf('=');
      if (idx === -1) continue;
      const k = part.slice(0, idx).trim();
      const v = decodeURIComponent(part.slice(idx + 1).trim());
      if (k === CLIENT_COOKIE_NAME && v) return v;
    }
  } catch {
    // ignore cookie restriction
  }
  return '';
}

export function saveStoredDeviceToken(token: string): void {
  if (!token) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, token);
  } catch {
    // ignore
  }
  try {
    const isHttps = window.location.protocol === 'https:';
    const attrs = [
      `${CLIENT_COOKIE_NAME}=${encodeURIComponent(token)}`,
      'Path=/',
      'Max-Age=315360000',
      isHttps ? 'SameSite=None; Secure' : 'SameSite=Lax',
    ];
    document.cookie = attrs.join('; ');
  } catch {
    // ignore
  }
}

export function clearStoredDeviceToken(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
  try {
    document.cookie = `${CLIENT_COOKIE_NAME}=; Path=/; Max-Age=0`;
  } catch {
    // ignore
  }
}

export function apiFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const token = getStoredDeviceToken();
  const headers = new Headers(init.headers || {});
  if (token) {
    headers.set('X-Takmir-Token', token);
  }
  return fetch(input, {
    ...init,
    credentials: 'include',
    headers,
  });
}
