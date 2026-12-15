/**
 * STORAGE_DRIVER=gridfs: one real render with the files kept in MongoDB
 * instead of on the server's disk. Uses the same throwaway database as
 * every other test, so the stored files can be inspected directly.
 *
 * Needs FFmpeg, like render.test.js; skipped without it.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import mongoose from 'mongoose';
import { Client, sleep, startServer } from './helpers.js';

let server;
let hasFfmpeg = false;

before(async () => {
  server = await startServer({ worker: true, extraEnv: { STORAGE_DRIVER: 'gridfs' } });
  const meta = await new Client(server.base).get('/api/meta');
  hasFfmpeg = Boolean(meta.body.toolchain.ffmpeg && meta.body.toolchain.ffprobe);
  assert.equal(meta.body.storage, 'gridfs');
});

after(async () => {
  await server?.stop();
});

/** What the database holds: file name -> its entry in media.files. */
async function stored() {
  const files = await server.db.collection('media.files').find().toArray();
  return new Map(files.map((file) => [file.filename, file]));
}

/** The bytes of one stored file, put back together from its chunks. */
async function bytesOf(file) {
  const chunks = await server.db.collection('media.chunks').find({ files_id: file._id }).sort({ n: 1 }).toArray();
  return Buffer.concat(chunks.map((chunk) => chunk.data.buffer));
}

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

test('the server reports GridFS storage when it starts', () => {
  assert.match(server.output(), /storage ready: MongoDB GridFS \(0 files, 0\.0 MB used\)/);
});

test('a render is stored in the database under its owner, served from there, and removed on delete', { timeout: 240_000 }, async (t) => {
  if (!hasFfmpeg) return t.skip('ffmpeg/ffprobe not found');

  const owner = new Client(server.base);
  await owner.signUp();
  const video = await render(owner, 'why cats purr');
  assert.equal(video.status, 'done', `render failed: ${video.error}\n${server.output().slice(-1500)}`);

  // Every address the page is given has a file behind it, filed under the owner.
  const urls = [video.videoUrl, video.thumbnailUrl, ...video.scenes.flatMap((s) => [s.imageUrl, s.audioUrl])];
  assert.ok(urls.every(Boolean), 'every file has an address');
  const names = urls.map((url) => `users/${owner.id}/${url.replace(/^\/media\//, '')}`);
  let files = await stored();
  for (const name of names) assert.ok(files.has(name), `${name} is in the database`);
  assert.equal(files.size, new Set(names).size, 'nothing else was stored');
  for (const file of files.values()) assert.equal(file.metadata.owner, owner.id);
  assert.equal(files.get(names[0]).metadata.contentType, 'video/mp4');

  // Nothing is left on the server: the working copies went when the job ended.
  for (let i = 0; i < 20 && (await filesOnDisk()).length > 0; i += 1) await sleep(250);
  assert.deepEqual(await filesOnDisk(), []);

  // The whole file, byte for byte what was stored, and a playable MP4.
  const original = await bytesOf(files.get(names[0]));
  assert.ok(original.length > 20_000);
  assert.equal(original.subarray(4, 8).toString('latin1'), 'ftyp');
  const whole = await media(owner, video.videoUrl);
  assert.equal(whole.status, 200);
  assert.match(whole.headers.get('content-type'), /video\/mp4/);
  assert.equal(whole.headers.get('accept-ranges'), 'bytes');
  assert.equal(Number(whole.headers.get('content-length')), original.length);
  assert.ok(Buffer.from(await whole.arrayBuffer()).equals(original));
  assert.equal(video.sizeBytes, original.length);

  // A player seeks with byte ranges.
  const part = await media(owner, video.videoUrl, { range: 'bytes=100-199' });
  assert.equal(part.status, 206);
  assert.equal(part.headers.get('content-range'), `bytes 100-199/${original.length}`);
  assert.equal(part.headers.get('content-length'), '100');
  assert.ok(Buffer.from(await part.arrayBuffer()).equals(original.subarray(100, 200)));
  const tail = await media(owner, video.videoUrl, { range: 'bytes=-50' });
  assert.equal(tail.status, 206);
  assert.ok(Buffer.from(await tail.arrayBuffer()).equals(original.subarray(original.length - 50)));
  const open = await media(owner, video.videoUrl, { range: `bytes=${original.length - 10}-` });
  assert.ok(Buffer.from(await open.arrayBuffer()).equals(original.subarray(original.length - 10)));
  // Past the end of the file, and across the 255 kB chunk boundary.
  const past = await media(owner, video.videoUrl, { range: `bytes=${original.length + 10}-` });
  assert.equal(past.status, 416);
  assert.equal(past.headers.get('content-range'), `bytes */${original.length}`);
  if (original.length > 300_000) {
    const across = await media(owner, video.videoUrl, { range: 'bytes=261000-261999' });
    assert.ok(Buffer.from(await across.arrayBuffer()).equals(original.subarray(261000, 262000)));
  }
  // A malformed range is ignored.
  assert.equal((await media(owner, video.videoUrl, { range: 'bytes=abc' })).status, 200);

  // Unchanged since last time: no body sent again.
  const thumb = await media(owner, video.thumbnailUrl);
  assert.equal(thumb.status, 200);
  assert.match(thumb.headers.get('content-type'), /image\/jpeg/);
  assert.equal((await media(owner, video.thumbnailUrl, { 'if-none-match': thumb.headers.get('etag') })).status, 304);
  assert.equal((await media(owner, video.thumbnailUrl, { 'if-none-match': whole.headers.get('etag') })).status, 200);

  // Still private: signed out, or signed in as someone else.
  assert.equal((await fetch(`${server.base}${video.videoUrl}`)).status, 401);
  const stranger = new Client(server.base);
  await stranger.signUp();
  assert.equal((await media(stranger, video.videoUrl)).status, 404);

  // An admin sees it, read from the owner's files, not the admin's.
  const admin = new Client(server.base);
  await admin.signIn(server.secrets.adminEmail, server.secrets.adminPassword);
  assert.equal((await media(admin, video.videoUrl)).status, 200);

  // A second user's render is kept apart and survives the first one's delete.
  const other = await render(stranger, 'when the Sahara was green');
  assert.equal(other.status, 'done', other.error);

  // Deleting the video removes its files and their chunks, and nobody else's.
  assert.equal((await owner.delete(`/api/videos/${video.id}`)).status, 204);
  files = await stored();
  assert.deepEqual([...files.keys()].filter((name) => name.startsWith(`users/${owner.id}/`)), []);
  assert.ok(files.size > 0 && [...files.keys()].every((name) => name.startsWith(`users/${stranger.id}/`)));
  const ids = [...files.values()].map((file) => file._id);
  assert.equal(await server.db.collection('media.chunks').countDocuments({ files_id: { $nin: ids } }), 0, 'no orphaned chunks');
  assert.equal((await media(owner, video.videoUrl)).status, 404);
  assert.equal((await media(stranger, other.videoUrl)).status, 200);

  // A record whose file has gone missing is a 404, not a crash.
  await server.db.collection('media.files').deleteOne({ filename: `users/${stranger.id}/${other.thumbnailUrl.replace(/^\/media\//, '')}` });
  assert.equal((await media(stranger, other.thumbnailUrl)).status, 404);
});

