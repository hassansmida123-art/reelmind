/**
 * API integration tests: accounts, roles, limits, ownership and video CRUD.
 *
 * The worker is off for this file, so a created video stays `queued` and
 * every assertion is about the API alone. Status changes the API cannot
 * make by itself (a render failing, a render in progress) are arranged
 * directly in the test database. The render itself is in render.test.js.
 */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import {
  ALLOWED_ORIGIN, Client, claimsOf, randomEmail, randomPassword, startServer,
} from './helpers.js';

let server;
let admin;

const client = () => new Client(server.base);
const newUser = async () => {
  const c = client();
  await c.signUp();
  return c;
};
const VIDEO = { prompt: 'why cats purr', targetSeconds: 15 };
const createVideo = async (c, body = VIDEO) => {
  const res = await c.post('/api/videos', body);
  assert.equal(res.status, 202, res.text);
  return res.body;
};
const setStatus = (id, status) => server.db.collection('videos')
  .updateOne({ _id: new mongoose.Types.ObjectId(id) }, { $set: { status } });
const me = async (c) => (await c.get('/api/auth/me')).body;

before(async () => {
  server = await startServer({ worker: false });
  admin = client();
  await admin.signIn(server.secrets.adminEmail, server.secrets.adminPassword);
});

after(async () => {
  await server?.stop();
});

describe('sign-up', () => {
  test('rejects an invalid email or password without creating an account', async () => {
    const c = client();
    const cases = [
      {},
      { email: 'not-an-email', password: randomPassword() },
      { email: 'a@b', password: randomPassword() },
      { email: randomEmail(), password: 'short' },
      { email: randomEmail(), password: 'x'.repeat(129) },
      { email: randomEmail(), password: 123456789012 },
      { email: { $gt: '' }, password: randomPassword() },
    ];
    for (const body of cases) {
      const res = await c.post('/api/auth/signup', body);
      assert.equal(res.status, 400, JSON.stringify(body));
      assert.equal(typeof res.body.error, 'string');
    }
    assert.equal(c.token, null, 'no session cookie on a rejected sign-up');
  });

  test('creates a standard account and signs it in with a JWT cookie', async () => {
    const c = client();
    const email = randomEmail();
    const res = await c.signUp(email);

    assert.deepEqual(res.body, { id: res.body.id, email, role: 'standard', videosUsed: 0, videoLimit: 3 });
    assert.ok(!res.text.includes('passwordHash'), 'the password hash is never sent');

    assert.match(c.setCookie, /HttpOnly/i);
    assert.match(c.setCookie, /SameSite=Strict/i);

    assert.equal(c.token.split('.').length, 3, 'the cookie holds a JWT');
    const header = JSON.parse(Buffer.from(c.token.split('.')[0], 'base64url').toString());
    assert.equal(header.alg, 'HS256');
    const claims = claimsOf(c.token);
    assert.equal(claims.sub, res.body.id);
    assert.equal(claims.role, 'standard');
    assert.equal(typeof claims.jti, 'string');
    const days = (claims.exp - claims.iat) / 86_400;
    assert.equal(days, 7);
    assert.doesNotThrow(() => jwt.verify(c.token, server.secrets.jwtSecret, { algorithms: ['HS256'] }));

    assert.equal((await me(c)).email, email);
  });

  test('refuses an email that is already taken, ignoring case and spaces', async () => {
    const first = await newUser();
    const again = await client().post('/api/auth/signup', {
      email: `  ${first.email.toUpperCase()} `, password: randomPassword(),
    });
    assert.equal(again.status, 409);
  });

  test('refuses the reserved admin email', async () => {
    const res = await client().post('/api/auth/signup', {
      email: server.secrets.adminEmail, password: randomPassword(),
    });
    assert.equal(res.status, 409);
  });
});

