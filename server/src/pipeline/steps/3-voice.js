import fs from 'node:fs/promises';
import { generateVoice } from '../../providers/voice/index.js';
import { STATUS } from '../../models/Video.js';
import { publish, resolvePath, toKey, keyToPath } from '../../storage/index.js';
import { probeDuration } from '../../utils/ffmpeg.js';

/**
 * Step 3 — narration, one clip per scene.
 *
 * Per-scene audio is deliberate: ffprobe then gives the exact length of
 * each clip, and that length is what decides how long its still image
 * stays on screen. One combined audio file would leave nothing to sync to.
 */
export async function stepVoice(video, log) {
  video.status = STATUS.VOICING;
  video.pushLog('info', 'voice', `narrating ${video.scenes.length} scenes`);
  await video.save();

  for (const scene of video.scenes) {
    const { result, provider } = await generateVoice(
      { text: scene.narration, language: video.language, gender: video.voiceGender ?? 'female' },
      ({ name, ok, reason }) => {
        if (!ok) video.pushLog('warn', 'voice', `scene ${scene.index}: ${name} failed: ${reason}`);
      },
    );

    const outName = `${video._id}-s${scene.index}.${result.ext}`;
    await fs.writeFile(resolvePath('audio', outName), result.buffer);

    scene.audioPath = await publish(toKey('audio', outName), video.owner);
    scene.voiceProvider = provider;
    scene.durationSec = await probeDuration(keyToPath(scene.audioPath));

    video.progress = 50 + Math.round(((scene.index + 1) / video.scenes.length) * 25);
    await video.save();
    log.info(`voice ${scene.index + 1}/${video.scenes.length} via ${provider} (${scene.durationSec.toFixed(2)}s)`);
  }

  const total = video.scenes.reduce((sum, s) => sum + (s.durationSec ?? 0), 0);
  video.pushLog('info', 'voice', `narration total ${total.toFixed(1)}s`);
  await video.save();
  return video;
}
