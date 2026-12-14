import fs from 'node:fs/promises';

/**
 * Minimal TrueType/OpenType metrics reader — just enough to answer "how
 * wide is this string at this size".
 *
 * Captions draw each word as its own drawtext at an explicit x, because
 * FFmpeg cannot tell one drawtext how wide the one before it came out.
 * That means the widths have to be known before the filter graph is
 * built, and guessing them from a generic metrics table puts the gaps
 * and the highlight pills visibly off — fonts differ by 10% or more in
 * average advance. Reading `hmtx` out of the font that will actually be
 * used makes the layout exact instead.
 *
 * Only the tables needed for advances and for vertical placement are
 * parsed (`head`, `hhea`, `cmap`, `hmtx`, `OS/2`). Anything unparseable
 * returns null and the caller falls back to its own estimate rather than
 * failing a render.
 */

const u16 = (b, o) => b.readUInt16BE(o);
const i16 = (b, o) => b.readInt16BE(o);
const u32 = (b, o) => b.readUInt32BE(o);

/** TrueType collections (.ttc) hold several fonts; the first one will do. */
function sfntOffset(buf) {
  return buf.toString('latin1', 0, 4) === 'ttcf' ? u32(buf, 12) : 0;
}

function tableDirectory(buf) {
  const base = sfntOffset(buf);
  const numTables = u16(buf, base + 4);
  const tables = new Map();

  for (let i = 0; i < numTables; i += 1) {
    const rec = base + 12 + i * 16;
    tables.set(buf.toString('latin1', rec, rec + 4), {
      offset: u32(buf, rec + 8),
      length: u32(buf, rec + 12),
    });
  }
  return tables;
}

/**
 * Pick the best Unicode `cmap` subtable: a full-repertoire format 12 if
 * the font has one, otherwise the usual BMP format 4.
 */
function findCmapSubtable(buf, cmapOffset) {
  const count = u16(buf, cmapOffset + 2);
  let best = null;

  for (let i = 0; i < count; i += 1) {
    const rec = cmapOffset + 4 + i * 8;
    const platform = u16(buf, rec);
    const encoding = u16(buf, rec + 2);
    const offset = cmapOffset + u32(buf, rec + 4);
    const format = u16(buf, offset);

    const unicode =
      (platform === 3 && (encoding === 1 || encoding === 10)) || platform === 0;
    if (!unicode) continue;

    const rank = format === 12 ? 2 : format === 4 ? 1 : 0;
    if (rank && (!best || rank > best.rank)) best = { offset, format, rank };
  }
  return best;
}

function lookupFormat4(buf, offset, code) {
  if (code > 0xffff) return 0;

  const segCount = u16(buf, offset + 6) / 2;
  const ends = offset + 14;
  const starts = ends + segCount * 2 + 2;
  const deltas = starts + segCount * 2;
  const rangeOffsets = deltas + segCount * 2;

  for (let s = 0; s < segCount; s += 1) {
    if (code > u16(buf, ends + s * 2)) continue;
    if (code < u16(buf, starts + s * 2)) return 0;

    const rangeOffset = u16(buf, rangeOffsets + s * 2);
    if (rangeOffset === 0) {
      return (code + u16(buf, deltas + s * 2)) & 0xffff;
    }

    const glyphAt =
      rangeOffsets + s * 2 + rangeOffset + (code - u16(buf, starts + s * 2)) * 2;
    if (glyphAt + 1 >= buf.length) return 0;

    const glyph = u16(buf, glyphAt);
    return glyph === 0 ? 0 : (glyph + u16(buf, deltas + s * 2)) & 0xffff;
  }
  return 0;
}

function lookupFormat12(buf, offset, code) {
  const groups = u32(buf, offset + 12);

  // Groups are sorted by start code, so this is a binary search.
  let lo = 0;
  let hi = groups - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const g = offset + 16 + mid * 12;
    const start = u32(buf, g);
    const end = u32(buf, g + 4);

    if (code < start) hi = mid - 1;
    else if (code > end) lo = mid + 1;
    else return u32(buf, g + 8) + (code - start);
  }
  return 0;
}

function parse(buf) {
  const tables = tableDirectory(buf);
  const head = tables.get('head');
  const hhea = tables.get('hhea');
  const hmtx = tables.get('hmtx');
  const cmap = tables.get('cmap');
  if (!head || !hhea || !hmtx || !cmap) return null;

  const unitsPerEm = u16(buf, head.offset + 18);
  const numHMetrics = u16(buf, hhea.offset + 34);
  if (!unitsPerEm || !numHMetrics) return null;

  const ascent = i16(buf, hhea.offset + 4);
  const descent = -i16(buf, hhea.offset + 6);

  // sCapHeight only exists from OS/2 version 2. Without it, 0.7em is the
  // usual proportion for a Latin face and is close enough to centre on.
  const os2 = tables.get('OS/2');
  const capHeight =
    os2 && u16(buf, os2.offset) >= 2 && os2.length >= 90
      ? i16(buf, os2.offset + 88) || Math.round(unitsPerEm * 0.7)
      : Math.round(unitsPerEm * 0.7);

  const sub = findCmapSubtable(buf, cmap.offset);
  if (!sub) return null;

  const lastAdvance = u16(buf, hmtx.offset + (numHMetrics - 1) * 4);
  const cache = new Map();

  /** Advance of one code point, in font units. 0 means "not in this font". */
  const advance = (code) => {
    const hit = cache.get(code);
    if (hit !== undefined) return hit;

    const glyph =
      sub.format === 12
        ? lookupFormat12(buf, sub.offset, code)
        : lookupFormat4(buf, sub.offset, code);

    // Glyphs past numHMetrics are monospaced tail entries that all share
    // the last recorded advance — that is what the table's design means.
    let width = 0;
    if (glyph) {
      width =
        glyph < numHMetrics ? u16(buf, hmtx.offset + glyph * 4) : lastAdvance;
    }

    cache.set(code, width);
    return width;
  };

  return { unitsPerEm, ascent, descent, capHeight, advance };
}

const loaded = new Map();

/**
 * Metrics for a font file, or null if it cannot be read. Parsed once per
 * path — a render asks for the same font hundreds of times.
 */
export async function loadFontMetrics(file) {
  if (loaded.has(file)) return loaded.get(file);

  let metrics = null;
  try {
    metrics = parse(await fs.readFile(file));
  } catch {
    metrics = null;
  }

  loaded.set(file, metrics);
  return metrics;
}
