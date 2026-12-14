/**
 * All server access lives here. Vite proxies /api and /media to the
 * Express server in dev, so the browser only ever sees one origin.
 */

const BASE = '/api';

async function request(path, options = {}) {
  const res = await fetch(`${BASE}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });

  if (res.status === 204) return null;

  const text = await res.text();
  let data;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    throw new Error(`server returned non-JSON: ${text.slice(0, 120)}`);
  }

  if (!res.ok) {
    const error = new Error(data?.error ?? `HTTP ${res.status}`);
    error.status = res.status;
    if (res.status === 401 && !['/auth/login', '/auth/signup', '/auth/me'].includes(path)) {
      window.dispatchEvent(new Event('reelmind:session-expired'));
    }
    throw error;
  }
  return data;
}

const json = (method, body) => ({ method, body: JSON.stringify(body) });

export const api = {
  me: () => request('/auth/me'),
  signUp: (body) => request('/auth/signup', json('POST', body)),
  signIn: (body) => request('/auth/login', json('POST', body)),
  signOut: () => request('/auth/logout', { method: 'POST' }),
  upgrade: () => request('/auth/upgrade', { method: 'POST' }),
  accounts: () => request('/auth/users'),
  setRole: (id, role) => request(`/auth/users/${id}`, json('PATCH', { role })),
  meta: () => request('/meta'),
  health: () => request('/health'),

  createVideo: (body) => request('/videos', { method: 'POST', body: JSON.stringify(body) }),
  listVideos: (signal) => request('/videos?view=summary', { signal }),
  getVideo: (id, signal) => request(`/videos/${encodeURIComponent(id)}`, { signal }),
  renameVideo: (id, title) => request(`/videos/${id}`, json('PATCH', { title })),
  deleteVideo: (id) => request(`/videos/${id}`, { method: 'DELETE' }),
  retryVideo: (id) => request(`/videos/${id}/retry`, { method: 'POST' }),
  cancelVideo: (id) => request(`/videos/${id}/cancel`, { method: 'POST' }),
};

export const TERMINAL = ['done', 'failed', 'cancelled'];
export const isTerminal = (status) => TERMINAL.includes(status);

export const STEP_LABELS = {
  queued: 'Waiting in queue',
  scripting: 'Writing the script',
  imaging: 'Generating images',
  voicing: 'Recording narration',
  assembling: 'Rendering video',
  done: 'Finished',
  failed: 'Failed',
  cancelled: 'Stopped',
};

export function formatBytes(n) {
  if (!n) return '—';
  const mb = n / 1024 / 1024;
  return mb < 1 ? `${Math.round(n / 1024)} KB` : `${mb.toFixed(1)} MB`;
}

export function formatDuration(s) {
  if (!s) return '—';
  const m = Math.floor(s / 60);
  const sec = Math.round(s % 60);
  return m > 0 ? `${m}:${String(sec).padStart(2, '0')}` : `${sec}s`;
}
