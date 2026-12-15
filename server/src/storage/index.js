import fs from 'node:fs/promises';
import path from 'node:path';
import { env } from '../config/env.js';
import * as gridfs from './gridfs.js';

/**
 * Thin storage seam. Everything in the pipeline goes through this.
 *
 * Two drivers, chosen by STORAGE_DRIVER:
 *
 *   local   files live in STORAGE_LOCAL_DIR and are served from there.
 *   gridfs  files live in MongoDB (GridFS), beside the video records.
 *
 * Under gridfs the local folder is still used, but only as a workbench:
 * ffmpeg can only read and write real files, so a render builds its
 * pieces on disk, each one is copied to the database as soon as it
 * exists (publish), and the local copies are deleted when the job ends
 * (releaseLocal). Nothing a user can see is ever served from that disk,
 * so it may be wiped at any time, and every server sharing the database
 * shows the same media.
 *
 * Another driver (an object store such as S3) needs the same four calls
 * gridfs.js has: upload, remove, open, check.
 */

export const DRIVERS = ['local', 'gridfs'];
export const driver = env.storage.driver;
const remote = driver === 'gridfs';

const LOCAL_ROOT = env.storage.localDir;

export const BUCKETS = ['images', 'audio', 'videos', 'tmp'];

export async function ensureStorage() {
  for (const b of BUCKETS) {
    await fs.mkdir(path.join(LOCAL_ROOT, b), { recursive: true });
  }
}

/**
 * Is the configured driver usable? Run once at startup, after the
 * database connection has been attempted.
 * Returns { ok, fatal, message }. `fatal` is a mistake in the settings
 * that no amount of waiting fixes.
 */
export async function checkStorage() {
  if (!DRIVERS.includes(driver)) {
    return { ok: false, fatal: true, message: `STORAGE_DRIVER="${driver}" is not one of: ${DRIVERS.join(', ')}` };
  }
  if (!remote) return { ok: true, message: `local disk at ${LOCAL_ROOT}` };

  const problem = gridfs.check();
  if (problem) return { ok: false, fatal: false, message: `cannot store media in MongoDB: ${problem}` };
  const used = await gridfs.usedMb();
  return { ok: true, message: `MongoDB GridFS${used ? ` (${used.files} files, ${used.mb.toFixed(1)} MB used)` : ''}` };
}

/** Absolute path on disk for a (bucket, filename) pair. */
export function resolvePath(bucket, filename) {
  return path.join(LOCAL_ROOT, bucket, filename);
}

/** Store a key as "bucket/filename" in Mongo — never an absolute path. */
export function toKey(bucket, filename) {
  return `${bucket}/${filename}`;
}

export function keyToPath(key) {
  if (!key) return null;
  return path.join(LOCAL_ROOT, key);
}

/** URL the browser can fetch: always this server, which checks who is asking. */
export function publicUrl(key) {
  if (!key) return null;
  return `/media/${key.split(path.sep).join('/')}`;
}

export async function writeBuffer(bucket, filename, buffer) {
  const abs = resolvePath(bucket, filename);
  await fs.mkdir(path.dirname(abs), { recursive: true });
  await fs.writeFile(abs, buffer);
  return toKey(bucket, filename);
}

/**
 * Make a file the pipeline has just written durable and visible.
 * Call it once the file is complete and before saving its key on the
 * video, so the page never shows an address that is not there yet.
 * `owner` is the account the video belongs to.
 */
export async function publish(key, owner) {
  if (!key || !remote) return key;
  await gridfs.upload(key, owner, keyToPath(key));
  return key;
}

/** Drop the workbench copies of published files. Does nothing on local disk, where they are the only copy. */
export async function releaseLocal(keys) {
  if (!remote) return;
  for (const key of keys) {
    if (key) await fs.unlink(keyToPath(key)).catch(() => { /* never written, or already gone */ });
  }
}

/** Size of a file that is still on the workbench (a finished render, before it is released). */
export async function statSize(key) {
  try {
    const s = await fs.stat(keyToPath(key));
    return s.size;
  } catch {
    return null;
  }
}

/** Delete a stored file for good, wherever it lives. */
export async function remove(key, owner) {
  if (!key) return;
  await fs.unlink(keyToPath(key)).catch(() => { /* already gone */ });
  if (remote) await gridfs.remove(key, owner);
}

/**
 * Where the media route should get a file from.
 *   { local: <folder> }                 send it from disk
 *   { status, headers, body }           relay this reply from the store
 */
export async function openMedia(key, owner, request) {
  if (!remote) return { local: LOCAL_ROOT };
  return gridfs.open(key, owner, request);
}

export const LOCAL_MEDIA_ROOT = LOCAL_ROOT;
