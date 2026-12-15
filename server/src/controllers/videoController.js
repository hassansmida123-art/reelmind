import mongoose from 'mongoose';
import { Video, STATUS, TERMINAL_STATUSES } from '../models/Video.js';
import { User, presentUser, videoLimits } from '../models/User.js';
import { FORMATS } from '../pipeline/formats.js';
import { STYLES, DEFAULT_STYLE } from '../pipeline/styles.js';
import {
  AUTO_PROVIDER, imageProviderAvailability, imageProviderNames,
} from '../providers/image/index.js';
import { publicUrl, remove } from '../storage/index.js';
import { refundCredit } from '../pipeline/cancel.js';
import { makeLogger } from '../utils/logger.js';

const log = makeLogger('api');

/** Shape a document for the client, swapping storage keys for URLs. */
const present = (v) => ({
  id: v._id,
  prompt: v.prompt,
  title: v.title,
  format: v.format,
  style: v.style,
  targetSeconds: v.targetSeconds,
  language: v.language,
  subtitles: v.subtitles,
  voiceGender: v.voiceGender,
  imageProvider: v.imageProvider,

  status: v.status,
  cancelRequested: v.cancelRequested,
  progress: v.progress,
  error: v.error,
  attempts: v.attempts,

  videoUrl: publicUrl(v.videoPath),
  thumbnailUrl: publicUrl(v.thumbnailPath),
  durationSec: v.durationSec,
  sizeBytes: v.sizeBytes,

  scriptProvider: v.scriptProvider,
  scenes: v.scenes.map((s) => ({
    index: s.index,
    narration: s.narration,
    imagePrompt: s.imagePrompt,
    onScreenText: s.onScreenText,
    imageUrl: publicUrl(s.imagePath),
    audioUrl: publicUrl(s.audioPath),
    durationSec: s.durationSec,
    imageProvider: s.imageProvider,
    voiceProvider: s.voiceProvider,
  })),

  log: v.log.slice(-40),
  createdAt: v.createdAt,
  finishedAt: v.finishedAt,
});

const VOICE_GENDERS = ['female', 'male'];

const RUNNING = [STATUS.SCRIPTING, STATUS.IMAGING, STATUS.VOICING, STATUS.ASSEMBLING];

const badId = (id) => !mongoose.Types.ObjectId.isValid(id);

const ownership = (user) => user.role === 'admin' ? {} : { owner: user.id };

