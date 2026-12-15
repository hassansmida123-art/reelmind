import { randomEmail, randomPassword } from '../scripts/isolatedServer.js';
export * from '../scripts/isolatedServer.js';

/**
 * A browser-like API client: it remembers the session cookie the server
 * sets, and forgets it when the server clears it.
 */
export class Client {
  constructor(base) {
    this.base = base;
    this.token = null;
    this.setCookie = null;
  }

  async request(method, url, { body, rawBody, token = this.token, headers = {} } = {}) {
    const init = { method, headers: { ...headers }, redirect: 'manual' };
    if (token) init.headers.cookie = `reelmind_session=${token}`;
    if (body !== undefined || rawBody !== undefined) {
      init.headers['content-type'] = 'application/json';
      init.body = rawBody ?? JSON.stringify(body);
    }

    const res = await fetch(`${this.base}${url}`, init);

    for (const cookie of res.headers.getSetCookie()) {
      if (!cookie.startsWith('reelmind_session=')) continue;
      this.setCookie = cookie;
      const value = cookie.split(';')[0].slice('reelmind_session='.length);
      this.token = value || null;
    }

    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      /* not JSON (a media file) */
    }
    return { status: res.status, body: json, text, headers: res.headers };
  }

  get(url, options) { return this.request('GET', url, options); }
  post(url, body, options) { return this.request('POST', url, { body, ...options }); }
  patch(url, body, options) { return this.request('PATCH', url, { body, ...options }); }
  delete(url, options) { return this.request('DELETE', url, options); }

  /** Create an account and stay signed in as it. */
  async signUp(email = randomEmail(), password = randomPassword()) {
    const res = await this.post('/api/auth/signup', { email, password });
    if (res.status !== 201) throw new Error(`signup failed: ${res.status} ${res.text}`);
    this.email = email;
    this.password = password;
    this.id = res.body.id;
    return res;
  }

  async signIn(email, password) {
    const res = await this.post('/api/auth/login', { email, password });
    if (res.status !== 200) throw new Error(`login failed: ${res.status} ${res.text}`);
    this.email = email;
    this.password = password;
    this.id = res.body.id;
    return res;
  }
}

/** Decode a JWT's claims without checking the signature. */
export function claimsOf(token) {
  return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
}
