import path from 'node:path';
import express from 'express';
import cors from 'cors';
import { env, SERVER_ROOT } from './config/env.js';
import { connectDb } from './db/connect.js';
import { pipeline } from 'node:stream/promises';
import { checkStorage, ensureStorage, openMedia } from './storage/index.js';
import { startWorker, requeueStale } from './pipeline/worker.js';
import { checkToolchain } from './utils/ffmpeg.js';
import { makeLogger } from './utils/logger.js';
import api from './routes/index.js';
import { initializeAccounts, requireUser } from './routes/auth.js';
import { Video } from './models/Video.js';

const log = makeLogger('server');
const app = express();
if (env.trustProxy) app.set('trust proxy', 1);

const allowedOrigins = [env.clientOrigin];
if (env.nodeEnv !== 'production' && !env.classroom) allowedOrigins.push('http://localhost:5173', 'http://127.0.0.1:5173');
app.use(cors({ origin: allowedOrigins }));
app.use((req, res, next) => {
  const origin = req.get('origin');
  if (origin && ['POST', 'PATCH', 'DELETE'].includes(req.method) && !allowedOrigins.includes(origin)) {
    return res.status(403).json({ error: 'Request origin is not allowed.' });
  }
  next();
});
app.use(express.json({ limit: '1mb' }));

app.get('/media/:bucket/:filename', requireUser, async (req, res, next) => {
  const { bucket, filename } = req.params;
  if (!['videos', 'images', 'audio'].includes(bucket) || !/^[a-zA-Z0-9_-]+\.[a-zA-Z0-9]+$/.test(filename)) {
    return res.sendStatus(404);
  }
  const key = `${bucket}/${filename}`;
  const ownership = req.user.role === 'admin' ? {} : { owner: req.user.id };
  const video = await Video.findOne({ ...ownership, $or: [
    { videoPath: key }, { thumbnailPath: key }, { 'scenes.imagePath': key }, { 'scenes.audioPath': key },
  ] }).select('owner').lean();
  if (!video) return res.sendStatus(404);

  // An admin may be looking at someone else's video: the file is filed
  // under the account that owns it, not the one asking.
  const abort = new AbortController();
  res.on('close', () => abort.abort());
  const range = req.get('range');
  const source = await openMedia(key, video.owner, {
    range: /^bytes=\d*-\d*$/.test(range ?? '') ? range : undefined,
    ifNoneMatch: req.get('if-none-match'),
    signal: abort.signal,
  });

  if (source.local) {
    return res.sendFile(key, { root: source.local, cacheControl: false }, (error) => {
      if (error) next(error);
    });
  }
  if (!source.body) return res.sendStatus(source.status);
  res.status(source.status).set(source.headers);
  // A viewer who seeks or leaves closes the connection mid-stream. That
  // is not an error worth reporting; anything else ends the response.
  await pipeline(source.body, res).catch(() => res.destroy());
});

app.use('/api', api);

// A single origin serves the compiled SPA and its protected media: the
// classroom launcher on loopback, or a hosted deployment with SERVE_CLIENT.
if (env.classroom || env.serveClient) {
  const dist = path.resolve(SERVER_ROOT, '../client/dist');
  app.use(express.static(dist));
  app.get(/^(?!\/(?:api|media)(?:\/|$)).*/, (_req, res, next) => {
    // `root` keeps send's dot-folder check to the file's own path, so the
    // app still works when installed under a folder such as `.claude`.
    res.sendFile('index.html', { root: dist }, (error) => error && next(error));
  });
}

app.get('/', (_req, res) => {
  res.json({
    name: 'ReelMind API',
    docs: '/api/meta',
    health: '/api/health',
  });
});

app.use((req, res) => res.status(404).json({ error: `no route ${req.method} ${req.path}` }));

// Four args marks this as Express's error handler.
app.use((err, _req, res, _next) => {
  if (res.headersSent) return _next(err);
  log.error(err.message);
  if (env.nodeEnv !== 'production') console.error(err.stack);
  const status = err.status ?? 500;
  res.status(status).json({ error: status >= 500 ? 'An internal server error occurred.' : err.message });
});

async function main() {
  log.info(`ReelMind server starting (${env.nodeEnv})`);

  const tools = await checkToolchain();
  if (!tools.ffmpeg) {
    log.error('ffmpeg not found — renders will fail. Set FFMPEG_PATH in .env');
  } else {
    log.ok(tools.ffmpeg.split(' ').slice(0, 3).join(' '));
  }

  await ensureStorage();
  const storage = await checkStorage();
  if (storage.ok) {
    log.ok(`storage ready: ${storage.message}`);
  } else if (storage.fatal) {
    // A wrong setting, not an outage. Starting anyway would accept
    // renders and then lose every one of them at the first upload.
    log.error(`storage: ${storage.message}`);
    process.exit(1);
  } else {
    log.error(`storage: ${storage.message} — renders will fail until this is fixed`);
  }

  const dbOk = await connectDb();
  if (dbOk) {
    await initializeAccounts();
    if (env.workerEnabled) {
      await requeueStale();
      startWorker();
    } else {
      log.info('worker disabled (WORKER_ENABLED=false) — jobs stay queued');
    }
  } else {
    log.warn('running without a database — the API will error until Mongo is up');
  }

  const server = app.listen(env.port, env.nodeEnv === 'test' ? '127.0.0.1' : undefined, () => {
    if (env.classroom) allowedOrigins.splice(0, allowedOrigins.length, `http://127.0.0.1:${server.address().port}`);
    // Report the port actually bound: PORT=0 asks the OS for any free one.
    log.ok(`API listening on http://localhost:${server.address().port}`);
    log.info(`client origin allowed: ${allowedOrigins[0]}`);
  });
}

main().catch((err) => {
  log.error(`fatal: ${err.message}`);
  console.error(err);
  process.exit(1);
});

export default app;
