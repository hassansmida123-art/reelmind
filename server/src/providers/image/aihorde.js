import { env } from '../../config/env.js';
import { assertOk, fetchWithTimeout } from '../chain.js';
import { makeLogger } from '../../utils/logger.js';

const log = makeLogger('aihorde');
const BASE = 'https://aihorde.net/api/v2';

// The horde asks every client to identify itself so misbehaving ones can be
// traced. This is sent on every request.
const CLIENT_AGENT = 'ReelMind:0.1:class-project';

/**
 * Different models per visual style.
 *
 * This is the one thing AI Horde gives us that no single-model API can: a
 * few hundred community models, so "anime" and "realistic" can each run on
 * something actually trained for it, instead of one general model nudged by
 * prompt suffixes. Names must match the horde's registry exactly — check
 * with GET /status/models?type=image, since community models come and go.
 */
const STYLE_MODELS = {
  realistic: ["ICBINP - I Can't Believe It's Not Photography", 'Juggernaut XL', 'Deliberate'],
  render3d: ['AlbedoBase XL (SDXL)', 'Juggernaut XL', 'Deliberate'],
  anime: ['Nova Anime XL', 'Anything v5', 'Flat-2D Animerge'],
  cartoon: ['Flat-2D Animerge', 'Rev Animated', 'Dreamshaper'],
  storybook: ['Dreamshaper', 'Rev Animated', 'Deliberate'],
  stickman: ['Deliberate', 'Dreamshaper', 'stable_diffusion'],
};

const DEFAULT_MODELS = ['Deliberate', 'stable_diffusion'];

/** The horde requires both dimensions to be multiples of 64. */
const floor64 = (n) => Math.max(64, Math.floor(n / 64) * 64);

/**
 * Fit the requested size inside the horde's free-tier limit.
 *
 * Two separate constraints are at work, and only the second is obvious:
 *
 *  1. The pipeline asks for 1350x2400 (output size plus Ken Burns
 *     headroom), which no worker will produce directly.
 *  2. Above 576x576 — and this is an AREA limit of 331,776 pixels, not a
 *     per-edge one — the horde refuses the job unless the account already
 *     holds the kudos for it. Measured: 448x768 (344k px) is rejected,
 *     384x640 (246k px) costs 10 kudos including the x4 upscale.
 *
 * So generate small, stay under the area cap, and let the server-side
 * RealESRGAN x4 pass make up the difference — 384x704 upscales to
 * 1536x2816, still comfortably above the 1080x1920 output. The upscale
 * costs about 2 extra kudos, which is the best value on offer here.
 *
 * Both edges must be multiples of 64, which at these small sizes is a
 * coarse grid — scaling down and rounding each edge independently skews
 * the aspect ratio badly (1350x2400 lands on 384x768, a 0.50 ratio against
 * the 0.5625 we asked for, so an eighth of the frame gets cropped away).
 * Searching the grid instead finds the pair that is closest in aspect and,
 * among equals, the largest. It is a few dozen iterations, once per image.
 */
function fitToHorde(width, height, maxPixels) {
  const targetAspect = width / height;

  // Aspect is not the only thing that matters: diffusion models are trained
  // at a native resolution (512 for SD1.5, 1024 for SDXL) and degrade badly
  // below it, so the smallest well-proportioned box is a bad trade. Allow a
  // few percent of aspect error — invisible once Ken Burns crops to fill —
  // and spend what that buys on pixels.
  const TOLERANCE = 0.05;

  const candidates = [];
  for (let w = 64; w <= 1024; w += 64) {
    for (let h = 64; h <= 1024; h += 64) {
      const area = w * h;
      if (area > maxPixels) continue;
      candidates.push({ width: w, height: h, area, err: Math.abs(w / h - targetAspect) / targetAspect });
    }
  }
  if (candidates.length === 0) return { width: floor64(width), height: floor64(height) };

  const withinTolerance = candidates.filter((c) => c.err <= TOLERANCE);
  const pool = withinTolerance.length > 0 ? withinTolerance : candidates;

  // Largest area inside the tolerance band; closest aspect if nothing fits.
  return pool.reduce((best, c) =>
    withinTolerance.length > 0
      ? c.area > best.area ? c : best
      : c.err < best.err ? c : best,
  );
}

