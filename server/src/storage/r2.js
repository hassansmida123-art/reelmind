import fs from 'node:fs/promises';
import {
  DeleteObjectCommand, GetObjectCommand, HeadBucketCommand, PutObjectCommand, S3Client,
} from '@aws-sdk/client-s3';
import { env } from '../config/env.js';

/**
 * Cloudflare R2, through its S3-compatible API.
 *
 * The bucket stays private. Nothing here hands out a public address: the
 * browser still asks this server for /media/..., which checks who is
 * asking and then streams the object.
 */

const TYPES = {
  mp4: 'video/mp4', webm: 'video/webm',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp',
  mp3: 'audio/mpeg', wav: 'audio/wav', aiff: 'audio/aiff', m4a: 'audio/mp4', ogg: 'audio/ogg',
};
const contentType = (key) => TYPES[key.split('.').pop().toLowerCase()] ?? 'application/octet-stream';

let client;
function s3() {
  const { accountId, accessKeyId, secretAccessKey, endpoint } = env.storage.r2;
  client ??= new S3Client({
    region: 'auto',
    endpoint: endpoint || `https://${accountId}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId, secretAccessKey },
    // Bucket in the path, not the host name: works for R2 and for any
    // S3-compatible stand-in on localhost.
    forcePathStyle: true,
    // Newer SDKs add a CRC32 trailer to every upload by default. R2 does
    // not need it, and not every S3-compatible store accepts it.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  });
  return client;
}

/**
 * Each account's files sit under its own prefix, so one user's media can
 * be listed, counted or removed in the bucket without touching another's.
 */
export const objectName = (key, owner) => `users/${owner}/${key}`;

const status = (err) => err?.$metadata?.httpStatusCode;

/** Settings that are missing, by the name they have in .env. */
export function missingSettings() {
  const { accountId, accessKeyId, secretAccessKey, bucket, endpoint } = env.storage.r2;
  return [
    !accountId && !endpoint && 'R2_ACCOUNT_ID',
    !accessKeyId && 'R2_ACCESS_KEY_ID',
    !secretAccessKey && 'R2_SECRET_ACCESS_KEY',
    !bucket && 'R2_BUCKET',
  ].filter(Boolean);
}

/** Can we reach the bucket with these credentials? Returns a reason when not. */
export async function check() {
  try {
    await s3().send(new HeadBucketCommand({ Bucket: env.storage.r2.bucket }));
    return null;
  } catch (err) {
    const code = status(err);
    if (code === 404) return `bucket "${env.storage.r2.bucket}" does not exist`;
    if (code === 401 || code === 403) return 'the access key was refused (check the key, its secret and that the token may read and write this bucket)';
    return err.message || String(err);
  }
}

export async function upload(key, owner, file) {
  const body = await fs.readFile(file);
  try {
    await s3().send(new PutObjectCommand({
      Bucket: env.storage.r2.bucket,
      Key: objectName(key, owner),
      Body: body,
      ContentLength: body.length,
      ContentType: contentType(key),
    }));
  } catch (err) {
    throw new Error(`could not store ${key} in R2: ${err.message || status(err)}`);
  }
}

/** Deleting something that is not there is fine. */
export async function remove(key, owner) {
  await s3().send(new DeleteObjectCommand({ Bucket: env.storage.r2.bucket, Key: objectName(key, owner) }))
    .catch((err) => { if (status(err) !== 404) throw err; });
}

/**
 * Open an object for the media route.
 *
 * `range` and `ifNoneMatch` are the browser's own request headers, passed
 * straight on: a video element seeks by asking for byte ranges.
 *
 * Returns { status, headers, body }. `body` is a stream for 200/206 and
 * absent for 304, 404 and 416.
 */
export async function open(key, owner, { range, ifNoneMatch, signal } = {}) {
  let out;
  try {
    out = await s3().send(new GetObjectCommand({
      Bucket: env.storage.r2.bucket,
      Key: objectName(key, owner),
      Range: range,
      IfNoneMatch: ifNoneMatch,
    }), { abortSignal: signal });
  } catch (err) {
    const code = status(err);
    if (code === 304 || code === 404 || code === 416) return { status: code, headers: {} };
    throw err;
  }

  const headers = { 'Content-Type': contentType(key), 'Accept-Ranges': 'bytes' };
  if (out.ContentLength != null) headers['Content-Length'] = String(out.ContentLength);
  if (out.ContentRange) headers['Content-Range'] = out.ContentRange;
  if (out.ETag) headers.ETag = out.ETag;
  if (out.LastModified) headers['Last-Modified'] = out.LastModified.toUTCString();
  return { status: out.ContentRange ? 206 : 200, headers, body: out.Body };
}
