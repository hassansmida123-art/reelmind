import { env } from '../../config/env.js';
import { assertOk, fetchWithTimeout } from '../chain.js';
import { SCRIPT_JSON_SCHEMA, buildScriptPrompt, extractJson, validateScript } from './prompt.js';

/** Google AI Studio free tier. Native structured output via responseSchema. */
export async function geminiScript(args) {
  const { model, apiKey } = env.gemini;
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
    45_000,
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