export async function aihordeImage({ prompt, negativePrompt, width, height, seed, style }) {
  const { apiKey, maxPixels, steps, postProcess, pollMs, maxWaitMs } = env.aihorde;
  if (!apiKey) throw new Error('aihorde has no API key');

  const models = STYLE_MODELS[style] ?? DEFAULT_MODELS;
  const size = fitToHorde(width, height, maxPixels);

  const headers = {
    apikey: apiKey,
    'Content-Type': 'application/json',
    'Client-Agent': CLIENT_AGENT,
  };

  const params = {
    sampler_name: 'k_euler_a',
    cfg_scale: 7,
    width: size.width,
    height: size.height,
    steps,
    n: 1,
  };
  // The horde takes the negative prompt inline, after "###", rather than as
  // its own field.
  const fullPrompt = negativePrompt ? `${prompt} ### ${negativePrompt}` : prompt;
  if (Number.isFinite(seed)) params.seed = String(seed);
  if (postProcess) params.post_processing = [postProcess];

  // ── submit ──────────────────────────────────────────────────────────
  const sub = await fetchWithTimeout(
    `${BASE}/generate/async`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify({
        prompt: fullPrompt,
        params,
        models,
        nsfw: false,
        censor_nsfw: true,
        // Deliver via R2 link rather than inline base64; the horde charges
        // less kudos for it and it keeps the JSON small.
        r2: true,
      }),
    },
    60_000,
  );
  await assertOk(sub, 'aihorde submit');
  const { id, kudos } = await sub.json();
  log.info(`queued ${id} — ${models[0]} at ${size.width}x${size.height}, ~${kudos} kudos`);

  // ── poll ────────────────────────────────────────────────────────────
  // Unlike every other provider here, the horde is asynchronous: volunteers'
  // GPUs pick jobs up, so completion time depends on who is online.
  const started = Date.now();
  let done = false;

  while (Date.now() - started < maxWaitMs) {
    await new Promise((r) => setTimeout(r, pollMs));

    const chk = await fetchWithTimeout(
      `${BASE}/generate/check/${id}`,
      { headers: { 'Client-Agent': CLIENT_AGENT } },
      30_000,
    );
    await assertOk(chk, 'aihorde check');
    const st = await chk.json();

    if (st.faulted) throw new Error('aihorde: every worker failed this request');
    if (!st.is_possible) {
      throw new Error('aihorde: no worker can serve this request (model or size unavailable)');
    }
    if (st.done) {
      done = true;
      break;
    }
  }

  if (!done) {
    // Leaving it queued would burn a volunteer's GPU on a result nobody
    // will collect.
    await fetch(`${BASE}/generate/status/${id}`, {
      method: 'DELETE',
      headers: { 'Client-Agent': CLIENT_AGENT },
    }).catch(() => {});
    throw new Error(`aihorde: still queued after ${Math.round(maxWaitMs / 1000)}s, cancelled`);
  }

  // ── collect ─────────────────────────────────────────────────────────
  const stRes = await fetchWithTimeout(
    `${BASE}/generate/status/${id}`,
    { headers: { 'Client-Agent': CLIENT_AGENT } },
    60_000,
  );
  await assertOk(stRes, 'aihorde status');
  const data = await stRes.json();

  const gen = data.generations?.[0];
  if (!gen?.img) throw new Error('aihorde returned no image');
  if (gen.censored) throw new Error('aihorde: result was censored by the worker');

  const imgRes = await fetchWithTimeout(gen.img, {}, 90_000);
  await assertOk(imgRes, 'aihorde download');
  const buffer = Buffer.from(await imgRes.arrayBuffer());
  if (buffer.length < 1024) throw new Error(`aihorde returned only ${buffer.length} bytes`);

  log.ok(`${gen.model} via ${gen.worker_name} — ${(buffer.length / 1024).toFixed(0)} KB`);

  // R2 delivery is WebP. FFmpeg reads it, so no conversion is needed here.
  const ct = imgRes.headers.get('content-type') ?? '';
  const ext = ct.includes('png') ? 'png' : ct.includes('jpeg') ? 'jpg' : 'webp';
  return { buffer, ext };
}
