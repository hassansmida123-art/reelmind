import { env } from '../../config/env.js';
import { assertOk, fetchWithTimeout } from '../chain.js';

/**
 * ElevenLabs text-to-speech.
 *
 * The free tier is small — on the order of ten minutes of audio per month —
 * and every test render spends from it. Keep "elevenlabs" out of
 * VOICE_PROVIDERS while you are iterating, and put it back for the final
 * render. Check their current limits and licence terms yourself before
 * using any output beyond coursework.
 */
export async function elevenlabsVoice({ text, gender = 'female' }) {
  const { apiKey, voices, model } = env.elevenlabs;
  const voiceId = voices[gender] ?? voices.female;
  const url = `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}?output_format=mp3_44100_128`;

  const res = await fetchWithTimeout(
    url,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'xi-api-key': apiKey, Accept: 'audio/mpeg' },
      body: JSON.stringify({
        text,
        model_id: model,
        voice_settings: { stability: 0.5, similarity_boost: 0.75, speed: 1.0 },
      }),
    },
    90_000,
  );

  await assertOk(res, 'elevenlabs');

  const buffer = Buffer.from(await res.arrayBuffer());
  if (buffer.length < 512) throw new Error(`elevenlabs returned only ${buffer.length} bytes`);

  return { buffer, ext: 'mp3' };
}
