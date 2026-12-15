import { Video, STATUS } from '../models/Video.js';
import { makeLogger } from '../utils/logger.js';
import { ensureStorage, releaseLocal } from '../storage/index.js';
import { stepScript } from './steps/1-script.js';
import { stepImages } from './steps/2-images.js';
import { stepVoice } from './steps/3-voice.js';
import { stepAssemble } from './steps/4-assemble.js';
import { CancelledError, refundCredit } from './cancel.js';

const log = makeLogger('worker');

const POLL_MS = 2000;
const MAX_ATTEMPTS = 2;

let running = false;
let stopped = false;
let activeId = null;

/** Run one job all the way through, or mark it failed. */
export async function processVideo(video) {
  activeId = String(video._id);

  // Every step saves its progress often (after each scene). Checking the
  // stop flag at each save is what lets the Stop button land between
  // scenes without threading a check through every step.
  const save = video.save.bind(video);
  video.save = async (...args) => {
    if (await Video.exists({ _id: video._id, cancelRequested: true })) throw new CancelledError();
    return save(...args);
  };

  try {
    video.attempts += 1;
    video.startedAt = new Date();
    video.error = null;
    await video.save();

    log.info(`job ${video._id} started`);
    await stepScript(video, log);
    await stepImages(video, log);
    await stepVoice(video, log);
    await stepAssemble(video, log);
    log.ok(`job ${video._id} complete`);
  } catch (err) {
    if (err instanceof CancelledError) {
      log.info(`job ${video._id} stopped by the user`);
      video.status = STATUS.CANCELLED;
      video.error = null;
      video.finishedAt = new Date();
      video.pushLog('info', 'cancelled', 'stopped by the user');
      // Refund before saving the status: the page re-reads the account as
      // soon as it sees "cancelled", and should see the credit back.
      await refundCredit(video.owner);
      await save();
      return video;
    }

    const message = err?.message ?? String(err);
    log.error(`job ${video._id} failed — ${message}`);

    video.status = STATUS.FAILED;
    video.error = message;
    video.finishedAt = new Date();
    video.pushLog('error', video.status, message);
    await save();
  } finally {
    activeId = null;
    // Under remote storage every finished piece is already in the store;
    // what is left on this disk is working copies. Finished, failed or
    // stopped, the job no longer needs them (a retry makes them again).
    await releaseLocal(storedKeys(video)).catch((err) => log.warn(`could not clear working files — ${err.message}`));
  }

  return video;
}

/** Every stored file a video refers to. */
export const storedKeys = (video) => [
  video.videoPath, video.thumbnailPath,
  ...video.scenes.flatMap((scene) => [scene.imagePath, scene.audioPath]),
].filter(Boolean);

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

  // A job the user asked to stop is finished as stopped, not run again.
  const stopped = await Video.find({ status: { $in: stale }, cancelRequested: true });
  for (const v of stopped) {
    v.status = STATUS.CANCELLED;
    v.finishedAt = new Date();
    v.pushLog('info', 'cancelled', 'stopped by the user');
    await v.save();
    await refundCredit(v.owner);
  }

  // A job that has used all its attempts would never be claimed again, so
  // queueing it would leave it showing "queued" forever. Fail it instead:
  // the page then offers Retry, which starts it over with fresh attempts.
  // Queued ones are included to release jobs already stuck that way.
  const exhausted = await Video.updateMany(
    { status: { $in: [...stale, STATUS.QUEUED] }, cancelRequested: { $ne: true }, attempts: { $gte: MAX_ATTEMPTS } },
    {
      $set: {
        status: STATUS.FAILED,
        error: 'The server restarted while this video was being made. Press Retry to make it again.',
        finishedAt: new Date(),
      },
    },
  );
  if (exhausted.modifiedCount > 0) log.warn(`failed ${exhausted.modifiedCount} interrupted job(s) with no attempts left`);

  const res = await Video.updateMany(
    { status: { $in: stale }, cancelRequested: { $ne: true } },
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
