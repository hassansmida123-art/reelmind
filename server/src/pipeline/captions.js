import fs from 'node:fs/promises';
import path from 'node:path';
import { drawtextSupportsYAlign, escapeFilterPath } from '../utils/ffmpeg.js';
import { loadFontMetrics } from '../utils/fontMetrics.js';

/**
 * Short-form "karaoke" captions.
 *
 * The look is the one short-form editors converged on: two or three words
 * on a single line, bold and uppercase, white with a heavy outline, and a
 * filled accent pill that jumps from word to word as each is spoken.
 *
 * There are no word-level timestamps to work from — the voice step only
 * measures each scene's total audio length with ffprobe — so the timings
 * here are estimated by sharing that measured duration out over the words
 * in proportion to how long each takes to say. That is approximate, but
 * narration is read at an even pace and the pill only has to land within
 * a word's own slot to read as synchronised.
 */

/**
 * Fallback glyph advances per 1000 units, from the Helvetica-Bold
 * metrics. Widths are normally read straight out of the font being
 * rendered (see utils/fontMetrics.js); this table only stands in when
 * that file cannot be parsed, so a caption is still laid out roughly
 * right rather than piling up at x=0.
 */
const ADVANCE = {
  ' ': 278, '!': 333, '"': 474, '#': 556, $: 556, '%': 889, '&': 722, "'": 238,
  '(': 333, ')': 333, '*': 389, '+': 584, ',': 278, '-': 333, '.': 278, '/': 278,
  0: 556, 1: 556, 2: 556, 3: 556, 4: 556, 5: 556, 6: 556, 7: 556, 8: 556, 9: 556,
  ':': 333, ';': 333, '<': 584, '=': 584, '>': 611, '?': 611, '@': 975,
  A: 722, B: 722, C: 722, D: 722, E: 667, F: 611, G: 778, H: 722, I: 278, J: 556,
  K: 722, L: 611, M: 833, N: 722, O: 778, P: 667, Q: 778, R: 722, S: 667, T: 611,
  U: 722, V: 667, W: 944, X: 667, Y: 667, Z: 611,
  '[': 333, ']': 333, '^': 584, _: 556, '`': 333,
  a: 556, b: 611, c: 556, d: 611, e: 556, f: 333, g: 611, h: 611, i: 278, j: 278,
  k: 556, l: 278, m: 889, n: 611, o: 611, p: 611, q: 611, r: 389, s: 556, t: 333,
  u: 611, v: 556, w: 778, x: 556, y: 556, z: 500,
  '{': 389, '|': 280, '}': 389, '~': 584,
  '\u2019': 238, '\u2018': 238, '\u201C': 500, '\u201D': 500, '\u2014': 1000, '\u2013': 556, '\u2026': 1000,
};

/** Accented letters are not in the table; a capital-ish default is closer than zero. */
const DEFAULT_ADVANCE = 700;

/**
 * A function giving the pixel width of a string at a font size.
 *
 * Built from the font's own `hmtx` advances when they can be read, which
 * is what keeps the gaps between words even and each highlight pill
 * sitting tight around its word. Fonts vary by 10% or more in average
 * advance, so this is the difference between a caption that looks typeset
 * and one that looks nudged.
 */
export function makeMeasurer(metrics) {
  if (!metrics) {
    return (text, fontSize) => {
      let units = 0;
      for (const ch of text) units += ADVANCE[ch] ?? DEFAULT_ADVANCE;
      return (units * fontSize) / 1000;
    };
  }

  return (text, fontSize) => {
    let units = 0;
    for (const ch of text) {
      // A code point the font has no glyph for is drawn as .notdef, which
      // is a real box with a real width — fall back rather than count it
      // as zero and let the rest of the line slide left.
      units += metrics.advance(ch.codePointAt(0)) ||
        ((ADVANCE[ch] ?? DEFAULT_ADVANCE) * metrics.unitsPerEm) / 1000;
    }
    return (units * fontSize) / metrics.unitsPerEm;
  };
}

