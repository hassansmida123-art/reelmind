import { Router } from 'express';
import auth, { requireUser } from './auth.js';
import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { listFormats } from '../pipeline/formats.js';
import { listStyles } from '../pipeline/styles.js';
import { checkToolchain } from '../utils/ffmpeg.js';
import { providerConfigured } from '../config/env.js';
import { scriptProviderNames } from '../providers/script/index.js';
import { imageProviderAvailability, imageProviderNames } from '../providers/image/index.js';
import { accountStatus } from '../providers/image/cloudflare.js';
import { voiceProviderNames } from '../providers/voice/index.js';
import { workerStatus } from '../pipeline/worker.js';
import {
  createVideo, listVideos, getVideo, updateVideo, deleteVideo, retryVideo, cancelVideo,
} from '../controllers/videoController.js';

const router = Router();

/** Wrap async handlers so a rejected promise becomes a 500, not a hang. */
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

router.get('/health', async (_req, res) => {
  res.json({
    ok: true,
    env: env.nodeEnv,
    mongo: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
    worker: workerStatus(),
    uptimeSec: Math.round(process.uptime()),
  });
});

/**
 * Everything the UI needs to render itself, plus which providers are
 * actually usable right now. Saves guessing why a render fell back to mock.
 */
router.get('/meta', wrap(async (_req, res) => {
  const tools = await checkToolchain();

  const describe = (names, chain) =>
    names.map((name) => ({
      name,
      configured: (providerConfigured[name] ?? (() => true))(),
      position: chain.indexOf(name),
      active: chain.includes(name),
    }));

  res.json({
    offline: env.classroom,
    storage: env.storage.driver,
    formats: listFormats(),
    styles: listStyles(),
    toolchain: tools,
    providers: {
      script: describe(scriptProviderNames(), env.chains.script),
      image: describe(imageProviderNames(), env.chains.image),
      voice: describe(voiceProviderNames(), env.chains.voice),
    },
    chains: env.chains,
    // Richer than `providers.image`: says whether each one can be PICKED
    // right now, and why not when it cannot.
    imageAvailability: imageProviderAvailability(),
    cloudflareAccounts: accountStatus(),
  });
}));

router.use('/auth', auth);
router.use('/videos', requireUser);

router.post('/videos', wrap(createVideo));
router.get('/videos', wrap(listVideos));
router.get('/videos/:id', wrap(getVideo));
router.patch('/videos/:id', wrap(updateVideo));
router.delete('/videos/:id', wrap(deleteVideo));
router.post('/videos/:id/retry', wrap(retryVideo));
router.post('/videos/:id/cancel', wrap(cancelVideo));

export default router;
