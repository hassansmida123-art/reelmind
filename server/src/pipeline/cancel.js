import { User } from '../models/User.js';

/**
 * Stopping a render the user asked to stop.
 *
 * The API cannot interrupt the worker directly (it may even run in another
 * process, see `npm run worker`), so a stop is a flag on the video:
 * `cancelRequested`. The worker checks it every time it saves progress,
 * which is after each scene and each step, and throws CancelledError there.
 * A provider call already in flight (an AI Horde image can take minutes)
 * finishes first, so a stop is prompt but not instant.
 */
export class CancelledError extends Error {
  constructor() {
    super('stopped by the user');
    this.name = 'CancelledError';
  }
}

/**
 * Give back the video credit a stopped render used. A stopped video
 * produces nothing, so it should not count against the user's limit.
 */
export async function refundCredit(ownerId) {
  if (!ownerId) return;
  await User.updateOne({ _id: ownerId, videosUsed: { $gt: 0 } }, { $inc: { videosUsed: -1 } });
}
