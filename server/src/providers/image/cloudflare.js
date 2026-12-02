import { env } from '../../config/env.js';
import { assertOk, fetchWithTimeout } from '../chain.js';

/**
 * Cloudflare Workers AI. Free tier gives a daily allocation that resets,
 * which suits iterative development well.
 *
 * Response shape is not consistent across models: flux-1-schnell returns
 * JSON with a base64 image, the SDXL family returns raw PNG bytes. Handle both.
 */
export async function cloudflareImage({ prompt, width, height }) {
  const { accountId, apiToken, model } = env.cloudflare;
  const url = `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${model}`;

  const res = await fetchWithTimeout(
    url,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiToken}` },
      body: JSON.stringify({ prompt, width, height, steps: 4 }),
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
    return { buffer: Buffer.from(b64, 'base64'), ext: 'png' };
  }

  const buffer = Buffer.from(await res.arrayBuffer());
  if (buffer.length < 1024) throw new Error(`cloudflare returned only ${buffer.length} bytes`);
  const ext = contentType.includes('jpeg') ? 'jpg' : 'png';
  return { buffer, ext };
}
