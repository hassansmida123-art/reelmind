import fs from 'node:fs/promises';
import path from 'node:path';
import { env } from '../config/env.js';

/**
 * Thin storage seam. Everything in the pipeline goes through this, so
 * swapping local disk for Cloudflare R2 / S3 later means adding one
 * driver here instead of touching the pipeline.
 */

const LOCAL_ROOT = env.storage.localDir;

export const BUCKETS = ['images', 'audio', 'videos', 'tmp'];

export async function ensureStorage() {
  for (const b of BUCKETS) {
    await fs.mkdir(path.join(LOCAL_ROOT, b), { recursive: true });
  }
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

/** URL the browser can fetch. Becomes an R2/CDN URL under a different driver. */
export function publicUrl(key) {
  if (!key) return null;
  return `${env.publicBaseUrl}/media/${key.split(path.sep).join('/')}`;
}

export async function writeBuffer(bucket, filename, buffer) {
  const abs = resolvePath(bucket, filename);
  await fs.mkdir(path.dirname(abs), { recursive: true });
  await fs.writeFile(abs, buffer);
  return toKey(bucket, filename);
}

export async function statSize(key) {
  try {
    const s = await fs.stat(keyToPath(key));
    return s.size;
  } catch {
    return null;
  }
}

export async function remove(key) {
  try {
    await fs.unlink(keyToPath(key));
  } catch {
    /* already gone */
  }
}

export const LOCAL_MEDIA_ROOT = LOCAL_ROOT;
