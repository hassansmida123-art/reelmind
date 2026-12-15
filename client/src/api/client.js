/**
 * All server access lives here. Vite proxies /api and /media to the
 * Express server in dev, so the browser only ever sees one origin.
 */

const BASE = '/api';

/** Fired when a signed-in request is refused: the session ended on the server. */
export const SESSION_EXPIRED = 'reelmind:session-expired';

function fail(message, extra) {
  return Object.assign(new Error(message), extra);
}

/**
 * One request, with every way it can go wrong turned into an Error that
 * has a message fit to show a person, plus:
 *   status     the HTTP status, or 0 when no response arrived
 *   network    true when the server could not be reached at all
 *   malformed  true when the reply was not what this page can read
 *
 * `expect` checks the shape of a successful reply. A 200 carrying the
 * wrong thing (a proxy's HTML error page, a truncated body) is caught
 * here, with a clear message, instead of crashing a component later.
 *
 * Boot and credential requests handle a 401 directly.
 */
async function request(path, { expect, quiet401 = false, ...options } = {}) {
  let res;
  try {
    res = await fetch(`${BASE}${path}`, {
      headers: { 'Content-Type': 'application/json' },
      ...options,
    });
  } catch {
    throw fail('Cannot reach the server. Check your connection and try again.', { status: 0, network: true });
  }

  if (res.status === 204 && !expect) return null;

  let text = '';
  try {
    text = await res.text();
  } catch {
    throw fail('The connection dropped while the server was replying. Try again.', { status: 0, network: true });
  }

  let data = null;
  let parsed = true;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      parsed = false;
    }
  }

  if (!res.ok) {
    if (res.status === 401 && !quiet401) window.dispatchEvent(new Event(SESSION_EXPIRED));
    // The dev proxy and gateways answer 5xx with plain text or nothing
    // when the API itself is down.
    const unreachable = !parsed || data === null ? res.status >= 500 : false;
    const message = typeof data?.error === 'string' ? data.error
      : unreachable ? `The server is not responding (HTTP ${res.status}). Try again in a moment.`
      : `The request failed (HTTP ${res.status}).`;
    throw fail(message, { status: res.status, network: unreachable });
  }

  if (!parsed || (expect && !expect(data))) {
    throw fail('The server sent a malformed response. Try again.', { status: res.status, malformed: true });
  }
  return data;
}

const json = (method, body) => ({ method, body: JSON.stringify(body) });

// Shapes a successful reply must have before a component is given it.
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isAccount = (v) => isObject(v) && typeof v.id === 'string' && typeof v.role === 'string';
// The library receives card summaries. Only a detail response carries scenes.
const isSummary = (v) => isObject(v) && typeof v.id === 'string' && typeof v.status === 'string'
  && typeof v.prompt === 'string' && typeof v.format === 'string';
const isVideo = (v) => isSummary(v) && Array.isArray(v.scenes);
const isVideoList = (v) => isObject(v) && Array.isArray(v.videos) && v.videos.every(isSummary);
const isAccountList = (v) => Array.isArray(v) && v.every(isAccount);
const isMeta = (v) => isObject(v) && Array.isArray(v.formats) && Array.isArray(v.styles)
  && isObject(v.providers) && isObject(v.chains) && isObject(v.toolchain);
const isCreated = (v) => isVideo(v) && isAccount(v.account);

export const api = {
  // `boot: true` is the first check on page load, where 401 means "nobody is signed in".
  me: ({ boot = false } = {}) => request('/auth/me', { expect: isAccount, quiet401: boot }),
  signUp: (body) => request('/auth/signup', { ...json('POST', body), expect: isAccount, quiet401: true }),
  signIn: (body) => request('/auth/login', { ...json('POST', body), expect: isAccount, quiet401: true }),
  signOut: () => request('/auth/logout', { method: 'POST', quiet401: true }),
  accounts: () => request('/auth/users', { expect: isAccountList }),
  setRole: (id, role) => request(`/auth/users/${id}`, { ...json('PATCH', { role }), expect: isAccount }),
  meta: () => request('/meta', { expect: isMeta }),
  health: () => request('/health', { expect: isObject }),

  createVideo: (body) => request('/videos', { ...json('POST', body), expect: isCreated }),
  listVideos: () => request('/videos', { expect: isVideoList }),
  getVideo: (id) => request(`/videos/${id}`, { expect: isVideo }),
  renameVideo: (id, title) => request(`/videos/${id}`, { ...json('PATCH', { title }), expect: isVideo }),
  deleteVideo: (id) => request(`/videos/${id}`, { method: 'DELETE' }),
  retryVideo: (id) => request(`/videos/${id}/retry`, { method: 'POST', expect: isVideo }),
  cancelVideo: (id) => request(`/videos/${id}/cancel`, { method: 'POST', expect: isVideo }),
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
  // Round the total first. Rounding the seconds part on its own turned
  // 59.9s into "60s" and 119.6s into "1:60".
  const total = Math.round(s);
  const m = Math.floor(total / 60);
  const sec = total % 60;
  return m > 0 ? `${m}:${String(sec).padStart(2, '0')}` : `${sec}s`;
}
