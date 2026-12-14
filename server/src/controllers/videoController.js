import mongoose from 'mongoose';
import { Video, STATUS } from '../models/Video.js';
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
const titleMaxLength = 120;

function presentSummary(v) {
  return {
    id: v._id,
    prompt: v.prompt,
    title: v.title,
    format: v.format,
    style: v.style,
    status: v.status,
    durationSec: v.durationSec,
    thumbnailUrl: publicUrl(v.thumbnailPath),
    createdAt: v.createdAt,
  };
}

/** Shape a document for the client, swapping storage keys for URLs. */
const present = (v) => ({
  ...presentSummary(v),
  targetSeconds: v.targetSeconds,
  language: v.language,
  subtitles: v.subtitles,
  voiceGender: v.voiceGender,
  imageProvider: v.imageProvider,

  cancelRequested: v.cancelRequested,
  progress: v.progress,
  error: v.error,
  attempts: v.attempts,

  videoUrl: publicUrl(v.videoPath),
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
  finishedAt: v.finishedAt,
});

const VOICE_GENDERS = ['female', 'male'];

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

  const duration = targetSeconds ?? 45;
  const seconds = typeof duration === 'number' || typeof duration === 'string' ? Number(duration) : NaN;
  if (!Number.isFinite(seconds) || seconds < 10 || seconds > 180) {
    return res.status(400).json({ error: 'targetSeconds must be between 10 and 180' });
  }

  if (voiceGender != null && !VOICE_GENDERS.includes(voiceGender)) {
    return res.status(400).json({ error: `voiceGender must be one of: ${VOICE_GENDERS.join(', ')}` });
  }

  if (prompt.trim().length > 2000) {
    return res.status(400).json({ error: 'Use a prompt of up to 2,000 characters.' });
  }
  if (language != null && (typeof language !== 'string' || !/^[a-z]{2}(-[a-z]{2})?$/i.test(language))) {
    return res.status(400).json({ error: 'Use a language code such as en or fr.' });
  }
  if (subtitles != null && typeof subtitles !== 'boolean') {
    return res.status(400).json({ error: 'Subtitles must be true or false.' });
  }

  // A chosen provider is checked HERE, before the job is queued. Finding out
  // after the script step that the provider is out of quota wastes the script
  // call and a minute of the user's time for an answer we already had.
  const wantsAuto = !imageProvider || imageProvider === AUTO_PROVIDER;
  let chosenProvider = null;

  if (!wantsAuto) {
    if (!imageProviderNames().includes(imageProvider)) {
      return res.status(400).json({
        error: `imageProvider must be "${AUTO_PROVIDER}" or one of: ${imageProviderNames().join(', ')}`,
      });
    }
    const state = imageProviderAvailability().find((p) => p.name === imageProvider);
    if (state && !state.available) {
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
      language: language ?? 'en',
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
  const requestedLimit = req.query.limit ?? '30';
  if (typeof requestedLimit !== 'string' || !/^[1-9]\d*$/.test(requestedLimit)) {
    return res.status(400).json({ error: 'Limit must be a positive integer.' });
  }
  const limit = Math.min(Number(requestedLimit), 100);
  const query = Video.find(ownership(req.user)).sort({ createdAt: -1 }).limit(limit);
  const summary = req.query.view === 'summary';
  const videos = summary
    ? await query.select('prompt title format style status durationSec thumbnailPath createdAt').lean()
    : await query;
  return res.json({ count: videos.length, videos: videos.map(summary ? presentSummary : present) });
}

export async function getVideo(req, res) {
  if (badId(req.params.id)) return res.status(400).json({ error: 'malformed id' });
  const video = await Video.findOne({ _id: req.params.id, ...ownership(req.user) });
  if (!video) return res.status(404).json({ error: 'not found' });
  return res.json(present(video));
}

export async function updateVideo(req, res) {
  const { id } = req.params;
  if (badId(id)) return res.status(400).json({ error: 'malformed id' });
  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
  if (!title || title.length > titleMaxLength) {
    return res.status(400).json({ error: `Enter a title of 1–${titleMaxLength} characters.` });
  }
  const filter = { _id: id, ...ownership(req.user) };
  const video = await Video.findOneAndUpdate(
    { ...filter, status: STATUS.DONE },
    { $set: { title } },
    { new: true, runValidators: true },
  );
  if (video) return res.json(present(video));
  if (!await Video.exists(filter)) return res.status(404).json({ error: 'not found' });
  return res.status(409).json({ error: 'Only finished videos can be renamed.' });
}

export async function deleteVideo(req, res) {
  if (badId(req.params.id)) return res.status(400).json({ error: 'malformed id' });
  const video = await Video.findOne({ _id: req.params.id, ...ownership(req.user) });
  if (!video) return res.status(404).json({ error: 'not found' });

  for (const key of [video.videoPath, video.thumbnailPath, ...video.scenes.flatMap((s) => [s.imagePath, s.audioPath])]) {
    if (key) await remove(key);
  }
  await video.deleteOne();

  log.info(`deleted ${req.params.id}`);
  return res.status(204).end();
}

export async function retryVideo(req, res) {
  if (badId(req.params.id)) return res.status(400).json({ error: 'malformed id' });
  const video = await Video.findOne({ _id: req.params.id, ...ownership(req.user) });
  if (!video) return res.status(404).json({ error: 'not found' });
  if (video.status !== STATUS.FAILED) return res.status(409).json({ error: 'Only failed renders can be retried.' });

  video.status = STATUS.QUEUED;
  video.progress = 0;
  video.error = null;
  video.attempts = 0;
  video.pushLog('info', 'queued', 'retry requested');
  await video.save();

  return res.status(202).json(present(video));
}

const RUNNING = [STATUS.SCRIPTING, STATUS.IMAGING, STATUS.VOICING, STATUS.ASSEMBLING];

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
