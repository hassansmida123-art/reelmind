import { env } from '../../config/env.js';
import { assertOk, fetchWithTimeout } from '../chain.js';
import { makeLogger } from '../../utils/logger.js';

const log = makeLogger('cloudflare');

/**
 * Cloudflare Workers AI.
 *
 * Two things vary by model and both will 400 if you get them wrong:
 *
 *   input   flux-1-schnell accepts ONLY { prompt, steps } and rejects
 *           width/height outright. It always returns 1024x1024. The
 *           Leonardo models do take width/height.
 *
 *   output  flux returns JSON with a base64 image; others may return raw
 *           PNG bytes. Sniff the content type rather than assuming.
 *
 * Several accounts can be configured (see collectCloudflareAccounts). When
 * one runs out of its daily neuron allocation the next is tried. Be aware
 * that pooling free tiers across accounts is against most providers' terms
 * and risks all of them being closed at once; a second vendor in
 * IMAGE_PROVIDERS adds capacity without that exposure.
 */

const isFluxSchnell = (model) => model.includes('flux-1-schnell');
const isLeonardo = (model) => model.includes('leonardo');

export const supportsAspect = (model = env.cloudflare.model) => isLeonardo(model);

const unsupportedProperty = (text) =>
  /Additional or unevaluated properties/i.test(text) || /not allowed/i.test(text);

const isNeuronExhaustion = (text) => /neuron/i.test(text) && /used up|exhaust|allocation/i.test(text);

/**
 * Cloudflare's safety classifier (error 3030) false-positives intermittently.
 * Measured on one benign stickman prompt: rejected once, then accepted on
 * four consecutive identical retries. Treating it as permanent would drop a
 * scene to a placeholder for no reason, so it is retried before giving up.
 */
const isSafetyFalsePositive = (text) => /NSFW content/i.test(text) || /"code":\s*3030/.test(text);

// One retry only. Each rejection takes ~12s and appears to consume neurons,
// and neurons are the scarce resource on the free tier.
const NSFW_RETRIES = 1;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Accounts that returned "out of neurons", and when that verdict expires.
 *
 * Without this every scene in a render would re-probe a known-empty
 * account and pay the round trip. The allocation resets at 00:00 UTC, so
 * that is when an entry stops applying.
 */
const exhausted = new Map();

/**
 * Accounts whose token was rejected. Unlike an empty allocation this will
 * not fix itself at midnight, so it is remembered for the process lifetime
 * and reported through /api/meta instead of being retried every scene.
 */
const brokenAccounts = new Map();

function nextUtcMidnight() {
  const d = new Date();
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, 0, 0, 0, 0);
}

function markExhausted(label) {
  exhausted.set(label, nextUtcMidnight());
  log.warn(`${label}: daily neurons spent, skipping until 00:00 UTC`);
}

function isAvailable(label) {
  if (brokenAccounts.has(label)) return false;
  const until = exhausted.get(label);
  if (until === undefined) return true;
  if (Date.now() >= until) {
    exhausted.delete(label);
    return true;
  }
  return false;
}

/** For /api/meta, so the UI can show which accounts are still live. */
export function accountStatus() {
  return env.cloudflare.accounts.map((a) => ({
    label: a.label,
    available: isAvailable(a.label),
    state: brokenAccounts.has(a.label)
      ? 'token rejected'
      : exhausted.has(a.label)
        ? 'out of neurons'
        : 'ready',
    resetsAt: exhausted.get(a.label) ? new Date(exhausted.get(a.label)).toISOString() : null,
  }));
}

/**
 * flux-1-schnell ignores width/height and always returns 1024x1024, which the
 * renderer cover-fits and centre-crops to the frame: a 9:16 scene keeps only
 * the middle ~56% of the width. A subject the model composed to fill a square
 * loses its edges, so for a non-square frame it is asked for a centred subject
 * with margin to spare. Cheaper than rejecting the crop, and it costs no extra
 * neurons.
 */
const CROP_SAFE_HINT =
  'subject centred in frame, entire subject visible, generous empty margin on all four ' +
  'sides, nothing important near the edges';

const cropSafePrompt = (prompt) => `${prompt.trim().replace(/[,\s]+$/, '')}, ${CROP_SAFE_HINT}`;

function buildBody({ model, prompt, width, height, seed, negativePrompt }, withNegative) {
  if (isFluxSchnell(model)) {
    // Square in, square out: only a non-square target frame gets cropped.
    const squareTarget = width !== undefined && height !== undefined && width === height;
    return { prompt: squareTarget ? prompt : cropSafePrompt(prompt), steps: 6 };
  }

  const base = isLeonardo(model)
    ? { prompt, width, height, ...(seed === undefined ? {} : { seed }) }
    : { prompt, width, height, num_steps: 20, ...(seed === undefined ? {} : { seed }) };

  return withNegative && negativePrompt ? { ...base, negative_prompt: negativePrompt } : base;
}

