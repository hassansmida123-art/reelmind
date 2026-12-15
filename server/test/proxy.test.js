/**
 * Whose address the sign-in limit counts when proxies sit in front.
 *
 * With the client on Vercel and this server behind a tunnel, every request
 * reaches Express from the tunnel on this computer. X-Forwarded-For then
 * reads "visitor, Vercel", and TRUST_PROXY=2 tells Express to skip the
 * tunnel and Vercel to find the visitor.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.js';

const VERCEL = '198.51.100.7';
const signIn = (server, visitor) => fetch(`${server.base}/api/auth/login`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', 'x-forwarded-for': `${visitor}, ${VERCEL}` },
  body: JSON.stringify({ email: 'nobody@example.test', password: 'not-the-password' }),
}).then((res) => res.status);

test('TRUST_PROXY=2 limits sign-in attempts per visitor behind Vercel and a tunnel', async () => {
  const server = await startServer({ authAttemptsPerMinute: 2, extraEnv: { TRUST_PROXY: '2' } });
  try {
    assert.deepEqual([await signIn(server, '203.0.113.5'), await signIn(server, '203.0.113.5')], [401, 401]);
    assert.equal(await signIn(server, '203.0.113.5'), 429, 'the third attempt from one visitor is refused');
    assert.equal(await signIn(server, '203.0.113.99'), 401, 'another visitor is not held back by the first');
  } finally {
    await server.stop();
  }
});

test('without TRUST_PROXY the forwarded addresses are ignored', async () => {
  const server = await startServer({ authAttemptsPerMinute: 2 });
  try {
    assert.deepEqual([await signIn(server, '203.0.113.5'), await signIn(server, '203.0.113.6')], [401, 401]);
    assert.equal(await signIn(server, '203.0.113.7'), 429, 'a made-up header does not earn a fresh allowance');
  } finally {
    await server.stop();
  }
});
