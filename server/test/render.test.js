/**
 * End-to-end: one real render through the pipeline with the worker on and
 * every provider mocked, then the media it produced. Also the sign-in
 * rate limit, which needs a server running with the default limit.
 *
 * Needs FFmpeg with the drawtext filter (the mock image provider draws its
 * placeholder with it). The render test is skipped when FFmpeg is missing.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Client, randomEmail, randomPassword, sleep, startServer } from './helpers.js';

let server;
let hasFfmpeg = false;

before(async () => {
  server = await startServer({ worker: true, authAttemptsPerMinute: 10 });
  const meta = await new Client(server.base).get('/api/meta');
  hasFfmpeg = Boolean(meta.body.toolchain.ffmpeg && meta.body.toolchain.ffprobe);
});

after(async () => {
  await server?.stop();
});

test('a video renders with mock providers, is served only to its owner, and is removed on delete', { timeout: 240_000 }, async (t) => {
  if (!hasFfmpeg) return t.skip('ffmpeg/ffprobe not found');

  const owner = new Client(server.base);
  await owner.signUp();
  const created = await owner.post('/api/videos', { prompt: 'why cats purr', targetSeconds: 10 });
  assert.equal(created.status, 202, created.text);
  const url = `/api/videos/${created.body.id}`;

  // Watch the job the way the page does.
  const seen = new Set();
  let video;
  for (;;) {
    video = (await owner.get(url)).body;
    seen.add(video.status);
    if (['done', 'failed', 'cancelled'].includes(video.status)) break;
    await sleep(500);
  }
  assert.equal(video.status, 'done', `render failed: ${video.error}\n${server.output().slice(-1500)}`);
  assert.equal(video.progress, 100);
  assert.equal(video.scriptProvider, 'mock');
  assert.ok(video.scenes.length >= 1);
  for (const scene of video.scenes) {
    assert.equal(scene.imageProvider, 'mock');
    assert.equal(scene.voiceProvider, 'mock');
    assert.ok(scene.durationSec > 0);
  }
  assert.ok(video.title.length > 0);
  assert.ok(video.durationSec > 0);
  assert.ok(video.sizeBytes > 0);
  assert.match(video.videoUrl, /^\/media\/videos\/[\w-]+\.mp4$/);

  // The owner gets the file; nobody else does.
  const media = await fetch(`${server.base}${video.videoUrl}`, { headers: { cookie: `reelmind_session=${owner.token}` } });
  assert.equal(media.status, 200);
  assert.match(media.headers.get('content-type'), /video\/mp4/);
  const bytes = Buffer.from(await media.arrayBuffer());
  assert.equal(bytes.length, video.sizeBytes);
  assert.equal(bytes.subarray(4, 8).toString(), 'ftyp', 'an MP4 file');

  const stranger = new Client(server.base);
  await stranger.signUp();
  assert.equal((await stranger.get(video.videoUrl)).status, 404);
  assert.equal((await stranger.get(video.scenes[0].imageUrl)).status, 404);
  assert.equal((await new Client(server.base).get(video.videoUrl)).status, 401);

  // Rename the finished video, then delete it and its files.
  const renamed = await owner.patch(url, { title: 'Cats, explained' });
  assert.equal(renamed.status, 200);
  assert.equal(renamed.body.videoUrl, video.videoUrl);

  const files = [video.videoUrl, video.thumbnailUrl, ...video.scenes.flatMap((s) => [s.imageUrl, s.audioUrl])]
    .filter(Boolean)
    .map((mediaUrl) => path.join(server.storageDir, mediaUrl.replace(/^\/media\//, '')));
  assert.ok(files.length >= 3);
  for (const file of files) await fs.access(file);

  assert.equal((await owner.delete(url)).status, 204);
  for (const file of files) {
    await assert.rejects(fs.access(file), { code: 'ENOENT' }, `left behind: ${path.basename(file)}`);
  }
  assert.equal((await owner.get(video.videoUrl)).status, 404);
});

test('repeated sign-in attempts are rate limited', async () => {
  const c = new Client(server.base);
  const body = { email: randomEmail(), password: randomPassword() };
  const statuses = [];
  for (let n = 0; n < 12; n += 1) statuses.push((await c.post('/api/auth/login', body)).status);

  assert.ok(statuses.includes(429), `no 429 in ${statuses}`);
  assert.equal(statuses[0], 401);
  assert.equal(statuses.at(-1), 429);
  // The limit also covers sign-up, so it cannot be used to keep guessing.
  assert.equal((await c.post('/api/auth/signup', body)).status, 429);
});
