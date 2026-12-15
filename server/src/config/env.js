import { existsSync } from 'node:fs';
import dotenv from 'dotenv';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const SERVER_ROOT = path.resolve(here, '..', '..');

// Disposable sessions only need the local binary paths from .env.
const isolated = process.env.NODE_ENV === 'test';
const local = {};
dotenv.config({ path: path.join(SERVER_ROOT, '.env'), quiet: true, processEnv: isolated ? local : process.env });
if (isolated) {
  for (const name of ['FFMPEG_PATH', 'FFPROBE_PATH']) {
    if (local[name]) process.env[name] ??= local[name];
  }
}

/** Split "a,b,c" into ["a","b","c"], dropping blanks. */
const list = (raw, fallback) =>
  (raw ?? fallback)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

const bool = (raw, fallback = false) =>
  raw === undefined ? fallback : /^(1|true|yes|on)$/i.test(raw);

// How many proxies sit between the visitor and this server: a count, or
// true for one. Each one adds an address to X-Forwarded-For, and Express
// needs the count to pick the visitor's address out of that list.
const proxyHops = (raw) => {
  const count = Number(raw);
  if (Number.isInteger(count) && count >= 0) return count;
  return bool(raw) ? 1 : 0;
};

/**
 * Gather every Cloudflare account configured in .env.
 *
 * The unsuffixed pair is account 1; numbered suffixes extend it:
 *   CLOUDFLARE_ACCOUNT_ID  / CLOUDFLARE_API_TOKEN
 *   CLOUDFLARE_ACCOUNT_ID2 / CLOUDFLARE_API_TOKEN2
 *   ...up to 9
 *
 * Note this is free-tier capacity pooling across separate accounts, which
 * most providers' terms prohibit and which risks every linked account
 * being closed together. It is here because it was asked for; the safer
 * way to add capacity is another vendor in IMAGE_PROVIDERS.
 */
function collectCloudflareAccounts() {
  const accounts = [];

  for (const suffix of ['', '2', '3', '4', '5', '6', '7', '8', '9']) {
    const id = (process.env[`CLOUDFLARE_ACCOUNT_ID${suffix}`] ?? '').trim();
    const token = (process.env[`CLOUDFLARE_API_TOKEN${suffix}`] ?? '').trim();
    if (id && token) {
      accounts.push({ label: `cf${suffix || '1'}`, id, token });
    }
  }

  return accounts;
}

/**
 * Gather every Gemini key in .env, in the order they should be tried.
 *
 * Accepts both the plain name and numbered suffixes, because keys copied
 * out of AI Studio one at a time naturally end up named _1, _2, _3:
 *   GEMINI_API_KEY  (or GEMINI_API_KEY_1, _2, ... up to _9)
 *
 * Several keys from the SAME Google account share that account's free
 * quota, so listing three of them buys retries against transient 429s,
 * not three times the capacity. Keys from separate accounts do pool
 * capacity, which Google's terms do not allow — see the note on
 * collectCloudflareAccounts above.
 */
function collectGeminiKeys() {
  const keys = [];
  const push = (raw) => {
    const key = (raw ?? '').trim();
    if (key && !keys.includes(key)) keys.push(key);
  };

  push(process.env.GEMINI_API_KEY);
  for (const n of ['1', '2', '3', '4', '5', '6', '7', '8', '9']) {
    push(process.env[`GEMINI_API_KEY_${n}`]);
  }

  return keys;
}

/**
 * The key that signs sign-in tokens. It must come from .env so tokens
 * survive a restart and are never guessable. Development falls back to a
 * random key per start (everyone is signed out on restart); production
 * refuses to start without a real one.
 */
function resolveJwtSecret() {
  const secret = (process.env.JWT_SECRET ?? '').trim();
  if (secret.length >= 32) return { secret, ephemeral: false };
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Set JWT_SECRET to at least 32 random characters in server/.env');
  }
  return { secret: randomBytes(48).toString('hex'), ephemeral: true };
}

// Prefer the full Homebrew build on macOS when no path was supplied.
function binary(name) {
  const explicit = process.env[name.toUpperCase() + '_PATH'];
  if (explicit) return explicit;
  if (process.platform === 'darwin') {
    for (const root of ['/opt/homebrew', '/usr/local']) {
      const candidate = `${root}/opt/ffmpeg-full/bin/${name}`;
      if (existsSync(candidate)) return candidate;
    }
  }
  return name;
}

// Older .env files use the Windows provider as the only system voice.
// On a Mac substitute its local equivalent, preserving explicit mock-only runs.
const voices = list(process.env.VOICE_PROVIDERS, 'elevenlabs,macos,sapi,mock');
if (process.platform === 'darwin' && voices.includes('sapi') && !voices.includes('macos')) {
  voices[voices.indexOf('sapi')] = 'macos';
}

const jwt = resolveJwtSecret();

