/**
 * STORAGE_DRIVER=r2: one real render with the files kept in an object
 * store instead of on the server's disk. The store is a local stand-in
 * (fakeS3.js); the driver and the AWS client are the real ones.
 *
 * Needs FFmpeg, like render.test.js; skipped without it.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Client, sleep, startServer } from './helpers.js';
import { startFakeS3 } from './fakeS3.js';

let store;
let server;
let hasFfmpeg = false;

before(async () => {
  store = await startFakeS3();
  server = await startServer({ worker: true, extraEnv: store.env });
  const meta = await new Client(server.base).get('/api/meta');
  hasFfmpeg = Boolean(meta.body.toolchain.ffmpeg && meta.body.toolchain.ffprobe);
  assert.equal(meta.body.storage, 'r2');
});

after(async () => {
  await server?.stop();
  await store?.stop();
});

/** Files left in the server's own media folders. */
async function filesOnDisk() {
  const found = [];
  for (const folder of ['images', 'audio', 'videos', 'tmp']) {
    const names = await fs.readdir(path.join(server.storageDir, folder), { recursive: true }).catch(() => []);
    found.push(...names.filter((name) => name !== '.gitkeep').map((name) => `${folder}/${name}`));
  }
  return found;
}

async function render(client, prompt) {
  const created = await client.post('/api/videos', { prompt, targetSeconds: 10 });
  assert.equal(created.status, 202, created.text);
  for (;;) {
    const video = (await client.get(`/api/videos/${created.body.id}`)).body;
    if (['done', 'failed', 'cancelled'].includes(video.status)) return video;
    await sleep(500);
  }
}

const media = (client, url, headers = {}) => fetch(`${server.base}${url}`, {
  headers: { cookie: `reelmind_session=${client.token}`, ...headers },
});

test('the server checks the bucket when it starts', () => {
  assert.match(server.output(), /storage ready: Cloudflare R2 bucket "reelmind-test"/);
  assert.ok(store.requests.includes('HEAD (bucket)'));
});

test('a render is stored in the bucket under its owner, served from there, and removed on delete', { timeout: 240_000 }, async (t) => {
  if (!hasFfmpeg) return t.skip('ffmpeg/ffprobe not found');

  const owner = new Client(server.base);
  await owner.signUp();
  const video = await render(owner, 'why cats purr');
  assert.equal(video.status, 'done', `render failed: ${video.error}\n${server.output().slice(-1500)}`);

  // Every address the page is given has an object behind it, filed under the owner.
  const urls = [video.videoUrl, video.thumbnailUrl, ...video.scenes.flatMap((s) => [s.imageUrl, s.audioUrl])];
  assert.ok(urls.every(Boolean), 'every file has an address');
  const names = urls.map((url) => `users/${owner.id}/${url.replace(/^\/media\//, '')}`);
  for (const name of names) assert.ok(store.objects.has(name), `${name} is in the bucket`);
  assert.deepEqual([...store.objects.keys()].filter((name) => !name.startsWith(`users/${owner.id}/`)), []);
  assert.equal(store.objects.get(names[0]).type, 'video/mp4');

  // Nothing is left on the server: the working copies went when the job ended.
  for (let i = 0; i < 20 && (await filesOnDisk()).length > 0; i += 1) await sleep(250);
  assert.deepEqual(await filesOnDisk(), []);

  // The whole file, byte for byte what was stored.
  const stored = store.objects.get(names[0]).body;
  const whole = await media(owner, video.videoUrl);
  assert.equal(whole.status, 200);
  assert.match(whole.headers.get('content-type'), /video\/mp4/);
  assert.equal(whole.headers.get('accept-ranges'), 'bytes');
  assert.equal(Number(whole.headers.get('content-length')), stored.length);
  assert.ok(Buffer.from(await whole.arrayBuffer()).equals(stored));
  assert.equal(video.sizeBytes, stored.length);

  // A player seeks with byte ranges.
  const part = await media(owner, video.videoUrl, { range: 'bytes=100-199' });
  assert.equal(part.status, 206);
  assert.equal(part.headers.get('content-range'), `bytes 100-199/${stored.length}`);
  assert.ok(Buffer.from(await part.arrayBuffer()).equals(stored.subarray(100, 200)));
  const tail = await media(owner, video.videoUrl, { range: 'bytes=-50' });
  assert.equal(tail.status, 206);
  assert.ok(Buffer.from(await tail.arrayBuffer()).equals(stored.subarray(stored.length - 50)));
  assert.equal((await media(owner, video.videoUrl, { range: `bytes=${stored.length + 10}-` })).status, 416);
  // A malformed range is ignored rather than passed on.
  assert.equal((await media(owner, video.videoUrl, { range: 'bytes=abc' })).status, 200);

  // Unchanged since last time: no body sent again.
  const again = await media(owner, video.thumbnailUrl, { 'if-none-match': whole.headers.get('etag') });
  assert.equal(again.status, 200, 'a different file has a different tag');
  const thumb = await media(owner, video.thumbnailUrl);
  assert.equal((await media(owner, video.thumbnailUrl, { 'if-none-match': thumb.headers.get('etag') })).status, 304);

  // Still private: signed out, or signed in as someone else.
  assert.equal((await fetch(`${server.base}${video.videoUrl}`)).status, 401);
  const stranger = new Client(server.base);
  await stranger.signUp();
  assert.equal((await media(stranger, video.videoUrl)).status, 404);

  // An admin sees it, read from the owner's folder, not the admin's.
  const admin = new Client(server.base);
  await admin.signIn(server.secrets.adminEmail, server.secrets.adminPassword);
  assert.equal((await media(admin, video.videoUrl)).status, 200);

  // A record whose object has gone missing is a 404, not a crash.
  store.objects.delete(names[2]);
  assert.equal((await media(owner, urls[2])).status, 404);

  // Deleting the video empties its part of the bucket.
  assert.equal((await owner.delete(`/api/videos/${video.id}`)).status, 204);
  assert.deepEqual([...store.objects.keys()], []);
  assert.equal((await media(owner, video.videoUrl)).status, 404);
});

test('a render fails with a clear reason when the bucket refuses the upload', { timeout: 240_000 }, async (t) => {
  if (!hasFfmpeg) return t.skip('ffmpeg/ffprobe not found');

  // Same store, wrong key: every request is refused.
  const refused = await startServer({ worker: true, extraEnv: { ...store.env, R2_ACCESS_KEY_ID: 'wrong-key' } });
  try {
    assert.match(refused.output(), /storage: cannot use the R2 bucket: the access key was refused/);
    const user = new Client(refused.base);
    await user.signUp();
    const created = await user.post('/api/videos', { prompt: 'why cats purr', targetSeconds: 10 });
    let video;
    for (;;) {
      video = (await user.get(`/api/videos/${created.body.id}`)).body;
      if (['done', 'failed', 'cancelled'].includes(video.status)) break;
      await sleep(500);
    }
    assert.equal(video.status, 'failed');
    assert.match(video.error, /could not store images\/.+ in R2/);
  } finally {
    await refused.stop();
  }
});

test('the server refuses to start with r2 chosen and settings missing', async () => {
  await assert.rejects(
    startServer({ extraEnv: { STORAGE_DRIVER: 'r2', R2_BUCKET: 'somewhere' } }),
    /STORAGE_DRIVER=r2 needs R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY in \.env/,
  );
  await assert.rejects(
    startServer({ extraEnv: { STORAGE_DRIVER: 'dropbox' } }),
    /STORAGE_DRIVER="dropbox" is not one of: local, r2/,
  );
});
