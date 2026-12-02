import fs from 'node:fs/promises';
import path from 'node:path';
import { STATUS } from '../../models/Video.js';
import { env } from '../../config/env.js';
import { getFormat } from '../formats.js';
import { keyToPath, resolvePath, toKey, statSize } from '../../storage/index.js';
import { ffmpeg, escapeFilterPath, probeDuration, FONT_CANDIDATES } from '../../utils/ffmpeg.js';

/**
 * Step 4 — turn stills plus narration into an actual video file.
 *
 * Each scene is rendered to its own self-contained clip first, then the
 * clips are concatenated. Rendering per scene rather than as one giant
 * filter graph matters for two practical reasons: a failure tells you
 * exactly which scene broke, and the concat can stream-copy instead of
 * re-encoding, which roughly halves total render time.
 */

let cachedFont = null;
async function findFont() {
  if (cachedFont !== null) return cachedFont;
  for (const candidate of FONT_CANDIDATES) {
    try {
      await fs.access(candidate);
      cachedFont = candidate;
      return cachedFont;
    } catch {
      /* next */
    }
  }
  cachedFont = '';
  return cachedFont;
}

/** Greedy word wrap. Never truncates — see fitCaption. */
function wrapCaption(text, maxChars) {
  const words = text.split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';

  for (const w of words) {
    if (line && (line + ' ' + w).length > maxChars) {
      lines.push(line);
      line = w;
    } else {
      line = line ? `${line} ${w}` : w;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * Fit a whole narration line into the caption area.
 *
 * Dropping words to make them fit loses the end of the sentence, which is
 * usually where the meaning is, so the font shrinks instead. A smaller
 * font also fits more characters per line, so the text is re-wrapped at
 * the new width rather than just scaled.
 */
function fitCaption(text, { fontSize, maxCharsPerLine }, preferredLines = 3) {
  let lines = wrapCaption(text, maxCharsPerLine);
  let size = fontSize;

  if (lines.length > preferredLines) {
    const scale = Math.max(0.62, preferredLines / lines.length);
    size = Math.round(fontSize * scale);
    lines = wrapCaption(text, Math.round(maxCharsPerLine / scale));
  }

  return { text: lines.join('\n'), lineCount: lines.length, fontSize: size };
}

/**
 * Ken Burns move. Alternating direction keeps a long video from feeling
 * mechanical. `on` is the output frame index, so the zoom is a function
 * of time rather than of source geometry.
 */
function zoomExpr(index) {
  const zoomIn = index % 2 === 0;
  return zoomIn
    ? "'min(1.0+0.00042*on,1.18)'"
    : "'max(1.18-0.00042*on,1.0)'";
}

function buildSceneFilter({ fmt, durationSec, captionFile, caption, font, index, subtitles }) {
  const frames = Math.max(1, Math.round(durationSec * env.render.fps));
  const padW = Math.round(fmt.width * 1.25);
  const padH = Math.round(fmt.height * 1.25);

  const parts = [
    // Cover-fit the source image to an oversized canvas so the zoom has
    // real pixels to work with instead of upscaling a cropped region.
    `scale=${padW}:${padH}:force_original_aspect_ratio=increase`,
    `crop=${padW}:${padH}`,
  ];

  if (env.render.kenBurns) {
    parts.push(
      `zoompan=z=${zoomExpr(index)}:d=${frames}` +
        `:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)'` +
        `:s=${fmt.width}x${fmt.height}:fps=${env.render.fps}`,
    );
  } else {
    parts.push(`scale=${fmt.width}:${fmt.height}`, `fps=${env.render.fps}`);
  }

  // Subtle darkening behind the caption so white text stays readable over
  // bright images. The band is sized to the caption that is actually there.
  if (subtitles && font && caption) {
    const lineHeight = caption.fontSize * 1.28;
    const blockHeight = Math.round(lineHeight * caption.lineCount);
    const pad = Math.round(caption.fontSize * 0.5);
    const baselineY = fmt.subtitle.marginBottom;

    // Careful: inside drawbox, `w`/`h` are the BOX's own dimensions, not the
    // frame's. The frame is `iw`/`ih`. Using `h` here silently clamps the
    // box to the top of the picture.
    parts.push(
      `drawbox=x=0:y=ih-${baselineY + pad + blockHeight}` +
        `:w=iw:h=${blockHeight + pad * 2}:color=black@0.38:t=fill`,
    );
    parts.push(
      `drawtext=fontfile='${escapeFilterPath(font)}'` +
        `:textfile='${escapeFilterPath(captionFile)}'` +
        `:fontsize=${caption.fontSize}` +
        `:fontcolor=white:borderw=6:bordercolor=black@0.9` +
        `:line_spacing=10:text_align=center` +
        `:x=(w-text_w)/2:y=h-${baselineY}-${blockHeight}`,
    );
  }

  parts.push('format=yuv420p');
  return parts.join(',');
}

async function renderScene({ video, scene, fmt, font, tmpDir }) {
  const imageFile = keyToPath(scene.imagePath);
  const audioFile = keyToPath(scene.audioPath);
  const duration = scene.durationSec ?? (await probeDuration(audioFile));

  // Caption text goes through a file so FFmpeg never has to parse quotes,
  // colons or apostrophes out of a filter string. This is the single
  // biggest source of drawtext pain on Windows.
  const captionFile = path.join(tmpDir, `cap-${scene.index}.txt`);
  const caption = fitCaption(scene.narration, fmt.subtitle);
  await fs.writeFile(captionFile, caption.text, 'utf8');

  const clipFile = path.join(tmpDir, `scene-${String(scene.index).padStart(3, '0')}.mp4`);

  await ffmpeg(
    [
      '-loop', '1', '-i', imageFile,
      '-i', audioFile,
      '-filter_complex',
      `[0:v]${buildSceneFilter({
        fmt,
        durationSec: duration,
        captionFile,
        caption,
        font,
        index: scene.index,
        subtitles: video.subtitles,
      })}[v]`,
      '-map', '[v]',
      '-map', '1:a',
      '-t', duration.toFixed(3),
      '-r', String(env.render.fps),
      '-c:v', 'libx264',
      '-preset', 'veryfast',
      '-crf', '21',
      '-pix_fmt', 'yuv420p',
      '-c:a', 'aac',
      '-b:a', '160k',
      '-ar', '44100',
      '-ac', '2',
      '-movflags', '+faststart',
      '-shortest',
      '-y', clipFile,
    ],
    { timeoutMs: 5 * 60_000 },
  );

  return { clipFile, duration };
}

export async function stepAssemble(video, log) {
  video.status = STATUS.ASSEMBLING;
  video.pushLog('info', 'assemble', 'rendering scene clips');
  await video.save();

  const fmt = getFormat(video.format);
  const font = await findFont();
  if (!font) {
    video.pushLog('warn', 'assemble', 'no TTF font found — captions disabled');
  }

  const tmpDir = resolvePath('tmp', `${video._id}`);
  await fs.mkdir(tmpDir, { recursive: true });

  try {
    const clips = [];

    for (const scene of video.scenes) {
      const { clipFile } = await renderScene({ video, scene, fmt, font, tmpDir });
      scene.clipPath = clipFile;
      clips.push(clipFile);

      video.progress = 75 + Math.round(((scene.index + 1) / video.scenes.length) * 20);
      await video.save();
      log.info(`clip ${scene.index + 1}/${video.scenes.length} rendered`);
    }

    // Concat demuxer. Every clip came out of the same encoder settings
    // above, so the streams are compatible and this is a stream copy.
    const listFile = path.join(tmpDir, 'concat.txt');
    const listBody = clips
      .map((c) => `file '${c.split('\\').join('/').split("'").join("'\\''")}'`)
      .join('\n');
    await fs.writeFile(listFile, listBody, 'utf8');

    const outName = `${video._id}.mp4`;
    const outFile = resolvePath('videos', outName);

    try {
      await ffmpeg(
        [
          '-f', 'concat', '-safe', '0', '-i', listFile,
          '-c', 'copy',
          '-movflags', '+faststart',
          '-y', outFile,
        ],
        { timeoutMs: 5 * 60_000 },
      );
    } catch (err) {
      // Stream copy is fussy about timestamps. Re-encoding always works.
      log.warn(`concat copy failed, re-encoding instead: ${err.message}`);
      video.pushLog('warn', 'assemble', 'concat stream-copy failed, re-encoded');
      await ffmpeg(
        [
          '-f', 'concat', '-safe', '0', '-i', listFile,
          '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-pix_fmt', 'yuv420p',
          '-c:a', 'aac', '-b:a', '160k',
          '-movflags', '+faststart',
          '-y', outFile,
        ],
        { timeoutMs: 10 * 60_000 },
      );
    }

    // Poster frame, taken a little way in so it is not a black first frame.
    const thumbName = `${video._id}.jpg`;
    const thumbFile = resolvePath('videos', thumbName);
    await ffmpeg(
      ['-ss', '1', '-i', outFile, '-frames:v', '1', '-q:v', '3', '-y', thumbFile],
      { timeoutMs: 60_000 },
    ).catch(() => log.warn('thumbnail extraction failed (non-fatal)'));

    video.videoPath = toKey('videos', outName);
    video.thumbnailPath = toKey('videos', thumbName);
    video.durationSec = await probeDuration(outFile);
    video.sizeBytes = await statSize(video.videoPath);

    video.status = STATUS.DONE;
    video.progress = 100;
    video.finishedAt = new Date();
    video.pushLog(
      'info',
      'assemble',
      `done — ${video.durationSec.toFixed(1)}s, ${(video.sizeBytes / 1024 / 1024).toFixed(1)} MB`,
    );
    await video.save();

    log.ok(`assembled ${outName} (${video.durationSec.toFixed(1)}s)`);
    return video;
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}
