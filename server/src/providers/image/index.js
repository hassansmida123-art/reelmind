import { env } from '../../config/env.js';
import { runChain } from '../chain.js';
import { aihordeImage } from './aihorde.js';
import { cloudflareImage } from './cloudflare.js';
import { huggingfaceImage } from './huggingface.js';
import { mockImage } from './mock.js';
import { pollinationsImage } from './pollinations.js';

const registry = {
  aihorde: aihordeImage,
  cloudflare: cloudflareImage,
  huggingface: huggingfaceImage,
  pollinations: pollinationsImage,
  mock: mockImage,
};

/** @returns {Promise<{result:{buffer:Buffer,ext:string},provider:string}>} */
export function generateImage(args, onAttempt, opts) {
  const order = opts?.order ?? env.chains.image;
  return runChain({ kind: 'image', order, registry, args, onAttempt });
}

export const imageProviderNames = () => Object.keys(registry);