describe('sign-in', () => {
  test('accepts the right password and rejects everything else the same way', async () => {
    const user = await newUser();

    const ok = await client().post('/api/auth/login', { email: user.email, password: user.password });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.id, user.id);

    const wrongPassword = await client().post('/api/auth/login', { email: user.email, password: randomPassword() });
    const unknownEmail = await client().post('/api/auth/login', { email: randomEmail(), password: user.password });
    const malformed = await client().post('/api/auth/login', { email: user.email });
    for (const res of [wrongPassword, unknownEmail, malformed]) {
      assert.equal(res.status, 401);
      // One message for all three: the reply must not reveal which emails exist.
      assert.equal(res.body.error, wrongPassword.body.error);
    }
  });

  test('each sign-in is its own session', async () => {
    const laptop = await newUser();
    const phone = client();
    await phone.signIn(laptop.email, laptop.password);
    assert.notEqual(claimsOf(phone.token).jti, claimsOf(laptop.token).jti);

    assert.equal((await phone.post('/api/auth/logout')).status, 204);
    assert.equal((await laptop.get('/api/auth/me')).status, 200, 'signing out one device leaves the other signed in');
  });
});

describe('JWT verification', () => {
  test('requires a token', async () => {
    assert.equal((await client().get('/api/auth/me')).status, 401);
    assert.equal((await client().get('/api/videos')).status, 401);
  });

  test('rejects tokens that are malformed, tampered with, unsigned or signed with another key', async () => {
    const user = await newUser();
    const [header, payload, signature] = user.token.split('.');
    const claims = claimsOf(user.token);
    const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');

    const forged = {
      garbage: 'not-a-token',
      'changed signature': `${header}.${payload}.${signature.slice(0, -2)}${signature.endsWith('AA') ? 'BB' : 'AA'}`,
      // Same signature, but the payload now claims to be the admin.
      'changed payload': `${header}.${encode({ ...claims, sub: admin.id, role: 'admin' })}.${signature}`,
      'alg none': `${encode({ alg: 'none', typ: 'JWT' })}.${payload}.`,
      'another key': jwt.sign({ role: 'standard' }, 'x'.repeat(64), {
        algorithm: 'HS256', subject: claims.sub, jwtid: claims.jti, expiresIn: 3600,
      }),
    };
    for (const [name, token] of Object.entries(forged)) {
      assert.equal((await client().get('/api/auth/me', { token })).status, 401, name);
    }
    assert.equal((await user.get('/api/auth/me')).status, 200, 'the real token still works');
  });

  test('rejects an expired token even though its session still exists', async () => {
    const user = await newUser();
    const { sub, jti } = claimsOf(user.token);
    const expired = jwt.sign({ role: 'standard', exp: Math.floor(Date.now() / 1000) - 60 }, server.secrets.jwtSecret, {
      algorithm: 'HS256', subject: sub, jwtid: jti,
    });
    assert.equal((await client().get('/api/auth/me', { token: expired })).status, 401);
  });

  test('rejects a correctly signed token whose session does not exist', async () => {
    const user = await newUser();
    const orphan = jwt.sign({ role: 'admin' }, server.secrets.jwtSecret, {
      algorithm: 'HS256', subject: user.id, jwtid: 'never-issued', expiresIn: 3600,
    });
    assert.equal((await client().get('/api/auth/me', { token: orphan })).status, 401);
  });

  test("a token cannot be used with another account's session", async () => {
    const a = await newUser();
    const b = await newUser();
    const crossed = jwt.sign({ role: 'standard' }, server.secrets.jwtSecret, {
      algorithm: 'HS256', subject: a.id, jwtid: claimsOf(b.token).jti, expiresIn: 3600,
    });
    assert.equal((await client().get('/api/auth/me', { token: crossed })).status, 401);
  });
});

describe('sign-out and revocation', () => {
  test('signing out clears the cookie and revokes the token on the server', async () => {
    const user = await newUser();
    const stolen = user.token;
    assert.equal((await client().get('/api/auth/me', { token: stolen })).status, 200);

    const res = await user.post('/api/auth/logout');
    assert.equal(res.status, 204);
    assert.equal(user.token, null, 'the cookie is cleared');

    // The copy is still inside its 7 days and correctly signed. It must not work.
    assert.equal((await client().get('/api/auth/me', { token: stolen })).status, 401);
    assert.equal((await client().get('/api/videos', { token: stolen })).status, 401);
  });

  test('signing out without a session is harmless', async () => {
    assert.equal((await client().post('/api/auth/logout')).status, 204);
  });

  test('signing in again after signing out works', async () => {
    const user = await newUser();
    await user.post('/api/auth/logout');
    await user.signIn(user.email, user.password);
    assert.equal((await user.get('/api/auth/me')).status, 200);
  });
});