export const env = {
  classroom: process.env.NODE_ENV === 'test' && process.env.CLASSROOM_DEMO === '1',
  jwtSecret: jwt.secret,
  jwtSecretIsEphemeral: jwt.ephemeral,
  nodeEnv: process.env.NODE_ENV ?? 'development',
  port: Number(process.env.PORT ?? 5000),
  clientOrigin: process.env.CLIENT_ORIGIN ?? 'http://localhost:5173',
  publicBaseUrl: process.env.PUBLIC_BASE_URL ?? `http://localhost:${process.env.PORT ?? 5000}`,

  mongoUri: process.env.MONGODB_URI ?? 'mongodb://127.0.0.1:27017/reelmind',

  // The API can run without rendering anything: `npm run worker` is the
  // other half. The test suite also uses this to keep jobs queued.
  workerEnabled: bool(process.env.WORKER_ENABLED, true),

  // Hosted deployments (Render) serve the built client from this server,
  // so the site, the API and the sign-in cookie share one origin.
  serveClient: bool(process.env.SERVE_CLIENT, false),
  // Behind a hosting proxy every request arrives from the proxy's address.
  // Trusting the proxies in front makes req.ip the visitor's, so the sign-in
  // rate limit applies per visitor instead of to everyone at once. Render is
  // one hop (true or 1). Vercel forwarding to a tunnel on this computer is
  // two (2): Vercel, then the tunnel.
  trustProxy: proxyHops(process.env.TRUST_PROXY),

  // Sign-up and sign-in attempts allowed per client per minute.
  authAttemptsPerMinute: Math.max(1, Number(process.env.AUTH_ATTEMPTS_PER_MINUTE) || 10),

  // Ordered provider chains. "mock" is the offline safety net.
  chains: {
    // ollama sits last before mock: it is slower than the hosted free
    // tiers, but it is the last stop that still writes a real script
    // rather than filling in a template.
    script: list(
      process.env.SCRIPT_PROVIDERS,
      'gemini,groq,openrouter,opencode,omniroute,ollama,mock',
    ),
    // huggingface first: Cloudflare's free allocation is only ~5 images a
    // day on lucid-origin, so it runs dry during a single debugging session.
    image: list(process.env.IMAGE_PROVIDERS, 'aihorde,huggingface,cloudflare,pollinations,mock'),
    voice: voices,
  },

  gemini: {
    // apiKeys is the real list; apiKey stays as the first one so older
    // call sites (and providerConfigured) keep working unchanged.
    apiKeys: collectGeminiKeys(),
    get apiKey() {
      return this.apiKeys[0] ?? '';
    },
    model: process.env.GEMINI_MODEL ?? 'gemini-3.8-flash',
  },
  groq: {
    apiKey: process.env.GROQ_API_KEY ?? '',
    model: process.env.GROQ_MODEL ?? 'openai/gpt-oss-120b',
  },
  openrouter: {
    apiKey: process.env.OPENROUTER_API_KEY ?? '',
    model: process.env.OPENROUTER_MODEL ?? 'meta-llama/llama-3.3-70b-instruct:free',
  },
  // OpenCode Zen: one OpenAI-compatible endpoint fronting ~70 models.
  // Models suffixed "-free" are reserved for the OpenCode app and return
  // 429 over the API; everything else is pay-as-you-go and needs credit.
  opencode: {
    apiKey: process.env.OPENCODE_API_KEY ?? '',
    model: process.env.OPENCODE_MODEL ?? 'gemini-3.5-flash-lite',
    baseUrl: process.env.OPENCODE_BASE_URL ?? 'https://opencode.ai/zen/v1',
  },
  // Ollama: a model server running on this machine. No key, no quota, no
  // rate limit, works with the network unplugged — which makes it the one
  // script provider that cannot run out mid-demo. The cost is speed: a 4B
  // model on CPU takes ~25s for three scenes, so the timeout is generous.
  ollama: {
    baseUrl: process.env.OLLAMA_BASE_URL ?? 'http://127.0.0.1:11434/v1',
    model: process.env.OLLAMA_MODEL ?? 'qwen3:4b-instruct',
    timeoutMs: Number(process.env.OLLAMA_TIMEOUT_MS ?? 180_000),
  },
  // OmniRoute: an OpenAI-compatible gateway that also runs locally (default
  // port 20128) and fans out to many upstream providers. Configured here so
  // it works the moment the gateway is started; until then the chain skips
  // past it like any other unreachable provider.
  omniroute: {
    apiKey: process.env.OMNIROUTE_API_KEY ?? '',
    model: process.env.OMNIROUTE_MODEL ?? 'ddgw/tinfoil/gpt-oss-120b',
    baseUrl: process.env.OMNIROUTE_BASE_URL ?? 'http://127.0.0.1:20128/v1',
  },

  cloudflare: {
    accountId: process.env.CLOUDFLARE_ACCOUNT_ID ?? '',
    apiToken: process.env.CLOUDFLARE_API_TOKEN ?? '',
    // Default to the cheapest model by a wide margin: 4.80 neurons per
    // 512x512 tile against lucid-origin's 636, i.e. ~77 neurons an image
    // instead of ~1,420 measured. It only emits 1024x1024, so a 9:16 render
    // crops; lucid-origin is the one to set when aspect matters more.
    model: process.env.CLOUDFLARE_IMAGE_MODEL ?? '@cf/black-forest-labs/flux-1-schnell',
    accounts: collectCloudflareAccounts(),
  },
  // Hugging Face Inference Providers. FLUX.1-schnell is distilled for 4
  // steps, which makes it the cheapest and fastest option on the router.
  huggingface: {
    apiKey: process.env.HUGGINGFACE_API_KEY ?? '',
    // FLUX.1-schnell was retired from hf-inference (HTTP 410, "deprecated and
    // no longer supported by provider hf-inference"), and as of this writing
    // SD3-medium is the only text-to-image model that provider still serves.
    model: process.env.HUGGINGFACE_IMAGE_MODEL ?? 'stabilityai/stable-diffusion-3-medium-diffusers',
    baseUrl: process.env.HUGGINGFACE_BASE_URL ?? 'https://router.huggingface.co/hf-inference/models',
    steps: Number(process.env.HUGGINGFACE_STEPS ?? 4),
  },
  // AI Horde: volunteers donate GPU time, so it is free and has no daily
  // cap — but it is ASYNCHRONOUS (submit, then poll) and its speed depends
  // on who is online. Its real advantage is hundreds of community models,
  // which lets each visual style run on a model trained for it.
  aihorde: {
    apiKey: process.env.AIHORDE_API_KEY ?? '',
    // AREA cap, not an edge cap: above 576x576 = 331,776 pixels the horde
    // requires the account to already hold the kudos, and a free account
    // rarely does. Staying under it keeps requests accepted; the x4
    // upscaler below restores the resolution for ~2 extra kudos.
    maxPixels: Number(process.env.AIHORDE_MAX_PIXELS ?? 576 * 576),
    steps: Number(process.env.AIHORDE_STEPS ?? 20),
    postProcess: process.env.AIHORDE_POST_PROCESS ?? 'RealESRGAN_x4plus',
    pollMs: Number(process.env.AIHORDE_POLL_MS ?? 5000),
    maxWaitMs: Number(process.env.AIHORDE_MAX_WAIT_MS ?? 300_000),
  },
  elevenlabs: {
    apiKey: process.env.ELEVENLABS_API_KEY ?? '',
    // One voice per gender the user can pick. Both defaults are ElevenLabs
    // "default" voices, which the free plan may use over the API; library
    // voices such as Rachel return 402 on the free plan.
    // ELEVENLABS_VOICE_ID is still read so existing .env files keep working.
    voices: {
      female: process.env.ELEVENLABS_VOICE_ID_FEMALE
        || process.env.ELEVENLABS_VOICE_ID
        || 'EXAVITQu4vr4xnSDxMaL', // Sarah
      male: process.env.ELEVENLABS_VOICE_ID_MALE || 'JBFqnCBsd6RMkjVDRZzb', // George
    },
    model: process.env.ELEVENLABS_MODEL ?? 'eleven_multilingual_v2',
  },

  render: {
    ffmpeg: binary('ffmpeg'),
    ffprobe: binary('ffprobe'),
    fps: Number(process.env.RENDER_FPS ?? 30),
    kenBurns: bool(process.env.KEN_BURNS, true),
  },

  storage: {
    driver: (process.env.STORAGE_DRIVER || 'local').trim().toLowerCase(),
    localDir: path.resolve(SERVER_ROOT, process.env.STORAGE_LOCAL_DIR ?? './storage'),
  },
};

/** True when a provider has the credentials it needs to actually run. */
export const providerConfigured = {
  gemini: () => Boolean(env.gemini.apiKey),
  groq: () => Boolean(env.groq.apiKey),
  openrouter: () => Boolean(env.openrouter.apiKey),
  opencode: () => Boolean(env.opencode.apiKey),
  omniroute: () => Boolean(env.omniroute.apiKey),
  // Needs no key. Whether the server is actually up can only be found out
  // by calling it, so let the chain try and fall through on refusal.
  ollama: () => Boolean(env.ollama.baseUrl),
  cloudflare: () => env.cloudflare.accounts.length > 0,
  huggingface: () => Boolean(env.huggingface.apiKey),
  aihorde: () => Boolean(env.aihorde.apiKey),
  pollinations: () => true, // keyless public endpoint
  elevenlabs: () => Boolean(env.elevenlabs.apiKey),
  macos: () => process.platform === 'darwin',
  sapi: () => process.platform === 'win32',
  mock: () => true,
};
