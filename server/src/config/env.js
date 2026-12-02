import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const SERVER_ROOT = path.resolve(here, '..', '..');

dotenv.config({ path: path.join(SERVER_ROOT, '.env'), quiet: true });

/** Split "a,b,c" into ["a","b","c"], dropping blanks. */
const list = (raw, fallback) =>
  (raw ?? fallback)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

const bool = (raw, fallback = false) =>
  raw === undefined ? fallback : /^(1|true|yes|on)$/i.test(raw);

export const env = {
  nodeEnv: process.env.NODE_ENV ?? 'development',
  port: Number(process.env.PORT ?? 5000),
  clientOrigin: process.env.CLIENT_ORIGIN ?? 'http://localhost:5173',
  publicBaseUrl: process.env.PUBLIC_BASE_URL ?? `http://localhost:${process.env.PORT ?? 5000}`,

  mongoUri: process.env.MONGODB_URI ?? 'mongodb://127.0.0.1:27017/reelmind',

  // Ordered provider chains. "mock" is the offline safety net.
  chains: {
    script: list(process.env.SCRIPT_PROVIDERS, 'gemini,groq,openrouter,mock'),
    image: list(process.env.IMAGE_PROVIDERS, 'cloudflare,pollinations,mock'),
    voice: list(process.env.VOICE_PROVIDERS, 'elevenlabs,mock'),
  },

  gemini: {
    apiKey: process.env.GEMINI_API_KEY ?? '',
    model: process.env.GEMINI_MODEL ?? 'gemini-2.0-flash',
  },
  groq: {
    apiKey: process.env.GROQ_API_KEY ?? '',
    model: process.env.GROQ_MODEL ?? 'llama-3.3-70b-versatile',
  },
  openrouter: {
    apiKey: process.env.OPENROUTER_API_KEY ?? '',
    model: process.env.OPENROUTER_MODEL ?? 'meta-llama/llama-3.3-70b-instruct:free',
  },
  cloudflare: {
    accountId: process.env.CLOUDFLARE_ACCOUNT_ID ?? '',
    apiToken: process.env.CLOUDFLARE_API_TOKEN ?? '',
    // Default to a model that honours width/height. flux-1-schnell is faster
    // but only emits 1024x1024, which has to be cropped hard for 9:16.
    model: process.env.CLOUDFLARE_IMAGE_MODEL ?? '@cf/leonardo/lucid-origin',
  },
  elevenlabs: {
    apiKey: process.env.ELEVENLABS_API_KEY ?? '',
    voiceId: process.env.ELEVENLABS_VOICE_ID ?? '21m00Tcm4TlvDq8ikWAM',
    model: process.env.ELEVENLABS_MODEL ?? 'eleven_multilingual_v2',
  },

  render: {
    ffmpeg: process.env.FFMPEG_PATH || 'ffmpeg',
    ffprobe: process.env.FFPROBE_PATH || 'ffprobe',
    fps: Number(process.env.RENDER_FPS ?? 30),
    kenBurns: bool(process.env.KEN_BURNS, true),
  },

  storage: {
    driver: process.env.STORAGE_DRIVER ?? 'local',
    localDir: path.resolve(SERVER_ROOT, process.env.STORAGE_LOCAL_DIR ?? './storage'),
  },
};

/** True when a provider has the credentials it needs to actually run. */
export const providerConfigured = {
  gemini: () => Boolean(env.gemini.apiKey),
  groq: () => Boolean(env.groq.apiKey),
  openrouter: () => Boolean(env.openrouter.apiKey),
  cloudflare: () => Boolean(env.cloudflare.accountId && env.cloudflare.apiToken),
  pollinations: () => true, // keyless public endpoint
  elevenlabs: () => Boolean(env.elevenlabs.apiKey),
  mock: () => true,
};