describe('roles', () => {
  test('the admin from the environment exists, with no video limit', async () => {
    const account = await me(admin);
    assert.equal(account.role, 'admin');
    assert.equal(account.videoLimit, null);
  });

  test('account management is closed to anonymous and standard users', async () => {
    const user = await newUser();
    const other = await newUser();

    assert.equal((await client().get('/api/auth/users')).status, 401);
    assert.equal((await client().patch(`/api/auth/users/${other.id}`, { role: 'premium' })).status, 401);
    assert.equal((await user.get('/api/auth/users')).status, 403);
    assert.equal((await user.patch(`/api/auth/users/${other.id}`, { role: 'premium' })).status, 403);
    assert.equal((await user.patch(`/api/auth/users/${user.id}`, { role: 'premium' })).status, 403, 'not even for themselves');
    assert.equal((await me(other)).role, 'standard');
  });

  test('a user cannot upgrade themselves', async () => {
    const user = await newUser();
    assert.equal((await user.post('/api/auth/upgrade')).status, 404);
    // The role claim in a token is not what the server trusts either.
    assert.equal((await me(user)).role, 'standard');
  });

  test('an admin lists accounts and changes a role, effective on the existing token', async () => {
    const user = await newUser();

    const list = await admin.get('/api/auth/users');
    assert.equal(list.status, 200);
    assert.ok(list.body.some((account) => account.id === user.id));
    assert.ok(!list.text.includes('passwordHash'));

    const promoted = await admin.patch(`/api/auth/users/${user.id}`, { role: 'premium' });
    assert.equal(promoted.status, 200);
    assert.equal(promoted.body.role, 'premium');

    // Same token, issued while the user was standard.
    assert.equal(claimsOf(user.token).role, 'standard');
    assert.deepEqual(
      (({ role, videoLimit }) => ({ role, videoLimit }))(await me(user)),
      { role: 'premium', videoLimit: 20 },
    );

    const demoted = await admin.patch(`/api/auth/users/${user.id}`, { role: 'standard' });
    assert.equal(demoted.body.role, 'standard');
    assert.equal((await me(user)).videoLimit, 3);
  });

  test('role changes are validated', async () => {
    const user = await newUser();
    const url = `/api/auth/users/${user.id}`;

    for (const body of [{ role: 'admin' }, { role: 'superuser' }, { role: '' }, {}, { role: ['premium'] }]) {
      assert.equal((await admin.patch(url, body)).status, 400, JSON.stringify(body));
    }
    assert.equal((await admin.patch('/api/auth/users/not-an-id', { role: 'premium' })).status, 400);
    assert.equal((await admin.patch(`/api/auth/users/${'0'.repeat(24)}`, { role: 'premium' })).status, 404);
    assert.equal((await admin.patch(`/api/auth/users/${admin.id}`, { role: 'standard' })).status, 404, 'an admin cannot be demoted');
    assert.equal((await me(user)).role, 'standard');
    assert.equal((await me(admin)).role, 'admin');
  });
});

