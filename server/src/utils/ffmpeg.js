import { spawn } from 'node:child_process';
import { env } from '../config/env.js';
import { makeLogger } from './logger.js';

const log = makeLogger('ffmpeg');

const BACKSLASH = String.fromCharCode(92);

/**
 * FFmpeg filter arguments need Windows paths escaped: backslashes become
 * forward slashes and the drive colon must be escaped, or the filter
 * parser reads "C:" as the start of a new option.
 *   C:\Windows\Fonts\arial.ttf  ->  C\:/Windows/Fonts/arial.ttf
 */
export const escapeFilterPath = (p) =>
  p.split(BACKSLASH).join('/').split(':').join(BACKSLASH + ':');

/** Run a binary, collect stderr, reject with the tail of it on failure. */
export function run(bin, args, { timeoutMs = 10 * 60_000, label = bin } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { windowsHide: true });

    let stdout = '';
    let stderr = '';
    let killed = false;

    const timer = setTimeout(() => {
      killed = true;
      child.kill('SIGKILL');
    }, timeoutMs);

    child.stdout?.on('data', (d) => {
      stdout += d.toString();
    });
    child.stderr?.on('data', (d) => {
      stderr += d.toString();
      if (stderr.length > 200_000) stderr = stderr.slice(-100_000);
    });

    child.on('error', (err) => {
      clearTimeout(timer);
      reject(new Error(`${label}: could not start (${err.message}). Is it installed and on PATH?`));
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      if (killed) return reject(new Error(`${label}: timed out after ${timeoutMs}ms`));
      if (code !== 0) {
        const tail = stderr.trim().split('\n').slice(-12).join('\n');
        return reject(new Error(`${label}: exit ${code}\n${tail}`));
      }
      resolve({ stdout, stderr });
    });
  });
}

export const ffmpeg = (args, opts = {}) =>
  run(env.render.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-nostdin', ...args], {
    label: 'ffmpeg',
    ...opts,
  });

export const ffprobe = (args, opts = {}) =>
  run(env.render.ffprobe, args, { label: 'ffprobe', ...opts });

/**
 * Whether this FFmpeg's drawtext understands `y_align`.
 *
 * Without it, `y` is the top of the string's own ink box, so a word with
 * an accented capital in it renders lower than the words beside it —
 * visible on a caption line in French. `y_align=baseline` pins `y` to the
 * baseline instead, which is the same for every word. It arrived in
 * FFmpeg 7.0, and passing an unknown option is a hard error, so older
 * builds have to be detected rather than discovered.
 */
let yAlignSupport = null;
export async function drawtextSupportsYAlign() {
  if (yAlignSupport !== null) return yAlignSupport;

  try {
    const { stdout, stderr } = await run(env.render.ffmpeg, ['-hide_banner', '-h', 'filter=drawtext'], {
      timeoutMs: 20_000,
      label: 'ffmpeg',
    });
    yAlignSupport = /\by_align\b/.test(stdout + stderr);
  } catch {
    yAlignSupport = false;
  }

  if (!yAlignSupport) log.warn('drawtext has no y_align — captions fall back to ink-top alignment');
  return yAlignSupport;
}

/** Duration of a media file, in seconds. */
export async function probeDuration(file) {
  const { stdout } = await ffprobe([
    '-v', 'error',
    '-show_entries', 'format=duration',
    '-of', 'default=noprint_wrappers=1:nokey=1',
    file,
  ]);
  const seconds = Number.parseFloat(stdout.trim());
  if (!Number.isFinite(seconds) || seconds <= 0) {
    throw new Error(`could not read a duration from ${file}`);
  }
  return seconds;
}

export async function probeSize(file) {
  const { stdout } = await ffprobe([
    '-v', 'error',
    '-select_streams', 'v:0',
    '-show_entries', 'stream=width,height',
    '-of', 'csv=s=x:p=0',
    file,
  ]);
  const [w, h] = stdout.trim().split('x').map(Number);
  return { width: w, height: h };
}

// Metadata requests share one probe. The binary paths are fixed at startup.
let tools;
export function checkToolchain() {
  tools ??= probeToolchain();
  return tools;
}

async function probeToolchain() {
  const out = {};
  for (const [name, bin] of [
    ['ffmpeg', env.render.ffmpeg],
    ['ffprobe', env.render.ffprobe],
  ]) {
    try {
      const { stdout, stderr } = await run(bin, ['-version'], { timeoutMs: 15_000, label: name });
      out[name] = (stdout || stderr).split('\n')[0];
    } catch (err) {
      out[name] = null;
      log.error(`${name} unavailable — ${err.message}`);
    }
  }
  return out;
}

/** First font that exists wins, for drawtext. */
export const FONT_CANDIDATES = [
  'C:/Windows/Fonts/segoeuib.ttf',
  'C:/Windows/Fonts/arialbd.ttf',
  'C:/Windows/Fonts/arial.ttf',
  'C:/Windows/Fonts/segoeui.ttf',
  '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
  '/System/Library/Fonts/Supplemental/Arial Bold.ttf',
  '/System/Library/Fonts/Helvetica.ttc',
];
