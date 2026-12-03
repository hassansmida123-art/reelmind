/**
 * Visual styles.
 *
 * A style has to reach the pipeline in two places or the output fights
 * itself:
 *
 *   scriptHint  steers what the script model WRITES as each scene's
 *               imagePrompt. Asking for stick figures while the model is
 *               writing "shallow depth of field, 35mm" produces a muddle.
 *   suffix      is appended at generation time, so the look stays
 *               consistent even when the script model drifts or the
 *               offline mock writer is in use.
 *
 * `negative` is sent only to models that accept a negative prompt.
 */

export const STYLES = {
  realistic: {
    key: 'realistic',
    label: 'Realistic',
    blurb: 'Cinematic photography',
    emoji: '📷',
    suffix:
      'photorealistic, cinematic photography, natural lighting, shallow depth of field, ' +
      '35mm film, highly detailed, no text, no watermark',
    negative: 'cartoon, illustration, drawing, anime, text, watermark, low quality',
    scriptHint:
      'Image prompts should read like photography briefs: real subjects, real places, ' +
      'specific lighting and camera framing.',
  },

  stickman: {
    key: 'stickman',
    label: 'Stickman',
    blurb: 'Simple doodle figures',
    emoji: '🏃',
    // "childlike" was removed as a precaution: Cloudflare's safety classifier
    // rejected two stickman scenes as NSFW and words pairing a child with a
    // drawn figure are a common trigger. NOT confirmed as the cause — the
    // quota ran out before it could be isolated. See TODO in the README.
    suffix:
      'simple black stick figure doodle on a plain white background, thick black marker ' +
      'lines, minimal hand-drawn line art, flat, no shading, no color, no text, no watermark',
    negative:
      'photo, photorealistic, 3d render, detailed, shading, gradient, color, text, watermark',
    scriptHint:
      'Image prompts must describe VERY simple scenes that work as stick figure doodles: ' +
      'one or two stick people doing one clear action, plus at most one simple prop drawn ' +
      'as basic shapes. No textures, no lighting, no camera terms, no scenery detail.',
  },

  cartoon: {
    key: 'cartoon',
    label: 'Cartoon',
    blurb: 'Flat 2D animation',
    emoji: '🎨',
    suffix:
      'flat 2D cartoon illustration, bold clean outlines, vibrant saturated colours, ' +
      'simple geometric shapes, modern vector art style, no text, no watermark',
    negative: 'photo, photorealistic, 3d render, gritty, text, watermark',
    scriptHint:
      'Image prompts should describe playful cartoon scenes with clear, readable subjects ' +
      'and bold simple compositions. Avoid photographic or camera language.',
  },

  anime: {
    key: 'anime',
    label: 'Anime',
    blurb: 'Cel-shaded animation',
    emoji: '🌸',
    suffix:
      'anime illustration, cel shaded, clean linework, expressive characters, ' +
      'vibrant colour palette, studio animation quality, no text, no watermark',
    negative: 'photo, photorealistic, 3d render, western cartoon, text, watermark',
    scriptHint:
      'Image prompts should describe anime scenes: expressive characters, dramatic framing, ' +
      'strong colour mood. Avoid photographic camera language.',
  },

  render3d: {
    key: 'render3d',
    label: '3D',
    blurb: 'Stylised 3D render',
    emoji: '🧊',
    suffix:
      'stylised 3D rendered animation still, soft global illumination, rounded friendly ' +
      'shapes, glossy materials, bright colour palette, no text, no watermark',
    negative: 'photo, 2d, flat illustration, sketch, text, watermark',
    scriptHint:
      'Image prompts should describe scenes as a 3D animated film would stage them: ' +
      'rounded stylised objects and characters, clear staging, bright friendly lighting.',
  },

  storybook: {
    key: 'storybook',
    label: 'Storybook',
    blurb: 'Soft watercolour',
    emoji: '📖',
    suffix:
      'soft watercolour painting, textured paper, gentle colour washes, hand painted ' +
      "children's storybook illustration, warm and calm, no text, no watermark",
    negative: 'photo, photorealistic, 3d render, harsh contrast, text, watermark',
    scriptHint:
      'Image prompts should describe gentle, illustrative scenes suited to a watercolour ' +
      'storybook. Avoid photographic or technical camera language.',
  },
};

export const DEFAULT_STYLE = 'realistic';

export const getStyle = (key) => STYLES[key] ?? STYLES[DEFAULT_STYLE];

export const styleKeys = () => Object.keys(STYLES);

export const listStyles = () =>
  Object.values(STYLES).map(({ key, label, blurb, emoji }) => ({ key, label, blurb, emoji }));

/**
 * Combine a scene's own prompt with its style.
 * The scene's subject leads; the style qualifies it.
 */
export function applyStyle(imagePrompt, styleKey) {
  const style = getStyle(styleKey);
  const base = imagePrompt.trim().replace(/[,\s]+$/, '');
  return `${base}, ${style.suffix}`;
}