describe('video limits', () => {
  test('a standard account gets 3 videos, then is refused', async () => {
    const user = await newUser();
    for (let n = 1; n <= 3; n += 1) {
      const video = await createVideo(user);
      assert.equal(video.account.videosUsed, n);
    }
    const fourth = await user.post('/api/videos', VIDEO);
    assert.equal(fourth.status, 409);
    assert.equal((await me(user)).videosUsed, 3);
    assert.equal((await user.get('/api/videos')).body.count, 3);
  });

  test('premium raises the limit to 20 and keeps previous usage', async () => {
    const user = await newUser();
    for (let n = 0; n < 3; n += 1) await createVideo(user);
    assert.equal((await user.post('/api/videos', VIDEO)).status, 409);

    await admin.patch(`/api/auth/users/${user.id}`, { role: 'premium' });
    for (let n = 4; n <= 20; n += 1) await createVideo(user);
    assert.equal((await user.post('/api/videos', VIDEO)).status, 409);
    assert.deepEqual(
      (({ videosUsed, videoLimit }) => ({ videosUsed, videoLimit }))(await me(user)),
      { videosUsed: 20, videoLimit: 20 },
    );
  });

  test('a demoted account over the standard limit is refused', async () => {
    const user = await newUser();
    await admin.patch(`/api/auth/users/${user.id}`, { role: 'premium' });
    for (let n = 0; n < 4; n += 1) await createVideo(user);
    await admin.patch(`/api/auth/users/${user.id}`, { role: 'standard' });
    assert.equal((await user.post('/api/videos', VIDEO)).status, 409);
  });

  test('an admin has no limit', async () => {
    const before = (await me(admin)).videosUsed;
    for (let n = 0; n < 4; n += 1) await createVideo(admin);
    assert.equal((await me(admin)).videosUsed, before + 4);
  });

  test('stopping a queued video gives the credit back; deleting does not', async () => {
    const user = await newUser();
    const stopped = await createVideo(user);
    const deleted = await createVideo(user);
    assert.equal((await me(user)).videosUsed, 2);

    const cancel = await user.post(`/api/videos/${stopped.id}/cancel`);
    assert.equal(cancel.status, 200);
    assert.equal(cancel.body.status, 'cancelled');
    assert.equal((await me(user)).videosUsed, 1);

    assert.equal((await user.post(`/api/videos/${stopped.id}/cancel`)).status, 409, 'already stopped');
    assert.equal((await me(user)).videosUsed, 1, 'no second refund');

    assert.equal((await user.delete(`/api/videos/${deleted.id}`)).status, 204);
    assert.equal((await me(user)).videosUsed, 1);
  });

  test('simultaneous requests cannot overspend the limit', async () => {
    const user = await newUser();
    const results = await Promise.all(Array.from({ length: 8 }, () => user.post('/api/videos', VIDEO)));
    const statuses = results.map((res) => res.status).sort();
    assert.deepEqual(statuses, [202, 202, 202, 409, 409, 409, 409, 409]);
    assert.equal((await me(user)).videosUsed, 3);
  });
});

describe('creating a video: validation', () => {
  test('invalid requests are refused and cost no credit', async () => {
    const user = await newUser();
    const cases = {
      'no body': undefined,
      'no prompt': {},
      'short prompt': { prompt: 'hi' },
      'blank prompt': { prompt: '      ' },
      'prompt is not text': { prompt: { $ne: null } },
      'prompt too long': { prompt: 'x'.repeat(2001) },
      'array format': { ...VIDEO, format: ['9:16'] },
      'unknown language': { ...VIDEO, language: 'xx' },
      'bad caption flag': { ...VIDEO, subtitles: 'no' },
      'non-numeric duration': { ...VIDEO, targetSeconds: [15] },
      'inherited style': { ...VIDEO, style: 'constructor' },
      'unknown format': { ...VIDEO, format: '4:3' },
      'unknown style': { ...VIDEO, style: 'oil-painting' },
      'too short': { ...VIDEO, targetSeconds: 5 },
      'too long': { ...VIDEO, targetSeconds: 181 },
      'length is not a number': { ...VIDEO, targetSeconds: 'soon' },
      'unknown voice': { ...VIDEO, voiceGender: 'robot' },
      'language is not text': { ...VIDEO, language: 42 },
      'unknown image provider': { ...VIDEO, imageProvider: 'dall-e' },
    };
    for (const [name, body] of Object.entries(cases)) {
      const res = await user.post('/api/videos', body);
      assert.equal(res.status, 400, `${name}: ${res.text}`);
      assert.equal(typeof res.body.error, 'string', name);
    }

    const malformed = await user.request('POST', '/api/videos', { rawBody: '{"prompt": "why cats' });
    assert.equal(malformed.status, 400);
    assert.equal(typeof malformed.body.error, 'string');

    assert.equal((await me(user)).videosUsed, 0);
    assert.equal((await user.get('/api/videos')).body.count, 0);
  });

  test('a valid request is queued with defaults filled in', async () => {
    const user = await newUser();
    const video = await createVideo(user, { prompt: '  why cats purr  ' });
    assert.equal(video.prompt, 'why cats purr');
    assert.equal(video.status, 'queued');
    assert.deepEqual(
      (({ format, style, targetSeconds, language, subtitles, voiceGender }) => (
        { format, style, targetSeconds, language, subtitles, voiceGender }))(video),
      { format: '9:16', style: 'realistic', targetSeconds: 45, language: 'en', subtitles: true, voiceGender: 'female' },
    );
  });

  test('every option is stored as sent', async () => {
    const user = await newUser();
    const sent = {
      prompt: 'how the Sahara was once green', format: '16:9', style: 'stickman',
      targetSeconds: 60, language: 'fr', subtitles: false, voiceGender: 'male', imageProvider: 'mock',
    };
    const video = await createVideo(user, sent);
    for (const [key, value] of Object.entries(sent)) assert.equal(video[key], value, key);
  });
});

