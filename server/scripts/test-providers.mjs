/**
 * Hit each configured provider once and report what came back.
 *
 *   npm run test:providers
 *
 * Deliberately frugal: the ElevenLabs probe sends a handful of characters
 * because its free tier is measured in minutes per month and every test
 * spends from it. The remaining quota is printed so you can see the cost.
 *
 * Nothing here is called by the app — it is a diagnostic you run by hand.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { env, providerConfigured, SERVER_ROOT } from '../src/config/env.js';
import { generateScript } from '../src/providers/script/index.js';
import { generateImage } from '../src/providers/image/index.js';
import { generateVoice } from '../src/providers/voice/index.js';
import { probeDuration } from '../src/utils/ffmpeg.js';

const OUT = path.join(SERVER_ROOT, 'storage', 'tmp', 'provider-test');
await fs.mkdir(OUT, { recursive: true });

const pass = (m) => console.log(`  \x1b[32mPASS\x1b[0m  ${m}`);
const fail = (m) => console.log(`  \x1b[31mFAIL\x1b[0m  ${m}`);
const skip = (m) => console.log(`  \x1b[90mSKIP\x1b[0m  ${m}`);
const head = (m) => console.log(`\n\x1b[1m${m}\x1b[0m\n${'-'.repeat(62)}`);

const results = [];
const record = (name, ok, detail) => {
  results.push({ name, ok });
  (ok ? pass : fail)(`${name.padEnd(14)} ${detail}`);
};

/** ElevenLabs tells you how much of the free tier is left. Worth knowing. */
async function elevenlabsQuota() {
  if (!env.elevenlabs.apiKey) return null;
  try {
    const res = await fetch('https://api.elevenlabs.io/v1/user/subscription', {
      headers: { 'xi-api-key': env.elevenlabs.apiKey },
    });
    if (!res.ok) return { error: `HTTP ${res.status}` };
    const d = await res.json();
    return {
      tier: d.tier,
      used: d.character_count,
      limit: d.character_limit,
      left: d.character_limit - d.character_count,
      resets: d.next_character_count_reset_unix
        ? new Date(d.next_character_count_reset_unix * 1000).toISOString().slice(0, 10)
        : 'unknown',
    };
  } catch (err) {
    return { error: err.message };
  }
}

// ── 1. script ───────────────────────────────────────────────────────────
head('1. SCRIPT');
if (env.gemini.apiKeys.length > 1) {
  console.log(`  gemini: ${env.gemini.apiKeys.length} keys configured, tried in order on 429`);
}
const scriptKeys = ['gemini', 'groq', 'openrouter', 'opencode', 'omniroute', 'ollama'].filter(
  (n) => providerConfigured[n](),
);
if (scriptKeys.length === 0) {
  skip('no script provider configured');
  skip('the pipeline will fall back to the offline "mock" writer');
} else {
  for (const name of scriptKeys) {
    try {
      const t0 = Date.now();
      const { result } = await generateScript(
        { prompt: 'why the sky is blue', targetSeconds: 20, format: '9:16', language: 'en' },
        undefined,
        { order: [name] },
      );
      record(name, true, `${result.scenes.length} scenes, "${result.title}" (${Date.now() - t0}ms)`);
      console.log(`        first line: "${result.scenes[0].narration}"`);
    } catch (err) {
      record(name, false, err.message.slice(0, 120));
    }
  }
}

// ── 2. image ────────────────────────────────────────────────────────────
head('2. IMAGE');
const imageKeys = ['huggingface', 'cloudflare'].filter((n) => providerConfigured[n]());
if (imageKeys.length === 0) {
  skip('no image provider configured (huggingface / cloudflare both empty)');
} else {
  for (const name of imageKeys) {
    try {
      const t0 = Date.now();
      const { result } = await generateImage(
        {
          prompt: 'a calm blue ocean at sunrise, cinematic photograph, no text',
          negativePrompt: 'text, watermark',
          width: 1024,
          height: 1024,
          index: 0,
          seed: 1234,
          filename: `provider-test-${name}.png`,
        },
        undefined,
        { order: [name] },
      );
      const file = path.join(OUT, `${name}.${result.ext}`);
      await fs.writeFile(file, result.buffer);
      record(name, true, `${(result.buffer.length / 1024).toFixed(0)} KB ${result.ext} (${Date.now() - t0}ms)`);
      console.log(`        saved ${file}`);
    } catch (err) {
      record(name, false, err.message.slice(0, 160));
    }
  }
}

// ── 3. voice ────────────────────────────────────────────────────────────
head('3. VOICE');
const quotaBefore = await elevenlabsQuota();
if (quotaBefore && !quotaBefore.error) {
  console.log(
    `  quota: ${quotaBefore.used}/${quotaBefore.limit} characters used ` +
      `(${quotaBefore.left} left, tier "${quotaBefore.tier}", resets ${quotaBefore.resets})`,
  );
} else if (quotaBefore?.error) {
  console.log(`  quota: could not read (${quotaBefore.error})`);
}

if (!providerConfigured.elevenlabs()) {
  skip('elevenlabs not configured');
} else {
  const probe = 'Testing one two three.';
  try {
    const t0 = Date.now();
    const { result } = await generateVoice({ text: probe, language: 'en' }, undefined, {
      order: ['elevenlabs'],
    });
    const file = path.join(OUT, `elevenlabs.${result.ext}`);
    await fs.writeFile(file, result.buffer);
    const dur = await probeDuration(file).catch(() => null);
    record(
      'elevenlabs',
      true,
      `${(result.buffer.length / 1024).toFixed(0)} KB ${result.ext}` +
        `${dur ? `, ${dur.toFixed(2)}s` : ''} (${Date.now() - t0}ms, ${probe.length} chars spent)`,
    );
    console.log(`        saved ${file}`);
  } catch (err) {
    record('elevenlabs', false, err.message.slice(0, 160));
  }
}

try {
  const { result } = await generateVoice({ text: 'Local check.', language: 'en' }, undefined, {
    order: ['sapi'],
  });
  record('sapi', true, `${(result.buffer.length / 1024).toFixed(0)} KB wav (offline, free)`);
} catch (err) {
  record('sapi', false, err.message.slice(0, 120));
}

// ── summary ─────────────────────────────────────────────────────────────
head('SUMMARY');
const ok = results.filter((r) => r.ok).length;
console.log(`  ${ok}/${results.length} provider(s) responded successfully`);
const quotaAfter = await elevenlabsQuota();
if (quotaAfter && !quotaAfter.error && quotaBefore && !quotaBefore.error) {
  console.log(`  elevenlabs characters spent by this test: ${quotaAfter.used - quotaBefore.used}`);
  console.log(`  elevenlabs remaining: ${quotaAfter.left}`);
}
console.log('');
process.exit(results.some((r) => !r.ok) ? 1 : 0);
