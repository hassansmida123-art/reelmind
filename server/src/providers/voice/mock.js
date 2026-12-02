import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import { ffmpeg } from '../../utils/ffmpeg.js';

/**
 * Last-resort voice provider: silence of a realistic length.
 *
 * It exists so the pipeline can never hard-fail on audio. Timing is
 * estimated from word count at an ordinary speaking rate, so scene
 * durations and the final cut stay believable even with no narration.
 */
const WORDS_PER_SECOND = 2.6;

export async function mockVoice({ text }) {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  const seconds = Math.max(2.0, Math.min(20, words / WORDS_PER_SECOND + 0.6));

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'reelmind-'));
  const out = path.join(tmpDir, `${randomUUID()}.wav`);

  try {
    await ffmpeg(
      [
        '-f', 'lavfi',
        '-i', 'anullsrc=r=44100:cl=mono',
        '-t', seconds.toFixed(3),
        '-c:a', 'pcm_s16le',
        '-y', out,
      ],
      { timeoutMs: 60_000 },
    );

    const buffer = await fs.readFile(out);
    return { buffer, ext: 'wav', silent: true };
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}
