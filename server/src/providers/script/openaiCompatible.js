import { assertOk, fetchWithTimeout } from '../chain.js';
import { buildScriptPrompt, extractJson, validateScript } from './prompt.js';

/**
 * Groq, OpenRouter, Together, Cerebras, local Ollama — they all speak the
 * OpenAI /chat/completions dialect, so one implementation covers them.
 * Add a new vendor by adding a config entry, not a new file.
 */
export function makeOpenAiCompatibleScript({
  baseUrl,
  apiKey,
  model,
  label,
  extraHeaders = {},
  // Hosted gateways answer in a few seconds. A local model on CPU can take
  // minutes, so each provider sets its own ceiling.
  timeoutMs = 45_000,
}) {
  return async function script(args) {
    const res = await fetchWithTimeout(
      `${baseUrl}/chat/completions`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          // Local servers need no key; sending "Bearer undefined" makes
          // some of them reject the request outright.
          ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
          ...extraHeaders,
        },
        body: JSON.stringify({
          model,
          temperature: 0.9,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: 'You reply with valid JSON only. No prose, no code fences.' },
            { role: 'user', content: buildScriptPrompt(args) },
          ],
        }),
      },
      timeoutMs,
    );

    await assertOk(res, label);
    const data = await res.json();

    const text = data?.choices?.[0]?.message?.content ?? '';
    if (!text) throw new Error(`${label} returned no message content`);

    return validateScript(extractJson(text));
  };
}