describe('video CRUD', () => {
  test('create, read, list, rename, delete', async () => {
    const user = await newUser();

    // Create
    const created = await createVideo(user);
    assert.match(created.id, /^[0-9a-f]{24}$/);

    // Read one
    const read = await user.get(`/api/videos/${created.id}`);
    assert.equal(read.status, 200);
    assert.equal(read.body.id, created.id);
    assert.equal(read.body.prompt, VIDEO.prompt);

    // List, newest first
    const second = await createVideo(user, { prompt: 'how volcanoes erupt' });
    const list = await user.get('/api/videos');
    assert.equal(list.status, 200);
    assert.deepEqual(list.body.videos.map((v) => v.id), [second.id, created.id]);

    assert.equal(list.body.videos[0].prompt, second.prompt);
    assert.ok(!('scenes' in list.body.videos[0]) && !('log' in list.body.videos[0]));

    // Update: only once the video is finished
    await user.post(`/api/videos/${created.id}/cancel`);
    const renamed = await user.patch(`/api/videos/${created.id}`, { title: '  Cats, explained  ' });
    assert.equal(renamed.status, 200);
    assert.equal(renamed.body.title, 'Cats, explained');
    assert.equal((await user.get(`/api/videos/${created.id}`)).body.title, 'Cats, explained');
    assert.equal(renamed.body.prompt, VIDEO.prompt, 'nothing else changed');
    assert.equal(renamed.body.status, 'cancelled');

    // Delete
    assert.equal((await user.delete(`/api/videos/${created.id}`)).status, 204);
    assert.equal((await user.get(`/api/videos/${created.id}`)).status, 404);
    assert.equal((await user.delete(`/api/videos/${created.id}`)).status, 404);
    assert.deepEqual((await user.get('/api/videos')).body.videos.map((v) => v.id), [second.id]);
  });

  test('ids are validated on every route', async () => {
    const user = await newUser();
    const missing = '0'.repeat(24);
    const routes = [
      ['GET', ''], ['PATCH', ''], ['DELETE', ''], ['POST', '/retry'], ['POST', '/cancel'],
    ];
    for (const [method, suffix] of routes) {
      const body = method === 'PATCH' ? { title: 'x' } : undefined;
      const malformed = await user.request(method, `/api/videos/not-an-id${suffix}`, { body });
      assert.equal(malformed.status, 400, `${method} ${suffix} malformed`);
      const unknown = await user.request(method, `/api/videos/${missing}${suffix}`, { body });
      assert.equal(unknown.status, 404, `${method} ${suffix} unknown`);
    }
  });

  test('renaming is validated', async () => {
    const user = await newUser();
    const video = await createVideo(user);
    const url = `/api/videos/${video.id}`;

    const queued = await user.patch(url, { title: 'Too early' });
    assert.equal(queued.status, 409, 'not while it is still being generated');

    await setStatus(video.id, 'done');
    const cases = {
      'no body': undefined,
      'no title': {},
      'empty title': { title: '' },
      'blank title': { title: '    ' },
      'title is not text': { title: 42 },
      'title too long': { title: 'x'.repeat(121) },
      'another field': { title: 'Fine', status: 'queued' },
      'only another field': { prompt: 'rewritten' },
      'an array': [{ title: 'Fine' }],
    };
    for (const [name, body] of Object.entries(cases)) {
      assert.equal((await user.patch(url, body)).status, 400, name);
    }
    const after = (await user.get(url)).body;
    assert.equal(after.title, '');
    assert.equal(after.status, 'done');
    assert.equal(after.prompt, VIDEO.prompt);

    assert.equal((await user.patch(url, { title: 'x'.repeat(120) })).status, 200);
  });

  test('the list limit accepts 1 to 100 and ignores anything else', async () => {
    const user = await newUser();
    for (let n = 0; n < 3; n += 1) await createVideo(user);

    assert.equal((await user.get('/api/videos?limit=2')).body.count, 2);
    for (const limit of ['abc', '-1', '0', '1.5', '']) {
      const res = await user.get(`/api/videos?limit=${limit}`);
      assert.equal(res.status, 200, `limit=${limit}`);
      assert.equal(res.body.count, 3, `limit=${limit}`);
    }
    assert.equal((await user.get('/api/videos?limit=5000')).status, 200);
  });

  test('only a failed video can be retried, and a retry costs no credit', async () => {
    const user = await newUser();
    const video = await createVideo(user);
    const url = `/api/videos/${video.id}/retry`;

    assert.equal((await user.post(url)).status, 409, 'queued');
    await setStatus(video.id, 'done');
    assert.equal((await user.post(url)).status, 409, 'done');

    await setStatus(video.id, 'failed');
    const retried = await user.post(url);
    assert.equal(retried.status, 202);
    assert.equal(retried.body.status, 'queued');
    assert.equal(retried.body.error, null);
    assert.equal((await me(user)).videosUsed, 1);
  });

  test('two tabs cannot retry a failed job twice', async () => {
    const user = await newUser();
    const video = await createVideo(user);
    await setStatus(video.id, 'failed');
    const retry = () => user.post(`/api/videos/${video.id}/retry`);
    const results = await Promise.all([retry(), retry()]);
    assert.deepEqual(results.map(result => result.status).sort(), [202, 409]);
    assert.equal((await me(user)).videosUsed, 1);
  });

  test('a video cannot be deleted while it is rendering', async () => {
    const user = await newUser();
    const video = await createVideo(user);
    const url = `/api/videos/${video.id}`;

    for (const status of ['scripting', 'imaging', 'voicing', 'assembling']) {
      await setStatus(video.id, status);
      assert.equal((await user.delete(url)).status, 409, status);
    }
    assert.equal((await user.get(url)).status, 200, 'still there');

    // Stopping it is the way out: the request is recorded for the worker.
    const stop = await user.post(`${url}/cancel`);
    assert.equal(stop.status, 202);
    assert.equal(stop.body.cancelRequested, true);

    await setStatus(video.id, 'cancelled');
    assert.equal((await user.delete(url)).status, 204);
  });
});