export async function createVideo(req, res) {
  const {
    prompt, format, style, targetSeconds, language, subtitles, imageProvider, voiceGender,
  } = req.body ?? {};

  if (typeof prompt !== 'string' || prompt.trim().length < 3) {
    return res.status(400).json({ error: 'prompt must be at least 3 characters' });
  }
  if (format != null && (typeof format !== 'string' || !Object.hasOwn(FORMATS, format))) {
    return res.status(400).json({ error: `format must be one of: ${Object.keys(FORMATS).join(', ')}` });
  }
  if (style != null && (typeof style !== 'string' || !Object.hasOwn(STYLES, style))) {
    return res.status(400).json({ error: `style must be one of: ${Object.keys(STYLES).join(', ')}` });
  }

  const seconds = targetSeconds ?? 45;
  if (!Number.isFinite(seconds) || seconds < 10 || seconds > 180) {
    return res.status(400).json({ error: 'targetSeconds must be between 10 and 180' });
  }

  if (voiceGender != null && !VOICE_GENDERS.includes(voiceGender)) {
    return res.status(400).json({ error: `voiceGender must be one of: ${VOICE_GENDERS.join(', ')}` });
  }

  if (prompt.trim().length > 2000 || (language != null && typeof language !== 'string')) {
    return res.status(400).json({ error: 'Use a prompt of up to 2,000 characters and a valid language.' });
  }

  if (language != null && !['en', 'fr'].includes(language)) {
    return res.status(400).json({ error: 'Choose English or French.' });
  }
  if (subtitles != null && typeof subtitles !== 'boolean') {
    return res.status(400).json({ error: 'Captions must be on or off.' });
  }
  // Check a pinned provider before reserving a credit.
  const wantsAuto = imageProvider == null || imageProvider === AUTO_PROVIDER;
  let chosenProvider = null;

  if (!wantsAuto) {
    if (!imageProviderNames().includes(imageProvider)) {
      return res.status(400).json({
        error: `imageProvider must be "${AUTO_PROVIDER}" or one of: ${imageProviderNames().join(', ')}`,
      });
    }
    const state = imageProviderAvailability().find((p) => p.name === imageProvider);
    if (!state) return res.status(400).json({ error: 'This provider is not available in this session.' });
    if (!state.available) {
      return res.status(409).json({
        error: `${imageProvider} is unavailable — ${state.reason}`,
        provider: imageProvider,
        reason: state.reason,
        retryAt: state.retryAt ?? null,
      });
    }
    chosenProvider = imageProvider;
  }

  const limit = videoLimits[req.user.role];
  const quota = limit === null ? {} : { videosUsed: { $lt: limit } };
  const account = await User.findOneAndUpdate(
    { _id: req.user.id, role: req.user.role, ...quota },
    { $inc: { videosUsed: 1 } },
    { new: true },
  );
  if (!account) return res.status(409).json({ error: 'Video limit reached or account role changed. Refresh your account to continue.' });

  let video;
  try {
    video = await Video.create({
      owner: account.id,
      prompt: prompt.trim(),
      format: format ?? '9:16',
      style: style ?? DEFAULT_STYLE,
      targetSeconds: Math.round(seconds),
      language: (language ?? 'en').slice(0, 5),
      subtitles: subtitles !== false,
      voiceGender: voiceGender ?? 'female',
      imageProvider: chosenProvider,
      status: STATUS.QUEUED,
    });
  } catch (error) {
    await User.updateOne({ _id: account.id }, { $inc: { videosUsed: -1 } });
    throw error;
  }

  log.ok(`queued ${video._id}`);
  // 202: accepted, not finished. The client polls GET /api/videos/:id.
  return res.status(202).json({ ...present(video), account: presentUser(account) });
}

export async function listVideos(req, res) {
  // Anything that is not a whole number from 1 to 100 falls back to the
  // default; NaN or a negative reached Mongo before and came back as a 500.
  const asked = Number(req.query.limit);
  const limit = Number.isInteger(asked) && asked >= 1 ? Math.min(asked, 100) : 30;
  // The grid never displays full scripts or logs. Project them out in Mongo
  // so polling a library does not retransmit every scene on every refresh.
  const videos = await Video.find(ownership(req.user))
    .select('prompt title status format style progress thumbnailPath createdAt durationSec')
    .select('scenes.imagePath')
    .sort({ createdAt: -1 }).limit(limit).lean();
  return res.json({
    count: videos.length,
    videos: videos.map(({ _id, thumbnailPath, scenes, ...summary }) => ({
      id: _id, thumbnailUrl: publicUrl(thumbnailPath ?? scenes?.[0]?.imagePath), ...summary,
    })),
  });
}

export async function getVideo(req, res) {
  if (badId(req.params.id)) return res.status(400).json({ error: 'malformed id' });
  const video = await Video.findOne({ _id: req.params.id, ...ownership(req.user) });
  if (!video) return res.status(404).json({ error: 'not found' });
  return res.json(present(video));
}

const TITLE_MAX = 120;

/**
 * Rename a video. The title is the one field a user may edit; everything
 * else on the document is the request as rendered or the job's own state.
 *
 * Only finished videos can be renamed: the script step writes the title
 * mid-render and would silently overwrite an earlier edit.
 */
