/**
 * Output presets. Both are 1080-class so the FFmpeg filter chain and
 * the font sizes stay comparable between them.
 */
export const FORMATS = {
  '9:16': {
    key: '9:16',
    label: 'Vertical — Shorts / Reels / TikTok',
    width: 1080,
    height: 1920,
    // Subtitles sit above the lower third so platform UI doesn't cover them.
    subtitle: { fontSize: 58, marginBottom: 480, maxCharsPerLine: 28 },
    imageAspect: '1024x1792',
  },
  '16:9': {
    key: '16:9',
    label: 'Horizontal — YouTube / explainer',
    width: 1920,
    height: 1080,
    subtitle: { fontSize: 46, marginBottom: 110, maxCharsPerLine: 52 },
    imageAspect: '1792x1024',
  },
};

export const getFormat = (key) => FORMATS[key] ?? FORMATS['9:16'];
export const listFormats = () => Object.values(FORMATS).map(({ key, label, width, height }) => ({ key, label, width, height }));
