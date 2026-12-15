import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { run, ffmpeg, probeDuration } from '../../utils/ffmpeg.js';

// The transcript goes into a text file so punctuation and leading dashes
// are always speech, never command line options.
export async function macVoice({ text, language, gender }) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'reelmind-say-'));
  const input = path.join(dir, 'speech.txt');
  const output = path.join(dir, 'speech.aiff');
  const voice = language === 'fr'
    ? (gender === 'male' ? 'Thomas' : 'Amélie')
    : (gender === 'male' ? 'Daniel' : 'Samantha');
  try {
    await fs.writeFile(input, text, 'utf8');
    await run('/usr/bin/say', ['-v', voice, '-r', '143', '-f', input, '-o', output], { timeoutMs: 30000 });
    // A missing system voice can leave a file with a header and no audio.
    const seconds = await probeDuration(output);
    const wav = path.join(dir, 'voice.wav');
    // Allow a breath between shots. WAV also plays in the browser's scene list.
    const gap = Math.min(0.85, Math.max(0.35, 5 - seconds));
    await ffmpeg(['-i', output, '-af', `apad=pad_dur=${gap}`, '-ar', '44100', '-y', wav]);
    return { buffer: await fs.readFile(wav), ext: 'wav' };
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}
