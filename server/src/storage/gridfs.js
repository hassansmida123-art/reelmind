import { createReadStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import mongoose from 'mongoose';

/**
 * GridFS: media kept inside MongoDB itself, next to the records that
 * point at it. MongoDB cuts each file into 255 kB chunks (collection
 * `media.chunks`) with one entry per file (`media.files`).
 *
 * Nothing to sign up for and nothing to configure beyond MONGODB_URI.
 * The price is space: a free Atlas cluster holds 512 MB in total, which
 * is on the order of a hundred short videos.
 */

const BUCKET = 'media';

const TYPES = {
  mp4: 'video/mp4', webm: 'video/webm',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp',
  mp3: 'audio/mpeg', wav: 'audio/wav', aiff: 'audio/aiff', m4a: 'audio/mp4', ogg: 'audio/ogg',
};
const contentType = (key) => TYPES[key.split('.').pop().toLowerCase()] ?? 'application/octet-stream';

/**
 * Each account's files are named under its own prefix (and carry the
 * owner in their metadata), so one user's media can be listed, measured
 * or removed without touching another's.
 */
export const objectName = (key, owner) => `users/${owner}/${key}`;

function bucket() {
  const { db } = mongoose.connection;
  if (!db) throw new Error('the database is not connected');
  return new mongoose.mongo.GridFSBucket(db, { bucketName: BUCKET });
}

const versions = (name) => bucket().find({ filename: name }).sort({ uploadDate: -1 }).toArray();

/** Is the database there to hold files? Returns a reason when not. */
export function check() {
  return mongoose.connection.readyState === 1 ? null : 'the database is not connected';
}

/** Megabytes of media stored, for the startup log. Null if it cannot be read. */
export async function usedMb() {
  try {
    const [total] = await mongoose.connection.db.collection(`${BUCKET}.files`)
      .aggregate([{ $group: { _id: null, bytes: { $sum: '$length' }, files: { $sum: 1 } } }]).toArray();
    return { mb: (total?.bytes ?? 0) / 1024 / 1024, files: total?.files ?? 0 };
  } catch {
    return null;
  }
}

export async function upload(key, owner, file) {
  const name = objectName(key, owner);
  const before = await versions(name);
  const stream = bucket().openUploadStream(name, {
    metadata: { owner: String(owner), key, contentType: contentType(key) },
  });
  try {
    await pipeline(createReadStream(file), stream);
  } catch (err) {
    // Leave no half-written file behind.
    await stream.abort().catch(() => {});
    const full = /quota|space|storage size/i.test(err.message ?? '');
    throw new Error(full
      ? `could not store ${key}: the database is full. Delete some videos to free space. (${err.message})`
      : `could not store ${key} in the database: ${err.message}`);
  }
  // A retry writes the same name again. GridFS would keep both; only the
  // newest is wanted, and the old one is removed once the new one is safe.
  for (const old of before) await bucket().delete(old._id).catch(() => {});
}

/** Deleting something that is not there is fine. */
export async function remove(key, owner) {
  for (const file of await versions(objectName(key, owner))) {
    await bucket().delete(file._id).catch((err) => {
      if (!/not found/i.test(err.message)) throw err;
    });
  }
}

/**
 * Work out which bytes a Range header asks for.
 * Returns null for "the whole file", false for a range that cannot be
 * met, or { start, end } with both ends included.
 */
function byteRange(header, size) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header ?? '');
  if (!match || (match[1] === '' && match[2] === '')) return null;
  // "a-b", "a-" or "-n" (the last n bytes).
  const start = match[1] === '' ? Math.max(0, size - Number(match[2])) : Number(match[1]);
  const end = match[1] === '' || match[2] === '' ? size - 1 : Math.min(Number(match[2]), size - 1);
  return start >= size || start > end ? false : { start, end };
}

/**
 * Open a file for the media route.
 *
 * `range` and `ifNoneMatch` are the browser's own request headers: a
 * video element seeks by asking for byte ranges.
 *
 * Returns { status, headers, body }. `body` is a stream for 200/206 and
 * absent for 304, 404 and 416.
 */
export async function open(key, owner, { range, ifNoneMatch } = {}) {
  const [file] = await versions(objectName(key, owner));
  if (!file) return { status: 404, headers: {} };

  // A new upload gets a new id, so the id identifies the exact contents.
  const etag = `"${file._id}"`;
  if (ifNoneMatch === etag) return { status: 304, headers: { ETag: etag } };

  const headers = {
    'Content-Type': file.metadata?.contentType ?? contentType(key),
    'Accept-Ranges': 'bytes',
    ETag: etag,
    'Last-Modified': file.uploadDate.toUTCString(),
  };
  const part = byteRange(range, file.length);
  if (part === false) return { status: 416, headers: { 'Content-Range': `bytes */${file.length}` } };
  if (part === null) {
    return { status: 200, headers: { ...headers, 'Content-Length': String(file.length) }, body: bucket().openDownloadStream(file._id) };
  }
  return {
    status: 206,
    headers: {
      ...headers,
      'Content-Length': String(part.end - part.start + 1),
      'Content-Range': `bytes ${part.start}-${part.end}/${file.length}`,
    },
    // GridFS takes the end as "up to, not including".
    body: bucket().openDownloadStream(file._id, { start: part.start, end: part.end + 1 }),
  };
}
