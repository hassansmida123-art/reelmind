import fs from 'node:fs/promises';
import path from 'node:path';
import { storyboard } from '../storyboard.js';
import { SERVER_ROOT } from '../../config/env.js';
import { ffmpeg, escapeFilterPath, FONT_CANDIDATES } from '../../utils/ffmpeg.js';
import { resolvePath } from '../../storage/index.js';

/**
 * Offline image placeholder, drawn by FFmpeg itself — no network, no key.
 *
 * It renders a deterministic two-colour gradient with the scene number and
 * a wrapped excerpt of the image prompt, so you can watch a real finished
 * video and verify ordering, timing and captions before spending a single
 * API credit.
 */

// Kept clear of the caption highlight in pipeline/formats.js — a pill the
// same violet as the image behind it reads as no pill at all, and this is
// the image every first run without an API key sees.
const PALETTE = [
  ['0x1e3a8a', '0x2563eb'],
  ['0x831843', '0xdb2777'],
  ['0x064e3b', '0x10b981'],
  ['0x7c2d12', '0xf59e0b'],
  ['0x1e1b4b', '0x3b82f6'],
  ['0x4a044e', '0xa855f7'],
  ['0x0c4a6e', '0x06b6d4'],
  ['0x3f0f0f', '0xef4444'],
];

let cachedFont = null;
async function findFont() {
  if (cachedFont !== null) return cachedFont;
  for (const candidate of FONT_CANDIDATES) {
    try {
      await fs.access(candidate);
      cachedFont = candidate;
      return cachedFont;
    } catch {
      /* try next */
    }
  }
  cachedFont = '';
  return cachedFont;
}

/** Greedy wrap so long prompts do not run off the canvas. */
function wrap(text, maxChars) {
  const words = text.split(/\s+/);
  const lines = [];
  let line = '';
  for (const w of words) {
    if ((line + ' ' + w).trim().length > maxChars) {
      if (line) lines.push(line.trim());
      line = w;
    } else {
      line = (line + ' ' + w).trim();
    }
  }
  if (line) lines.push(line.trim());
  return lines;
}

export async function mockImage({ prompt, width, height, index = 0, filename, useStoryboard }) {
  if (useStoryboard && storyboard[index]) {
    const suffix = width > height ? '-wide.webp' : '.webp';
    const frame = path.resolve(SERVER_ROOT, '../client/public/art', storyboard[index].art + suffix);
    return { buffer: await fs.readFile(frame), ext: 'webp' };
  }
  const [c0, c1] = PALETTE[index % PALETTE.length];
  const out = resolvePath('images', filename);
  await fs.mkdir(path.dirname(out), { recursive: true });

  const font = await findFont();
  const filters = [`gradients=size=${width}x${height}:c0=${c0}:c1=${c1}:duration=1`];

  if (font) {
    const fontArg = escapeFilterPath(font);
    // ~52 chars at width/38 keeps the line inside the canvas at any size.
    const bodyLines = wrap(prompt, 52).slice(0, 6);

    // Big scene number, centred.
    filters.push(
      `drawtext=fontfile='${fontArg}':text='${index + 1}':fontsize=${Math.round(height / 7)}` +
        `:fontcolor=white@0.22:x=(w-text_w)/2:y=(h-text_h)/2 - ${Math.round(height / 10)}`,
    );

    // Prompt excerpt underneath, one drawtext per line.
    bodyLines.forEach((lineText, i) => {
      const safe = lineText.replace(/['\\:]/g, '');
      const size = Math.round(width / 38);
      const y = Math.round(height / 2 + height / 24 + i * size * 1.5);
      filters.push(
        `drawtext=fontfile='${fontArg}':expansion=none:text='${safe}':fontsize=${size}` +
          `:fontcolor=white@0.85:x=(w-text_w)/2:y=${y}`,
      );
    });

    filters.push(
      `drawtext=fontfile='${fontArg}':text='PLACEHOLDER — no image API key':fontsize=${Math.round(width / 44)}` +
        `:fontcolor=white@0.5:x=(w-text_w)/2:y=h-${Math.round(height / 12)}`,
    );
  }

  await ffmpeg(
    ['-f', 'lavfi', '-i', filters.join(','), '-frames:v', '1', '-y', out],
    { timeoutMs: 60_000 },
  );

  const buffer = await fs.readFile(out);
  return { buffer, ext: 'png', alreadyWrittenTo: out };
}
