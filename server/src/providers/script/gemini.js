import { env } from '../../config/env.js';
import { assertOk, fetchWithTimeout } from '../chain.js';
import { SCRIPT_JSON_SCHEMA, buildScriptPrompt, extractJson, validateScript } from './prompt.js';

/** Google AI Studio free tier. Native structured output via responseSchema. */
export async function geminiScript(args) {
  const { model, apiKeys } = env.gemini;
  if (apiKeys.length === 0) throw new Error('gemini has no API key');

  // Try each configured key before giving up. A 429 on one key is worth
  // retrying on the next; a 400 (bad request) would fail identically on
  // all of them, so stop at the first error that is not key-specific.
  let lastErr;
  for (const [i, apiKey] of apiKeys.entries()) {
    try {
      return await callGemini(args, model, apiKey);
    } catch (err) {
      lastErr = err;
      const retryable = /HTTP (429|401|403|500|503)/.test(err.message);
      if (!retryable || i === apiKeys.length - 1) throw err;
    }
  }
  throw lastErr;
}

async function callGemini(args, model, apiKey) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

  const res = await fetchWithTimeout(
    url,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: buildScriptPrompt(args) }] }],
        generationConfig: {
          temperature: 0.9,
          responseMimeType: 'application/json',
          responseSchema: SCRIPT_JSON_SCHEMA,
        },
      }),
    },
    120_000,
  );

  await assertOk(res, 'gemini');
  const data = await res.json();

  const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text).join('') ?? '';
  if (!text) {
    const reason = data?.candidates?.[0]?.finishReason ?? data?.promptFeedback?.blockReason ?? 'unknown';
    throw new Error(`gemini returned no text (finishReason: ${reason})`);
  }

  return validateScript(extractJson(text));
}
