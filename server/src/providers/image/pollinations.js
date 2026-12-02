import { assertOk, fetchWithTimeout } from '../chain.js';

/**
 * Keyless public image endpoint. Useful as a free fallback and for getting
 * the pipeline working before any account exists. No uptime guarantee and
 * no formal terms for commercial use — fine for a class project, not
 * something to depend on in production.
 */
export async function pollinationsImage({ prompt, width, height, seed }) {
  // negativePrompt is accepted by the interface but this endpoint has no
  // parameter for it; the style suffix already carries the look.
  const qs = new URLSearchParams({
    width: String(width),
    height: String(height),
    nologo: 'true',
    model: 'flux',
    seed: String(seed ?? Math.floor(Math.random() * 1e6)),
  });

  const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?${qs}`;
  const res = await fetchWithTimeout(url, { headers: { Accept: 'image/*' } }, 120_000);
  await assertOk(res, 'pollinations');

  const buffer = Buffer.from(await res.arrayBuffer());
  if (buffer.length < 1024) throw new Error(`pollinations returned only ${buffer.length} bytes`);

  const ct = res.headers.get('content-type') ?? '';
  return { buffer, ext: ct.includes('png') ? 'png' : 'jpg' };
}
