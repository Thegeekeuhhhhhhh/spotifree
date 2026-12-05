// Backend config comes from the Electron preload; the fallback covers plain `vite` dev.
export const config = window.spotifree ?? {
  apiBase: 'http://127.0.0.1:4444',
  token: '',
  openExternal: (url) => window.open(url, '_blank'),
};

const errorOf = async (res) => {
  const text = await res.text();
  try {
    return new Error(JSON.parse(text).error || text);
  } catch {
    return new Error(text || `HTTP ${res.status}`);
  }
};

// Returns parsed JSON, or the raw Response when `raw` is set (file downloads). Throws Error(message) on failure.
export async function api(path, { method = 'GET', body, formData, raw = false } = {}) {
  const headers = { 'X-Spotifree-Token': config.token };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(config.apiBase + path, {
    method,
    headers,
    body: formData ?? (body !== undefined ? JSON.stringify(body) : undefined),
  });
  if (!res.ok) throw await errorOf(res);
  return raw ? res : res.json();
}

// For <audio src> / <img src>, which cannot send headers.
export const mediaUrl = (path) => `${config.apiBase}${path}?token=${encodeURIComponent(config.token)}`;

export const iconUrl = (playlist) => (playlist?.icon ? mediaUrl('/icons/' + playlist.icon) : null);

export async function download(path, filename) {
  const blob = await (await api(path, { raw: true })).blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