describe('ownership', () => {
  test("a user cannot see or change another user's video", async () => {
    const owner = await newUser();
    const intruder = await newUser();
    const video = await createVideo(owner);
    await setStatus(video.id, 'failed');
    const url = `/api/videos/${video.id}`;

    assert.equal((await intruder.get('/api/videos')).body.count, 0);
    assert.equal((await intruder.get(url)).status, 404);
    assert.equal((await intruder.patch(url, { title: 'Mine now' })).status, 404);
    assert.equal((await intruder.post(`${url}/retry`)).status, 404);
    assert.equal((await intruder.post(`${url}/cancel`)).status, 404);
    assert.equal((await intruder.delete(url)).status, 404);

    // 404, not 403: the reply does not confirm that the id exists.
    const untouched = await owner.get(url);
    assert.equal(untouched.status, 200);
    assert.equal(untouched.body.title, '');
    assert.equal(untouched.body.status, 'failed');
    assert.equal((await me(owner)).videosUsed, 1);
  });

  test('an anonymous caller reaches no video route', async () => {
    const owner = await newUser();
    const video = await createVideo(owner);
    const anonymous = client();
    const url = `/api/videos/${video.id}`;

    assert.equal((await anonymous.post('/api/videos', VIDEO)).status, 401);
    assert.equal((await anonymous.get('/api/videos')).status, 401);
    assert.equal((await anonymous.get(url)).status, 401);
    assert.equal((await anonymous.patch(url, { title: 'x' })).status, 401);
    assert.equal((await anonymous.delete(url)).status, 401);
    assert.equal((await anonymous.post(`${url}/cancel`)).status, 401);
    assert.equal((await anonymous.post(`${url}/retry`)).status, 401);
  });

  test("an admin can see and manage any user's video", async () => {
    const owner = await newUser();
    const video = await createVideo(owner);
    const url = `/api/videos/${video.id}`;

    assert.ok((await admin.get('/api/videos?limit=100')).body.videos.some((v) => v.id === video.id));
    assert.equal((await admin.get(url)).status, 200);

    // An admin stopping a user's video refunds the user, not the admin.
    const adminUsed = (await me(admin)).videosUsed;
    assert.equal((await admin.post(`${url}/cancel`)).status, 200);
    assert.equal((await me(owner)).videosUsed, 0);
    assert.equal((await me(admin)).videosUsed, adminUsed);

    assert.equal((await admin.patch(url, { title: 'Renamed by admin' })).status, 200);
    assert.equal((await owner.get(url)).body.title, 'Renamed by admin');
    assert.equal((await admin.delete(url)).status, 204);
    assert.equal((await owner.get(url)).status, 404);
  });

  test('media files are private too', async () => {
    assert.equal((await client().get('/media/videos/anything.mp4')).status, 401);
    const user = await newUser();
    assert.equal((await user.get('/media/videos/anything.mp4')).status, 404);
    assert.equal((await user.get('/media/secrets/anything.mp4')).status, 404);
    assert.equal((await user.get('/media/videos/..%2F..%2F.env')).status, 404);
  });
});

