import { env, providerConfigured } from '../../config/env.js';
import { runChain } from '../chain.js';
import { aihordeImage } from './aihorde.js';
import { accountStatus, cloudflareImage } from './cloudflare.js';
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

/** Value the API accepts for "use the whole chain", as the client sends it. */
export const AUTO_PROVIDER = 'auto';

/**
 * Per-provider availability, for the picker in the UI and for rejecting a
 * doomed request at submit time instead of three pipeline steps later.
 *
 * Caveat worth knowing: `available` is only as current as this process's
 * knowledge. Cloudflare's exhaustion is learned by being refused once, so a
 * freshly started server reports its accounts ready until something tries
 * them. This reflects what the server knows, not what Cloudflare knows.
 */
export function imageProviderAvailability() {
  return imageProviderNames().filter(name => !env.classroom || name === 'mock').map((name) => {
    const configured = (providerConfigured[name] ?? (() => true))();
    const inChain = env.chains.image.includes(name);

    if (!configured) {
      return { name, configured, inChain, available: false, reason: 'no credentials configured' };
    }

    if (name === 'cloudflare') {
      const accounts = accountStatus();
      const live = accounts.filter((a) => a.available);
      if (accounts.length > 0 && live.length === 0) {
        const resets = accounts.map((a) => a.resetsAt).filter(Boolean).sort();
        const states = [...new Set(accounts.map((a) => a.state))].join(', ');
        return {
          name,
          configured,
          inChain,
          available: false,
          reason: `all ${accounts.length} account(s) unusable (${states})`,
          retryAt: resets[0] ?? null,
        };
      }
      return {
        name,
        configured,
        inChain,
        available: true,
        reason: `${live.length} of ${accounts.length} account(s) ready`,
      };
    }

    return { name, configured, inChain, available: true, reason: 'ready' };
  });
}
