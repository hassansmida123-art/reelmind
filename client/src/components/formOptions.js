/**
 * What the Create form offers, and its fallbacks.
 *
 * Formats and styles normally come from GET /api/meta. The copies here
 * keep the form and the preview usable while that request is in flight
 * or the API is down, and supply the reference art for each style.
 */
export const DEFAULT_DRAFT = {
  prompt: '',
  format: '9:16',
  style: 'realistic',
  targetSeconds: 45,
  language: 'en',
  subtitles: true,
  imageProvider: 'auto',
  voiceGender: 'female',
};

export const PROMPT_MIN = 3;
export const PROMPT_MAX = 2000;

export const FALLBACK_FORMATS = [
  { key: '9:16', width: 1080, height: 1920 },
  { key: '16:9', width: 1920, height: 1080 },
];

export const FALLBACK_STYLES = [
  { key: 'realistic', label: 'Realistic', blurb: 'Cinematic photography' },
  { key: 'stickman', label: 'Stickman', blurb: 'Simple doodle figures' },
  { key: 'cartoon', label: 'Cartoon', blurb: 'Flat 2D animation' },
  { key: 'anime', label: 'Anime', blurb: 'Cel-shaded animation' },
  { key: 'render3d', label: '3D', blurb: 'Stylised 3D render' },
  { key: 'storybook', label: 'Storybook', blurb: 'Soft watercolour' },
];

export const FORMAT_NAMES = { '9:16': 'Portrait', '16:9': 'Landscape' };
export const LANGUAGES = [{ key: 'en', label: 'English' }, { key: 'fr', label: 'Français' }];
export const VOICES = [{ key: 'female', label: 'Female' }, { key: 'male', label: 'Male' }];

/** Square tile art for the style picker. */
export const styleTile = (key) => `/art/${key}.webp`;

/**
 * Art for the large preview. Realistic uses the cinematic poster, in the
 * cut that matches the frame (tall for portrait, wide for landscape);
 * every other style uses its own tile, so the preview shows that look.
 */
export function stylePreviewArt(key, format = '9:16') {
  if (key !== 'realistic') return styleTile(key);
  return format === '16:9' ? '/art/orbit-wide.webp' : '/art/orbit.webp';
}

const DEMO = { prompt: 'The last orbit', targetSeconds: 15, style: 'realistic' };

/**
 * Offline, one request is special: "The last orbit" at 15s in Realistic
 * renders from the story and art bundled with the app. Anything else
 * gets a template script and placeholder images.
 */
export const isBundledDemo = (draft) => draft.prompt.trim().replace(/[.!]$/, '').toLowerCase() === DEMO.prompt.toLowerCase()
  && draft.targetSeconds === DEMO.targetSeconds
  && draft.style === DEMO.style;

/**
 * Example prompts. The first is the demo: it sets the exact prompt and a
 * short realistic portrait video. The rest only fill in the prompt.
 */
export const EXAMPLES = [
  { label: 'The last orbit', apply: { ...DEMO, format: '9:16' } },
  { label: 'Why cats purr', apply: { prompt: 'why cats purr' } },
  { label: 'Green Sahara', apply: { prompt: 'how the Sahara desert was once green' } },
  { label: 'Blue skies', apply: { prompt: 'the physics behind why the sky is blue' } },
];