export async function updateVideo(req, res) {
  if (badId(req.params.id)) return res.status(400).json({ error: 'malformed id' });

  const body = req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return res.status(400).json({ error: 'Send a JSON object with a title.' });
  }
  const unknown = Object.keys(body).filter((key) => key !== 'title');
  if (unknown.length > 0) {
    return res.status(400).json({ error: `Only the title can be edited (got: ${unknown.join(', ')})` });
  }
  const title = typeof body.title === 'string' ? body.title.trim() : '';
  if (title.length < 1 || title.length > TITLE_MAX) {
    return res.status(400).json({ error: `title must be 1 to ${TITLE_MAX} characters` });
  }

  const mine = { _id: req.params.id, ...ownership(req.user) };
  const video = await Video.findOneAndUpdate(
    { ...mine, status: { $in: TERMINAL_STATUSES } },
    { $set: { title } },
    { new: true },
  );
  if (video) return res.json(present(video));

  const exists = await Video.exists(mine);
  if (!exists) return res.status(404).json({ error: 'not found' });
  return res.status(409).json({ error: 'This video is still being generated. Rename it once it has finished.' });
}

export async function deleteVideo(req, res) {
  if (badId(req.params.id)) return res.status(400).json({ error: 'malformed id' });
  const mine = { _id: req.params.id, ...ownership(req.user) };

  // Not while the worker is rendering it: the files would be deleted
  // under the worker, which then fails on its next save and leaves
  // whatever it writes afterwards orphaned on disk. The status check and
  // the delete are one operation, so the worker cannot claim it in between.
  const video = await Video.findOneAndDelete({ ...mine, status: { $nin: RUNNING } });
  if (!video) {
    const exists = await Video.exists(mine);
    if (!exists) return res.status(404).json({ error: 'not found' });
    return res.status(409).json({ error: 'This video is being generated. Stop it before deleting it.' });
  }

  // The record is gone, so the user is done either way. A file the store
  // refuses to delete is logged for cleanup instead of failing the request.
  const keys = new Set([video.videoPath, video.thumbnailPath, ...video.scenes.flatMap((s) => [s.imagePath, s.audioPath])]);
  for (const key of keys) {
    if (key) await remove(key, video.owner).catch((err) => log.warn(`could not delete ${key} of ${req.params.id}: ${err.message}`));
  }

  log.info(`deleted ${req.params.id}`);
  return res.status(204).end();
}

export async function retryVideo(req, res) {
  if (badId(req.params.id)) return res.status(400).json({ error: 'malformed id' });
  const mine = { _id: req.params.id, ...ownership(req.user) };
  // Two tabs can retry at once. Only one may move the failed job to queued.
  const video = await Video.findOneAndUpdate(
    { ...mine, status: STATUS.FAILED },
    {
      $set: {
        status: STATUS.QUEUED, progress: 0, error: null, attempts: 0,
        cancelRequested: false, startedAt: null, finishedAt: null,
      },
      $push: { log: { $each: [{ at: new Date(), level: 'info', step: 'queued', message: 'retry requested' }], $slice: -200 } },
    },
    { new: true },
  );
  if (!video) {
    if (!await Video.exists(mine)) return res.status(404).json({ error: 'not found' });
    return res.status(409).json({ error: 'Only failed renders can be retried.' });
  }

  return res.status(202).json(present(video));
}

export async function cancelVideo(req, res) {
  if (badId(req.params.id)) return res.status(400).json({ error: 'malformed id' });
  const mine = { _id: req.params.id, ...ownership(req.user) };

  // Still queued: the worker has not claimed it, so it stops right here.
  // The status check and write are one operation, so the worker cannot
  // claim it in between.
  const queued = await Video.findOneAndUpdate(
    { ...mine, status: STATUS.QUEUED },
    { $set: { status: STATUS.CANCELLED, finishedAt: new Date(), cancelRequested: true } },
    { new: true },
  );
  if (queued) {
    queued.pushLog('info', 'cancelled', 'stopped by the user');
    await queued.save();
    await refundCredit(queued.owner);
    log.info(`stopped ${queued._id} before it started`);
    return res.json(present(queued));
  }

  // Mid-render: flag it, and the worker stops at its next save.
  const running = await Video.findOneAndUpdate(
    { ...mine, status: { $in: RUNNING } },
    { $set: { cancelRequested: true } },
    { new: true },
  );
  if (running) {
    log.info(`stop requested for ${running._id}`);
    return res.status(202).json(present(running));
  }

  const exists = await Video.exists(mine);
  if (!exists) return res.status(404).json({ error: 'not found' });
  return res.status(409).json({ error: 'This video is not being generated.' });
}