/** Extra weight for the beat a speaker leaves on punctuation. */
const PAUSE = { ',': 1.1, ';': 1.1, ':': 1.1, '.': 2.0, '!': 2.0, '?': 2.0, '\u2026': 2.4 };

const SENTENCE_END = /[.!?\u2026]["')\]]?$/;

/**
 * Share `durationSec` out over the words.
 *
 * A word's share is a fixed per-word cost plus one unit per letter, which
 * tracks speaking time far better than an equal split does — "the" and
 * "extraordinary" are not the same length of sound.
 */
export function estimateWordTimings(narration, durationSec) {
  const words = String(narration).trim().split(/\s+/).filter(Boolean);
  if (words.length === 0 || !(durationSec > 0)) return [];

  const weights = words.map((w) => {
    const letters = w.replace(/[^\p{L}\p{N}]/gu, '').length;
    return 1.7 + letters + (PAUSE[w.at(-1)] ?? 0);
  });

  const total = weights.reduce((a, b) => a + b, 0);
  let at = 0;

  return words.map((word, i) => {
    const start = at;
    at += (weights[i] / total) * durationSec;
    return { word, start, end: at, endsSentence: SENTENCE_END.test(word) };
  });
}

/**
 * Group the timed words into the short lines that go on screen together.
 *
 * A line breaks on whichever comes first: the word count, the usable
 * width, or the end of a sentence — so a new sentence always starts a new
 * line rather than trailing after a full stop.
 */
export function groupIntoLines(timed, { maxWords, maxWidth, fontSize, measure }) {
  const spaceWidth = measure(' ', fontSize);
  const lines = [];
  let current = [];
  let width = 0;

  const flush = () => {
    if (current.length) lines.push(current);
    current = [];
    width = 0;
  };

  for (const entry of timed) {
    const w = measure(entry.word.toUpperCase(), fontSize);
    const added = current.length ? spaceWidth + w : w;

    if (current.length && (current.length >= maxWords || width + added > maxWidth)) flush();

    current.push({ ...entry, width: w });
    width += current.length === 1 ? w : added;

    if (entry.endsSentence) flush();
  }
  flush();

  return lines;
}

/**
 * Lay a line out horizontally, centred on the frame.
 *
 * A word longer than the usable width (a long compound, or a URL) shrinks
 * the whole line rather than running off the edge, so the line stays one
 * line and nothing is ever cut off.
 */
function layoutLine(words, { frameWidth, maxWidth, fontSize, measure }) {
  const spaceWidth = measure(' ', fontSize);
  const natural =
    words.reduce((sum, w) => sum + w.width, 0) + spaceWidth * (words.length - 1);

  const scale = natural > maxWidth ? maxWidth / natural : 1;
  const size = Math.round(fontSize * scale);
  const space = spaceWidth * scale;
  const total = natural * scale;

  let x = (frameWidth - total) / 2;

  const placed = words.map((w) => {
    const width = w.width * scale;
    const at = { ...w, x: Math.round(x), width };
    x += width + space;
    return at;
  });

  return { words: placed, fontSize: size };
}

/**
 * A half-open `enable` window, [start, end).
 *
 * `between()` is inclusive at both ends, so two things timed back to back
 * are both on for the one frame that lands on the boundary — two pills at
 * once, or two caption lines stacked on each other.
 */
const whileBetween = (start, end) => `gte(t,${start.toFixed(3)})*lt(t,${end.toFixed(3)})`;

/**
 * Build the FFmpeg filters for one scene's captions.
 *
 * Returns the filter fragments, in paint order, and writes the word files
 * they read from into `tmpDir`. Text goes through files rather than the
 * filter string so FFmpeg never has to parse apostrophes, colons or
 * backslashes out of a caption — the single biggest source of drawtext
 * pain, especially on Windows.
 */
export async function buildCaptionFilters({ narration, durationSec, fmt, font, tmpDir, sceneIndex }) {
  if (!font || !narration) return [];

  const cfg = fmt.caption;
  const maxWidth = Math.round(fmt.width * cfg.safeWidthRatio);

  const timed = estimateWordTimings(narration, durationSec);
  if (timed.length === 0) return [];

  const metrics = await loadFontMetrics(font);
  const measure = makeMeasurer(metrics);
  const baselineAlign = await drawtextSupportsYAlign();

  // Everything vertical is set off the cap height, because the text is
  // uppercase: that is the only ink there is, so it is what has to sit
  // centred in the pill. Line height and ascender include room for
  // descenders and accents that an all-caps line never uses.
  const capRatio = metrics ? metrics.capHeight / metrics.unitsPerEm : 0.7;

  const lines = groupIntoLines(timed, {
    maxWords: cfg.maxWords,
    maxWidth,
    fontSize: cfg.fontSize,
    measure,
  });

  // Drawn in two passes: every pill first, then every word. FFmpeg applies
  // filters in order, so text written before a later pill would be painted
  // over by it.
  const pills = [];
  const texts = [];
  const files = [];

  const fontArg = escapeFilterPath(font);

  for (const [lineIndex, rawWords] of lines.entries()) {
    const { words, fontSize } = layoutLine(rawWords, {
      frameWidth: fmt.width,
      maxWidth,
      fontSize: cfg.fontSize,
      measure,
    });

    const capHeight = fontSize * capRatio;
    const pillHeight = Math.round(capHeight * 1.72);
    const pillTop = fmt.height - cfg.marginBottom - pillHeight;
    const padX = Math.round(fontSize * 0.27);

    // y_align=baseline puts `y` on the baseline; without it `y` is the top
    // of the ink, which for uppercase is the top of the capitals.
    const textY = Math.round(
      baselineAlign
        ? pillTop + (pillHeight + capHeight) / 2
        : pillTop + (pillHeight - capHeight) / 2,
    );

    // The line stays up for as long as any of its words are being spoken.
    // Half-open so a frame that lands exactly on a boundary does not draw
    // both this line and the next one over each other.
    const lineWindow = whileBetween(words[0].start, words.at(-1).end);

    for (const [wordIndex, w] of words.entries()) {
      const file = path.join(tmpDir, `c${sceneIndex}-${lineIndex}-${wordIndex}.txt`);
      files.push({ file, text: w.word.toUpperCase() });

      const pillX = Math.round(w.x - padX);
      const pillW = Math.round(w.width + padX * 2);

      // drawbox has no corner radius. Two overlapping rectangles, one inset
      // vertically and one horizontally, notch the corners off — at this
      // scale that reads as the rounded pill it is standing in for. The
      // inset has to stay under half of either side, or a one-letter word
      // gives drawbox a negative width.
      const radius = Math.max(
        0,
        Math.min(Math.round(pillHeight * 0.16), Math.floor(pillW / 2) - 1, Math.floor(pillHeight / 2) - 1),
      );
      const spoken = whileBetween(w.start, w.end);

      const pill = (x, y, bw, bh) =>
        `drawbox=x=${x}:y=${y}:w=${bw}:h=${bh}` +
        `:color=${cfg.highlight}:t=fill:enable='${spoken}'`;

      pills.push(pill(pillX, pillTop + radius, pillW, pillHeight - radius * 2));
      pills.push(pill(pillX + radius, pillTop, pillW - radius * 2, pillHeight));

      texts.push(
        `drawtext=fontfile='${fontArg}'` +
          `:textfile='${escapeFilterPath(file)}'` +
          `:expansion=none` +
          `:fontsize=${fontSize}` +
          `:fontcolor=white` +
          (baselineAlign ? ':y_align=baseline' : '') +
          `:borderw=${Math.max(2, Math.round(fontSize * 0.09))}:bordercolor=black@0.92` +
          `:shadowx=0:shadowy=${Math.max(2, Math.round(fontSize * 0.06))}:shadowcolor=black@0.5` +
          `:x=${w.x}` +
          `:y=${textY}` +
          `:enable='${lineWindow}'`,
      );
    }
  }

  await Promise.all(files.map(({ file, text }) => fs.writeFile(file, text, 'utf8')));

  return [...pills, ...texts];
}
