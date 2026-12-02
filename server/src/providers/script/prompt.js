/**
 * One prompt + one schema shared by every script provider, so swapping
 * models never changes the shape of what the pipeline receives.
 */

export const sceneCountFor = (targetSeconds) =>
  Math.max(3, Math.min(20, Math.round(targetSeconds / 6)));

export function buildScriptPrompt({ prompt, targetSeconds, format, language, styleHint }) {
  const scenes = sceneCountFor(targetSeconds);
  const orientation = format === '9:16' ? 'vertical (portrait)' : 'horizontal (landscape)';
  const styleLine = styleHint ? `
- VISUAL STYLE: ${styleHint}` : '';

  return `You are a short-form video scriptwriter. Write a ${targetSeconds}-second ${orientation} video about:

"${prompt}"

Rules:
- Exactly ${scenes} scenes.
- Each scene's "narration" is ONE spoken sentence, 10-22 words, written to be read aloud. No stage directions, no emoji, no markdown.
- "imagePrompt" describes a single still image for that scene. Be concrete and visual. No text or words in the image. 15-35 words.${styleLine}
- "onScreenText" is a 2-5 word caption for that scene.
- The first scene must hook the viewer in the first sentence.
- The last scene must land a conclusion, not trail off.
- Write the narration in this language: ${language}.

Return ONLY valid JSON, no code fences, matching exactly:
{"title":"...","scenes":[{"narration":"...","imagePrompt":"...","onScreenText":"..."}]}`;
}

/** Gemini responseSchema / OpenAI json_schema share this shape. */
export const SCRIPT_JSON_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    scenes: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          narration: { type: 'string' },
          imagePrompt: { type: 'string' },
          onScreenText: { type: 'string' },
        },
        required: ['narration', 'imagePrompt', 'onScreenText'],
      },
    },
  },
  required: ['title', 'scenes'],
};

/** Models love wrapping JSON in prose or fences. Dig it out. */
export function extractJson(text) {
  if (!text || typeof text !== 'string') throw new Error('empty model response');

  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1] : text;

  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error(`no JSON object found in response: ${text.slice(0, 160)}`);
  }

  try {
    return JSON.parse(candidate.slice(start, end + 1));
  } catch (err) {
    throw new Error(`model returned malformed JSON: ${err.message}`);
  }
}

/** Reject anything the renderer could not actually use. */
export function validateScript(raw, { minScenes = 2 } = {}) {
  if (!raw || typeof raw !== 'object') throw new Error('script is not an object');
  if (!Array.isArray(raw.scenes)) throw new Error('script.scenes is not an array');

  const scenes = raw.scenes
    .map((s, i) => ({
      index: i,
      narration: String(s?.narration ?? '').trim(),
      imagePrompt: String(s?.imagePrompt ?? s?.image_prompt ?? '').trim(),
      onScreenText: String(s?.onScreenText ?? s?.on_screen_text ?? '').trim(),
    }))
    .filter((s) => s.narration && s.imagePrompt);

  if (scenes.length < minScenes) {
    throw new Error(`only ${scenes.length} usable scene(s), need at least ${minScenes}`);
  }

  return {
    title: String(raw.title ?? '').trim().slice(0, 120) || 'Untitled',
    scenes: scenes.map((s, i) => ({ ...s, index: i })),
  };
}