/** One attempt against one account. Throws EXHAUSTED so the caller can rotate. */
async function runOnAccount(account, args) {
  const { model } = env.cloudflare;
  const url = `https://api.cloudflare.com/client/v4/accounts/${account.id}/ai/run/${model}`;

  const post = (body) =>
    fetchWithTimeout(
      url,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${account.token}` },
        body: JSON.stringify(body),
      },
      90_000,
    );

  let res = await post(buildBody({ model, ...args }, true));

  // Workers AI schemas differ by model and change over time, so rather than
  // hard-coding which models take negative_prompt, drop it and retry once if
  // the schema rejects it. A schema rejection costs no neurons.
  if (res.status === 400 && args.negativePrompt) {
    const detail = await res.clone().text();
    if (unsupportedProperty(detail)) {
      res = await post(buildBody({ model, ...args }, false));
    }
  }

  // Retry a flaky safety rejection before writing the scene off.
  for (let attempt = 1; attempt <= NSFW_RETRIES && res.status === 400; attempt += 1) {
    const detail = await res.clone().text();
    if (!isSafetyFalsePositive(detail)) break;
    log.warn(`${account.label}: safety filter rejection, retry ${attempt}/${NSFW_RETRIES}`);
    await sleep(600 * attempt);
    res = await post(buildBody({ model, ...args }, false));
  }

  if (res.status === 429) {
    const detail = await res.text();
    if (isNeuronExhaustion(detail)) {
      const err = new Error(`${account.label}: daily neuron allocation exhausted`);
      err.code = 'EXHAUSTED';
      throw err;
    }
    throw new Error(`${account.label}: HTTP 429 ${detail.slice(0, 160)}`);
  }

  // A rejected token is this account's problem, not the request's, so the
  // caller should move on to the next account rather than fail the render.
  if (res.status === 401 || res.status === 403) {
    const err = new Error(`${account.label}: token rejected (invalid or lacks Workers AI access)`);
    err.code = 'BAD_ACCOUNT';
    throw err;
  }

  await assertOk(res, account.label);

  const contentType = res.headers.get('content-type') ?? '';

  if (contentType.includes('application/json')) {
    const data = await res.json();

    if (data.success === false) {
      const msg = data.errors?.map((e) => e.message).join('; ') || 'unknown error';
      if (isNeuronExhaustion(msg)) {
        const err = new Error(`${account.label}: daily neuron allocation exhausted`);
        err.code = 'EXHAUSTED';
        throw err;
      }
      throw new Error(`${account.label} rejected the request: ${msg}`);
    }

    const b64 = data?.result?.image;
    if (!b64) throw new Error(`${account.label} returned JSON with no result.image`);

    const buffer = Buffer.from(b64, 'base64');
    if (buffer.length < 1024) throw new Error(`${account.label} returned only ${buffer.length} bytes`);

    const ext = buffer[0] === 0xff && buffer[1] === 0xd8 ? 'jpg' : 'png';
    return { buffer, ext, account: account.label };
  }

  const buffer = Buffer.from(await res.arrayBuffer());
  if (buffer.length < 1024) throw new Error(`${account.label} returned only ${buffer.length} bytes`);

  return { buffer, ext: contentType.includes('jpeg') ? 'jpg' : 'png', account: account.label };
}

export async function cloudflareImage(args) {
  const accounts = env.cloudflare.accounts;
  if (accounts.length === 0) throw new Error('no cloudflare account configured');

  const live = accounts.filter((a) => isAvailable(a.label));
  if (live.length === 0) {
    const resets = accounts.map((a) => exhausted.get(a.label)).filter(Boolean);
    const when = resets.length ? new Date(Math.min(...resets)).toISOString() : 'unknown';
    throw new Error(
      `no usable cloudflare account (${accounts.length} configured) — ` +
        `next reset ${when}. Switch IMAGE_PROVIDERS to mock until then.`,
    );
  }

  const failures = [];

  for (const account of live) {
    try {
      const result = await runOnAccount(account, args);
      if (accounts.length > 1) log.info(`served by ${account.label}`);
      return result;
    } catch (err) {
      // Both of these are specific to one account, so move to the next.
      if (err.code === 'EXHAUSTED') {
        markExhausted(account.label);
        failures.push(`${account.label} out of neurons`);
        continue;
      }
      if (err.code === 'BAD_ACCOUNT') {
        brokenAccounts.set(account.label, err.message);
        log.warn(`${account.label}: token rejected, will not retry this run`);
        failures.push(`${account.label} token rejected`);
        continue;
      }
      // Anything else (bad model, bad prompt) fails identically everywhere,
      // so stop rather than burning the remaining accounts.
      throw err;
    }
  }

  throw new Error(`cloudflare: no account could serve the request — ${failures.join('; ')}`);
}
