import express from 'express';
import cors from 'cors';
import { env, SERVER_ROOT } from './config/env.js';
import { connectDb } from './db/connect.js';
import { ensureStorage, LOCAL_MEDIA_ROOT } from './storage/index.js';
import { startWorker, requeueStale } from './pipeline/worker.js';
import { checkToolchain } from './utils/ffmpeg.js';
import { makeLogger } from './utils/logger.js';
import api from './routes/index.js';

const log = makeLogger('server');
const app = express();

app.use(cors({ origin: [env.clientOrigin, 'http://localhost:5173', 'http://127.0.0.1:5173'] }));
app.use(express.json({ limit: '1mb' }));

// Generated media. Becomes a CDN/R2 origin once STORAGE_DRIVER changes.
app.use(
  '/media',
  express.static(LOCAL_MEDIA_ROOT, {
    maxAge: '1h',
    setHeaders: (res) => res.setHeader('Accept-Ranges', 'bytes'),
  }),
);

app.use('/api', api);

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
  log.error(err.message);
  if (env.nodeEnv !== 'production') console.error(err.stack);
  res.status(err.status ?? 500).json({ error: err.message ?? 'internal error' });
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
  log.ok(`storage ready at ${LOCAL_MEDIA_ROOT}`);

  const dbOk = await connectDb();
  if (dbOk) {
    await requeueStale();
    startWorker();
  } else {
    log.warn('running without a database — the API will error until Mongo is up');
  }

  app.listen(env.port, () => {
    log.ok(`API listening on http://localhost:${env.port}`);
    log.info(`client origin allowed: ${env.clientOrigin}`);
  });
}

main().catch((err) => {
  log.error(`fatal: ${err.message}`);
  console.error(err);
  process.exit(1);
});

export default app;
