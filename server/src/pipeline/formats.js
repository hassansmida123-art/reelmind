/**
 * Output presets. Both are 1080-class so the FFmpeg filter chain and
 * the font sizes stay comparable between them.
 *
 * `caption` drives the karaoke captions in pipeline/captions.js:
 *   fontSize       base size; a line only shrinks if it cannot fit
 *   maxWords       words on screen at once
 *   marginBottom   gap from the bottom of the frame to the caption line
 *   safeWidthRatio fraction of the frame width a line may use
 *   highlight      fill of the pill behind the word being spoken
 */
export const FORMATS = {
  '9:16': {
    key: '9:16',
    label: 'Vertical — Shorts / Reels / TikTok',
    width: 1080,
    height: 1920,
    // Captions sit above the lower third so platform UI doesn't cover them.
    caption: {
      fontSize: 72,
      maxWords: 3,
      marginBottom: 470,
      safeWidthRatio: 0.86,
      highlight: '0x7C3AED',
    },
    imageAspect: '1024x1792',
  },
  '16:9': {
    key: '16:9',
    label: 'Horizontal — YouTube / explainer',
    width: 1920,
    height: 1080,
    caption: {
      fontSize: 62,
      maxWords: 4,
      marginBottom: 130,
      safeWidthRatio: 0.78,
      highlight: '0x7C3AED',
    },
    imageAspect: '1792x1024',
  },
};

export const getFormat = (key) => FORMATS[key] ?? FORMATS['9:16'];
export const listFormats = () => Object.values(FORMATS).map(({ key, label, width, height }) => ({ key, label, width, height }));
