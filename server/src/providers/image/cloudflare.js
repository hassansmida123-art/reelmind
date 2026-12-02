import { env } from '../../config/env.js';
import { assertOk, fetchWithTimeout } from '../chain.js';

/**
 * Cloudflare Workers AI. Free tier gives a daily allocation that resets,
 * which suits iterative development well.
 *
 * Two things vary by model and both will 400 or crash if you get them wrong:
 *
 *   input   flux-1-schnell accepts ONLY { prompt, steps } and rejects
 *           width/height outright ("Additional or unevaluated properties
 *           '/width, /height' not allowed"). It always returns 1024x1024.
 *           The SDXL family does take width/height.
 *
 *   output  flux returns JSON with a base64 image; SDXL returns raw PNG
 *           bytes. Sniff the content type rather than assuming.
 */

const isFluxSchnell = (model) => model.includes('flux-1-schnell');
const isLeonardo = (model) => model.includes('leonardo');

/**
 * Does this model honour an explicit width/height?
 *
 * It matters for more than tidiness: flux-1-schnell only ever returns
 * 1024x1024, and cropping a square to 9:16 discards about 43% of the
 * frame. The Leonardo models generate at the requested aspect, so the
 * composition survives into the video.
 */
export const supportsAspect = (model = env.cloudflare.model) => isLeonardo(model);

export async function cloudflareImage({ prompt, width, height, seed }) {
  const { accountId, apiToken, model } = env.cloudflare;
  const url = `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${model}`;

  // Build the payload the chosen model will actually accept.
  let body;
  if (isFluxSchnell(model)) {
    body = { prompt, steps: 6 };
  } else if (isLeonardo(model)) {
    body = { prompt, width, height, ...(seed === undefined ? {} : { seed }) };
  } else {
    body = { prompt, width, height, num_steps: 20, ...(seed === undefined ? {} : { seed }) };
  }

  const res = await fetchWithTimeout(
    url,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiToken}` },
      body: JSON.stringify(body),
    },
    90_000,
  );

  await assertOk(res, 'cloudflare');

  const contentType = res.headers.get('content-type') ?? '';

  if (contentType.includes('application/json')) {
    const data = await res.json();

    if (data.success === false) {
      const msg = data.errors?.map((e) => e.message).join('; ') || 'unknown error';
      throw new Error(`cloudflare rejected the request: ${msg}`);
    }

    const b64 = data?.result?.image;
    if (!b64) throw new Error('cloudflare returned JSON with no result.image');

    const buffer = Buffer.from(b64, 'base64');
    if (buffer.length < 1024) throw new Error(`cloudflare returned only ${buffer.length} bytes`);

    // flux-1-schnell emits JPEG bytes inside the base64 payload.
    const ext = buffer[0] === 0xff && buffer[1] === 0xd8 ? 'jpg' : 'png';
    return { buffer, ext };
  }

  const buffer = Buffer.from(await res.arrayBuffer());
  if (buffer.length < 1024) throw new Error(`cloudflare returned only ${buffer.length} bytes`);

  return { buffer, ext: contentType.includes('jpeg') ? 'jpg' : 'png' };
}
