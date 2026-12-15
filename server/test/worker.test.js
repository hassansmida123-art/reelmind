import test from 'node:test';
import assert from 'node:assert/strict';
import { Client, sleep, startServer } from './helpers.js';

test('the running worker observes a stop request and refunds exactly one credit', async () => {
  const server = await startServer({ worker: true });
  try {
    const client = new Client(server.base);
    await client.signUp();
    const video = await client.post('/api/videos', { prompt: 'The ocean at night', targetSeconds: 30 });
    const url = '/api/videos/' + video.body.id;
    const waitFor = async check => {
      for (let i = 0; i < 200; i++) {
        const { body } = await client.get(url);
        if (check(body.status)) return body;
        await sleep(75);
      }
      assert.fail('Timed out waiting for render status');
    };
    const job = await waitFor(status => status !== 'queued');
    assert.ok(['scripting', 'imaging', 'voicing', 'assembling'].includes(job.status));
    assert.equal((await client.post(url + '/cancel')).status, 202);
    await waitFor(status => status === 'cancelled');
    assert.equal((await client.post(url + '/cancel')).status, 409);
    assert.equal((await client.get('/api/auth/me')).body.videosUsed, 0);
    assert.equal((await client.delete(url)).status, 204);
  } finally {
    await server.stop();
  }
});
