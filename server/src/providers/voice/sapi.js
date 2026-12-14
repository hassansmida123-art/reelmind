import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import { run } from '../../utils/ffmpeg.js';
import { SERVER_ROOT } from '../../config/env.js';

/**
 * Windows Speech API text-to-speech: free, offline, no key, no quota.
 *
 * This is the voice provider to develop against. ElevenLabs sounds far
 * better but its free tier is measured in minutes per month, and a single
 * afternoon of test renders will exhaust it. Build with sapi, demo with
 * ElevenLabs.
 */
export async function sapiVoice({ text, language = 'en', gender = 'female' }) {
  if (process.platform !== 'win32') throw new Error('sapi is Windows-only');

  const script = path.join(SERVER_ROOT, 'scripts', 'sapi-tts.ps1');
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'reelmind-'));
  const textFile = path.join(tmpDir, 'line.txt');
  const wavFile = path.join(tmpDir, `${randomUUID()}.wav`);

  try {
    await fs.writeFile(textFile, text, 'utf8');

    await run(
      'powershell',
      [
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy', 'Bypass',
        '-File', script,
        '-TextFile', textFile,
        '-OutFile', wavFile,
        '-Lang', language.slice(0, 2),
        '-Gender', gender === 'male' ? 'Male' : 'Female',
      ],
      { timeoutMs: 90_000, label: 'sapi' },
    );

    const buffer = await fs.readFile(wavFile);
    if (buffer.length < 1024) throw new Error(`sapi produced only ${buffer.length} bytes`);

    return { buffer, ext: 'wav' };
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}
