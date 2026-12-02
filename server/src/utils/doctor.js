/**
 * Pre-flight check: run `npm run doctor` before blaming the code.
 * Reports toolchain, database, fonts and which providers are usable.
 */
import fs from 'node:fs/promises';
import mongoose from 'mongoose';
import { env, providerConfigured } from '../config/env.js';
import { checkToolchain, FONT_CANDIDATES } from './ffmpeg.js';

const tick = (ok) => (ok ? '  OK  ' : ' FAIL ');

const line = (ok, label, detail = '') =>
  console.log(`[${tick(ok)}] ${label.padEnd(26)} ${detail}`);

console.log('\nReelMind doctor\n' + '-'.repeat(60));

const tools = await checkToolchain();
line(Boolean(tools.ffmpeg), 'ffmpeg', tools.ffmpeg?.slice(0, 44) ?? 'not found on PATH');
line(Boolean(tools.ffprobe), 'ffprobe', tools.ffprobe?.slice(0, 44) ?? 'not found on PATH');

let font = null;
for (const f of FONT_CANDIDATES) {
  try {
    await fs.access(f);
    font = f;
    break;
  } catch { /* next */ }
}
line(Boolean(font), 'caption font', font ?? 'none found — captions will be skipped');

try {
  await mongoose.connect(env.mongoUri, { serverSelectionTimeoutMS: 4000 });
  line(true, 'mongodb', `${mongoose.connection.host}/${mongoose.connection.name}`);
  await mongoose.connection.close();
} catch (err) {
  line(false, 'mongodb', err.message.slice(0, 44));
}

console.log('-'.repeat(60));
for (const [kind, chain] of Object.entries(env.chains)) {
  const usable = chain.filter((n) => (providerConfigured[n] ?? (() => true))());
  const first = usable[0] ?? 'NONE';
  console.log(`  ${kind.padEnd(7)} chain: ${chain.join(' -> ')}`);
  console.log(`  ${''.padEnd(7)} will use: ${first}${first === 'mock' ? '  (placeholder output)' : ''}`);
}
console.log('-'.repeat(60) + '\n');
process.exit(0);
