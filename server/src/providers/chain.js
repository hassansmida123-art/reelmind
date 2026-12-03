import { providerConfigured } from '../config/env.js';
import { makeLogger } from '../utils/logger.js';

const log = makeLogger('provider');

export class AllProvidersFailed extends Error {
  constructor(kind, attempts) {
    const detail = attempts.map((a) => `${a.name}: ${a.reason}`).join(' | ');
    super(`every ${kind} provider failed — ${detail}`);
    this.name = 'AllProvidersFailed';
    this.attempts = attempts;
  }
}

/**
 * Run an ordered chain of providers until one succeeds.
 *
 * This exists to survive three different things with one mechanism:
 *   - a provider being out of free quota
 *   - a provider being down
 *   - a provider not being configured at all (no key yet)
 *
 * Note this falls back across DIFFERENT PROVIDERS, not across multiple
 * accounts of the same provider. Rotating keys to get past one vendor's
 * rate limit breaks their terms of service and risks every linked
 * account; using a different vendor instead does not.
 */
export async function runChain({ kind, order, registry, args, onAttempt }) {
  const attempts = [];

  for (const name of order) {
    const impl = registry[name];

    if (!impl) {
      attempts.push({ name, reason: 'no such provider' });
      log.warn(`${kind}: "${name}" is not a known provider, skipping`);
      continue;
    }

    const isConfigured = providerConfigured[name] ?? (() => true);
    if (!isConfigured()) {
      attempts.push({ name, reason: 'not configured (missing key)' });
      log.info(`${kind}: skipping "${name}" — no credentials`);
      continue;
    }

    try {
      log.info(`${kind}: trying "${name}"`);
      const result = await impl(args);
      log.ok(`${kind}: "${name}" succeeded`);
      onAttempt?.({ name, ok: true });
      return { result, provider: name, attempts };
    } catch (err) {
      const reason = err?.message ?? String(err);
      attempts.push({ name, reason });
      log.warn(`${kind}: "${name}" failed — ${reason}`);
      onAttempt?.({ name, ok: false, reason });
    }
  }

  throw new AllProvidersFailed(kind, attempts);
}

/** fetch with a timeout, so a hanging provider can't stall the whole job. */
export async function fetchWithTimeout(url, options = {}, timeoutMs = 60_000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: ctrl.signal });
    return res;
  } catch (err) {
    if (err.name === 'AbortError') throw new Error(`timed out after ${timeoutMs}ms`);
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/** Turn a non-2xx response into a useful error message. */
export async function assertOk(res, label) {
  if (res.ok) return res;
  let body = '';
  try {
    body = (await res.text()).slice(0, 300);
  } catch {
    /* ignore */
  }
  const hint =
    res.status === 429 ? ' (rate limited / out of free quota)' :
    res.status === 402 ? ' (payment required)' :
    res.status === 401 || res.status === 403 ? ' (bad or missing API key)' : '';

  // Providers bury the useful sentence in nested JSON; surface it when present.
  let detail = body;
  try {
    const parsed = JSON.parse(body);
    detail = parsed?.error?.message ?? parsed?.detail?.message ?? parsed?.message ?? body;
  } catch {
    /* not JSON, keep the raw text */
  }

  throw new Error(`${label} HTTP ${res.status}${hint} ${String(detail).slice(0, 220)}`.trim());
}
