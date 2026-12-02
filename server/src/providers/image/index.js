import { env } from '../../config/env.js';
import { runChain } from '../chain.js';
import { cloudflareImage } from './cloudflare.js';
import { mockImage } from './mock.js';
import { pollinationsImage } from './pollinations.js';

const registry = {
  cloudflare: cloudflareImage,
  pollinations: pollinationsImage,
  mock: mockImage,
};

/** @returns {Promise<{result:{buffer:Buffer,ext:string},provider:string}>} */
export function generateImage(args, onAttempt) {
  return runChain({ kind: 'image', order: env.chains.image, registry, args, onAttempt });
}

export const imageProviderNames = () => Object.keys(registry);