test('rendering the same video again replaces its files instead of piling them up', { timeout: 240_000 }, async (t) => {
  if (!hasFfmpeg) return t.skip('ffmpeg/ffprobe not found');

  const user = new Client(server.base);
  await user.signUp();
  const first = await render(user, 'why the sky is blue');
  assert.equal(first.status, 'done', first.error);
  // Straight from the collection: two files may share a name, which is the thing being checked.
  const mine = () => server.db.collection('media.files').find({ 'metadata.owner': user.id }).toArray();
  const before = await mine();

  // Put the finished video back in the queue, as a retry after a failure would.
  const updated = await server.db.collection('videos').updateOne(
    { _id: new mongoose.Types.ObjectId(first.id) },
    { $set: { status: 'queued', attempts: 0, progress: 0 } },
  );
  assert.equal(updated.modifiedCount, 1);
  let again;
  for (;;) {
    again = (await user.get(`/api/videos/${first.id}`)).body;
    if (again.status === 'done' && again.progress === 100 && (await mine()).some((file) => !before.some((old) => String(old._id) === String(file._id)))) break;
    if (['failed', 'cancelled'].includes(again.status)) break;
    await sleep(500);
  }
  assert.equal(again.status, 'done', again.error);

  const after = await mine();
  assert.equal(after.length, before.length, 'one stored file per name');
  assert.equal(new Set(after.map((file) => file.filename)).size, after.length);
});

test('the server refuses to start with an unknown storage driver', async () => {
  await assert.rejects(
    startServer({ extraEnv: { STORAGE_DRIVER: 'dropbox' } }),
    /STORAGE_DRIVER="dropbox" is not one of: local, gridfs/,
  );
});
