import mongoose from 'mongoose';

export const videoLimits = { standard: 3, premium: 20, admin: null };

const schema = new mongoose.Schema({
  email: { type: String, required: true, unique: true },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: Object.keys(videoLimits), default: 'standard' },
  videosUsed: { type: Number, default: 0 },
}, { timestamps: true });

export const User = mongoose.model('User', schema);

export function presentUser(user) {
  return {
    id: user.id,
    email: user.email,
    role: user.role,
    videosUsed: user.videosUsed,
    videoLimit: videoLimits[user.role],
  };
}
