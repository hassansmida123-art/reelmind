import mongoose from 'mongoose';

/**
 * One row per signed-in browser, keyed by the JWT's `jti` claim.
 *
 * The JWT itself proves who the caller is; this row is what makes it
 * revocable. A bare JWT stays valid until it expires, so signing out could
 * only delete the cookie and a copied token would keep working for a week.
 * Deleting the row ends the session on the server too. The TTL index
 * removes rows as their tokens expire.
 */
const schema = new mongoose.Schema({
  jti: { type: String, unique: true, required: true },
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  expiresAt: { type: Date, expires: 0, required: true },
});

export const Session = mongoose.model('Session', schema);
