/**
 * What a restarting server does with renders it finds half-done.
 *
 * Calls requeueStale() directly against a throwaway database, because the
 * only way to reach it through the API is to kill a server mid-render.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';

process.env.NODE_ENV = 'test';
const { Video, STATUS } = await import('../src/models/Video.js');
const { requeueStale } = await import('../src/pipeline/worker.js');

const dbName = `reelmind_test_${randomBytes(6).toString('hex')}`;

before(async () => {
  await mongoose.connect(`mongodb://127.0.0.1:27017/${dbName}`, { serverSelectionTimeoutMS: 4000 });
});

after(async () => {
  if (mongoose.connection.name === dbName) await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

const make = (fields) => Video.create({ prompt: 'why cats purr', ...fields });

test('an interrupted render with attempts left goes back in the queue', async () => {
  const video = await make({ status: STATUS.IMAGING, attempts: 1, progress: 40 });
  await requeueStale();
  const after = await Video.findById(video._id);
  assert.equal(after.status, STATUS.QUEUED);
  assert.equal(after.progress, 0);
});

test('an interrupted render with no attempts left fails with a reason instead of waiting forever', async () => {
  const running = await make({ status: STATUS.ASSEMBLING, attempts: 2 });
  // Left behind by an earlier restart: queued, but the worker never claims it.
  const stuck = await make({ status: STATUS.QUEUED, attempts: 2 });
  const fresh = await make({ status: STATUS.QUEUED, attempts: 0 });

  await requeueStale();

  for (const video of [running, stuck]) {
    const after = await Video.findById(video._id);
    assert.equal(after.status, STATUS.FAILED);
    assert.match(after.error, /server restarted.*Retry/);
    assert.ok(after.finishedAt);
  }
  assert.equal((await Video.findById(fresh._id)).status, STATUS.QUEUED, 'a new job is left alone');
});

test('a render the user asked to stop is not failed or requeued', async () => {
  const video = await make({ status: STATUS.VOICING, attempts: 2, cancelRequested: true });
  await requeueStale();
  assert.equal((await Video.findById(video._id)).status, STATUS.CANCELLED);
});