describe('HTTP surface', () => {
  test('health and meta are public and report mock providers only', async () => {
    const health = await client().get('/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.body.mongo, 'connected');

    const meta = await client().get('/api/meta');
    assert.equal(meta.status, 200);
    assert.deepEqual(meta.body.chains, { script: ['mock'], image: ['mock'], voice: ['mock'] });
    assert.deepEqual(meta.body.formats.map((f) => f.key).sort(), ['16:9', '9:16']);
  });

  test('state-changing requests from another origin are refused', async () => {
    const user = await newUser();
    const evil = { headers: { origin: 'https://evil.example' } };

    assert.equal((await user.post('/api/videos', VIDEO, evil)).status, 403);
    assert.equal((await user.post('/api/auth/logout', undefined, evil)).status, 403);
    assert.equal((await user.get('/api/auth/me')).status, 200, 'still signed in');
    assert.equal((await me(user)).videosUsed, 0);

    const own = await user.post('/api/videos', VIDEO, { headers: { origin: ALLOWED_ORIGIN } });
    assert.equal(own.status, 202);
  });

  test('unknown routes answer 404 as JSON', async () => {
    const res = await client().get('/api/nope');
    assert.equal(res.status, 404);
    assert.equal(typeof res.body.error, 'string');
  });

  test('account responses are not cacheable', async () => {
    const user = await newUser();
    assert.equal((await user.get('/api/auth/me')).headers.get('cache-control'), 'no-store');
    assert.equal((await user.get('/api/videos')).headers.get('cache-control'), 'no-store');
  });
});
