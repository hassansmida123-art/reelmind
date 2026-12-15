import { env } from '../../config/env.js';
import { runChain } from '../chain.js';
import { elevenlabsVoice } from './elevenlabs.js';
import { mockVoice } from './mock.js';
import { macVoice } from './macos.js';
import { sapiVoice } from './sapi.js';

const registry = {
  elevenlabs: elevenlabsVoice,
  macos: macVoice,
  sapi: sapiVoice,
  mock: mockVoice,
};

/** @returns {Promise<{result:{buffer:Buffer,ext:string},provider:string}>} */
export function generateVoice(args, onAttempt, opts) {
  const order = opts?.order ?? env.chains.voice;
  return runChain({ kind: 'voice', order, registry, args, onAttempt });
}

export const voiceProviderNames = () => Object.keys(registry);
