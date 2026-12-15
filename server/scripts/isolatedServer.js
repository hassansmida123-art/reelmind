/**
 * Local demo and test harness: a real server process on a free port, talking to a
 * throwaway database and a temp storage folder.
 *
 * The server is started the way `npm start` starts it, so the suite covers
 * the real middleware order, startup code and cookie handling. Isolation
 * comes from the environment, which wins over server/.env:
 *   - MONGODB_URI      a randomly named `reelmind_test_*` database, dropped afterwards
 *   - STORAGE_LOCAL_DIR a temp folder, deleted afterwards
 *   - Offline providers only. Classroom mode also enables system speech.
 */
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';

const SERVER_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MONGO_HOST = 'mongodb://127.0.0.1:27017';
const DB_PREFIX = 'reelmind_test_';

export const ALLOWED_ORIGIN = 'http://localhost:5173';

const random = (bytes = 6) => randomBytes(bytes).toString('hex');
export const randomEmail = (label = 'user') => `${label}-${random(4)}@example.test`;
export const randomPassword = () => `pw-${random(12)}`;
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Start an isolated server. Returns its base URL, the secrets it was
 * given (so tests can sign in as admin and forge tokens), a handle on its
 * database for arranging state the API cannot reach, and `stop()`.
 */
export async function startServer({ worker = false, classroom = false, authAttemptsPerMinute = 1000, extraEnv = {} } = {}) {
  const dbName = `${DB_PREFIX}${random()}`;
  const mongoUri = `${MONGO_HOST}/${dbName}`;

  const db = mongoose.createConnection(mongoUri, { serverSelectionTimeoutMS: 4000 });
  try {
    await db.asPromise();
  } catch (error) {
    await db.close().catch(() => {});
    throw new Error(`The tests need MongoDB running at ${MONGO_HOST} (${error.message})`);
  }

  const storageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'reelmind-test-'));
  const secrets = {
    jwtSecret: random(32),
    adminEmail: randomEmail('admin'),
    adminPassword: randomPassword(),
  };

  let output = '';
  const child = spawn(process.execPath, ['src/index.js'], {
    cwd: SERVER_ROOT,
    env: {
      ...Object.fromEntries(['PATH', 'HOME', 'TMPDIR', 'TEMP', 'TMP', 'SystemRoot', 'APPDATA',
        'LOCALAPPDATA', 'FFMPEG_PATH', 'FFPROBE_PATH', 'LANG'].filter(key => process.env[key])
        .map(key => [key, process.env[key]])),
      NODE_ENV: 'test',
      CLASSROOM_DEMO: classroom ? '1' : '0',
      KEN_BURNS: classroom ? 'false' : 'true',
      // 0 = let the OS pick. Probing for a free port first and passing it in
      // leaves a gap in which another test file's server can take it.
      PORT: '0',
      MONGODB_URI: mongoUri,
      STORAGE_LOCAL_DIR: storageDir,
      CLIENT_ORIGIN: ALLOWED_ORIGIN,
      SCRIPT_PROVIDERS: 'mock',
      IMAGE_PROVIDERS: 'mock',
      VOICE_PROVIDERS: classroom ? 'macos,sapi,mock' : 'mock',
      JWT_SECRET: secrets.jwtSecret,
      ADMIN_EMAIL: secrets.adminEmail,
      ADMIN_PASSWORD: secrets.adminPassword,
      WORKER_ENABLED: worker ? 'true' : 'false',
      AUTH_ATTEMPTS_PER_MINUTE: String(authAttemptsPerMinute),
      // Settings one test file needs (e.g. a storage driver). Applied last.
      ...extraEnv,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', (chunk) => { output = (output + chunk).slice(-64000); });
  child.stderr.on('data', (chunk) => { output = (output + chunk).slice(-64000); });
  const exited = new Promise((resolve) => child.once('exit', resolve));

  let base = null;
  let lastError = 'no reply yet';

  async function stop() {
    if (child.exitCode === null) child.kill('SIGTERM');
    await exited;
    // Never drop anything that is not one of ours.
    if (db.name === dbName) await db.dropDatabase();
    await db.close();
    await fs.rm(storageDir, { recursive: true, force: true });
  }

  const deadline = Date.now() + 30_000;
  for (;;) {
    if (child.exitCode !== null) {
      await stop();
      throw new Error(`server exited during startup:\n${output}`);
    }
    // The server prints the port it was given once it is listening.
    const port = output.match(/API listening on http:\/\/localhost:(\d+)/)?.[1];
    if (port) {
      base = `http://127.0.0.1:${port}`;
      try {
        const health = await fetch(`${base}/api/health`).then((res) => res.json());
        if (health.mongo === 'connected') break;
        lastError = `health said mongo is ${health.mongo}`;
      } catch (error) {
        lastError = error.cause?.message ?? error.message;
      }
    }
    if (Date.now() > deadline) {
      await stop();
      throw new Error(`server did not become ready (${lastError}):\n${output}`);
    }
    await sleep(100);
  }

  return { base, db, storageDir, secrets, stop, output: () => output };
}
