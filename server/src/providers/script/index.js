import { env } from '../../config/env.js';
import { runChain } from '../chain.js';
import { geminiScript } from './gemini.js';
import { mockScript } from './mock.js';
import { makeOpenAiCompatibleScript } from './openaiCompatible.js';

const registry = {
  gemini: geminiScript,

  groq: (args) =>
    makeOpenAiCompatibleScript({
      baseUrl: 'https://api.groq.com/openai/v1',
      apiKey: env.groq.apiKey,
      model: env.groq.model,
      label: 'groq',
    })(args),

  openrouter: (args) =>
    makeOpenAiCompatibleScript({
      baseUrl: 'https://openrouter.ai/api/v1',
      apiKey: env.openrouter.apiKey,
      model: env.openrouter.model,
      label: 'openrouter',
      extraHeaders: { 'X-Title': 'ReelMind' },
    })(args),

  // OpenCode Zen — OpenAI-compatible gateway in front of ~70 models.
  // Pay-as-you-go: returns 402 until the account has credit, and the
  // "-free" models are app-only and return 429 over the API.
  opencode: (args) =>
    makeOpenAiCompatibleScript({
      baseUrl: env.opencode.baseUrl,
      apiKey: env.opencode.apiKey,
      model: env.opencode.model,
      label: 'opencode',
    })(args),

  mock: mockScript,
};

/** @returns {Promise<{result:{title:string,scenes:Array},provider:string}>} */
export function generateScript(args, onAttempt, opts) {
  const order = opts?.order ?? env.chains.script;
  return runChain({ kind: 'script', order, registry, args, onAttempt });
}

export const scriptProviderNames = () => Object.keys(registry);
