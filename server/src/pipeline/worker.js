import { Video, STATUS } from '../models/Video.js';
import { makeLogger } from '../utils/logger.js';
import { ensureStorage } from '../storage/index.js';
import { stepScript } from './steps/1-script.js';
import { stepImages } from './steps/2-images.js';
import { stepVoice } from './steps/3-voice.js';
import { stepAssemble } from './steps/4-assemble.js';

const log = makeLogger('worker');

const POLL_MS = 2000;
const MAX_ATTEMPTS = 2;

let running = false;
let stopped = false;
let activeId = null;

/** Run one job all the way through, or mark it failed. */
export async function processVideo(video) {
  activeId = String(video._id);
  video.attempts += 1;
  video.startedAt = new Date();
  video.error = null;
  await video.save();

  log.info(`job ${video._id} started — "${video.prompt.slice(0, 60)}"`);

  try {
    await stepScript(video, log);
    await stepImages(video, log);
    await stepVoice(video, log);
    await stepAssemble(video, log);
    log.ok(`job ${video._id} complete`);
  } catch (err) {
    const message = err?.message ?? String(err);
    log.error(`job ${video._id} failed — ${message}`);

    video.status = STATUS.FAILED;
    video.error = message;
    video.finishedAt = new Date();
    video.pushLog('error', video.status, message);
    await video.save();
  } finally {
    activeId = null;
  }

  return video;
}

/**
 * Claim the oldest queued job atomically.
 *
 * findOneAndUpdate is what makes this safe to run in more than one
 * process: two workers cannot claim the same document, because the
 * status check and the status write happen in a single operation.
 */
async function claimNext() {
  return Video.findOneAndUpdate(
    { status: STATUS.QUEUED, attempts: { $lt: MAX_ATTEMPTS } },
    { $set: { status: STATUS.SCRIPTING, startedAt: new Date() } },
    { sort: { createdAt: 1 }, new: true },
  );
}

async function tick() {
  if (running || stopped) return;
  running = true;
  try {
    const job = await claimNext();
    if (job) await processVideo(job);
  } catch (err) {
    log.error(`worker tick error — ${err.message}`);
  } finally {
    running = false;
  }
}

export function startWorker() {
  stopped = false;
  log.ok(`polling for jobs every ${POLL_MS}ms`);
  const timer = setInterval(tick, POLL_MS);
  timer.unref?.();
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}

export const workerStatus = () => ({ busy: running, activeId });

/** Recover jobs left mid-flight by a crash or restart. */
export async function requeueStale() {
  const stale = [STATUS.SCRIPTING, STATUS.IMAGING, STATUS.VOICING, STATUS.ASSEMBLING];
  const res = await Video.updateMany(
    { status: { $in: stale } },
    { $set: { status: STATUS.QUEUED, progress: 0 } },
  );
  if (res.modifiedCount > 0) log.warn(`requeued ${res.modifiedCount} interrupted job(s)`);
  return res.modifiedCount;
}

// `npm run worker` runs the pipeline on its own, without the API.
if (process.argv.includes('--standalone')) {
  const { connectDb } = await import('../db/connect.js');
  await connectDb();
  await ensureStorage();
  await requeueStale();
  startWorker();
  log.ok('standalone worker running — Ctrl+C to stop');
}
