import { env } from '../../config/env.js';
import { assertOk, fetchWithTimeout } from '../chain.js';

/**
 * Hugging Face Inference Providers — FLUX.1-schnell by default.
 *
 * Added because the Cloudflare free tier turned out to be far smaller than
 * it looks: at ~1,880 neurons per lucid-origin image, the 10,000-neuron
 * daily allocation is only about five images, which is not enough to render
 * two videos or to debug a prompt. Pooling more Cloudflare accounts does not
 * fix that arithmetic (and pooling other people's accounts breaks their
 * terms); a second vendor does.
 *
 * schnell is a distilled model built for 4 steps, so it is both the cheapest
 * and the fastest option here. Quality per step is lower than lucid-origin's
 * but the gap at 1024px is small, and unlike neurons, the cost of being
 * wrong once is not a whole day's budget.
 */
export async function huggingfaceImage({ prompt, negativePrompt, width, height, seed }) {
  const { apiKey, model, baseUrl, steps } = env.huggingface;
  if (!apiKey) throw new Error('huggingface has no API key');

  // The router dispatches to whichever provider currently serves the model.
  const url = `${baseUrl}/${model}`;

  const parameters = {
    width,
    height,
    num_inference_steps: steps,
  };
  // schnell is guidance-distilled and ignores both of these; other models on
  // the router (SDXL, SD3) use them, so send them only when they can help.
  if (negativePrompt && !/schnell/i.test(model)) {
    parameters.negative_prompt = negativePrompt;
    parameters.guidance_scale = 7.0;
  }
  if (Number.isFinite(seed)) parameters.seed = seed;

  const res = await fetchWithTimeout(
    url,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'image/*',
        // Without this a cold model returns 503 "currently loading" and the
        // chain gives up on a provider that would have worked in 20s.
        'x-wait-for-model': 'true',
      },
      body: JSON.stringify({ inputs: prompt, parameters }),
    },
    180_000,
  );

  await assertOk(res, 'huggingface');

  const ct = res.headers.get('content-type') ?? '';

  // On some errors the router answers 200 with a JSON body instead of an
  // image, so the content type decides, not the status code.
  if (ct.includes('json')) {
    const text = (await res.text()).slice(0, 300);
    throw new Error(`huggingface returned JSON, not an image: ${text}`);
  }

  const buffer = Buffer.from(await res.arrayBuffer());
  if (buffer.length < 1024) {
    throw new Error(`huggingface returned only ${buffer.length} bytes`);
  }

  return { buffer, ext: ct.includes('png') ? 'png' : 'jpg' };
}
