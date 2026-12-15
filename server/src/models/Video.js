import mongoose from 'mongoose';

/**
 * A video is also its own job record. The pipeline advances `status`
 * and appends to `log`, and the client polls GET /api/videos/:id to
 * watch progress. Renders take 1-4 minutes, so nothing here can
 * happen inside a single HTTP request.
 */

export const STATUS = {
  QUEUED: 'queued',
  SCRIPTING: 'scripting',
  IMAGING: 'imaging',
  VOICING: 'voicing',
  ASSEMBLING: 'assembling',
  DONE: 'done',
  FAILED: 'failed',
  CANCELLED: 'cancelled',
};

/** A job in one of these is finished and will not change on its own. */
export const TERMINAL_STATUSES = [STATUS.DONE, STATUS.FAILED, STATUS.CANCELLED];

/** Ordered for progress-bar math on the client. */
export const STATUS_ORDER = [
  STATUS.QUEUED,
  STATUS.SCRIPTING,
  STATUS.IMAGING,
  STATUS.VOICING,
  STATUS.ASSEMBLING,
  STATUS.DONE,
];

const sceneSchema = new mongoose.Schema(
  {
    index: { type: Number, required: true },
    narration: { type: String, required: true, trim: true },
    imagePrompt: { type: String, required: true, trim: true },
    onScreenText: { type: String, default: '', trim: true },

    imagePath: { type: String, default: null },
    audioPath: { type: String, default: null },
    clipPath: { type: String, default: null },

    // Measured from the rendered audio with ffprobe — this is what
    // drives how long the still image stays on screen.
    durationSec: { type: Number, default: null },

    imageProvider: { type: String, default: null },
    voiceProvider: { type: String, default: null },
  },
  { _id: false },
);

const logSchema = new mongoose.Schema(
  {
    at: { type: Date, default: Date.now },
    level: { type: String, enum: ['info', 'warn', 'error'], default: 'info' },
    step: { type: String, default: '' },
    message: { type: String, default: '' },
  },
  { _id: false },
);

const videoSchema = new mongoose.Schema(
  {
    // --- request ---
    prompt: { type: String, required: true, trim: true, maxlength: 2000 },
    format: { type: String, enum: ['9:16', '16:9'], default: '9:16' },
    style: { type: String, default: 'realistic' },
    targetSeconds: { type: Number, default: 45, min: 10, max: 180 },
    language: { type: String, default: 'en' },
    subtitles: { type: Boolean, default: true },
    // Narrator voice the user picked. Older videos have none and read as female.
    voiceGender: { type: String, enum: ['female', 'male'], default: 'female' },

    // Which image provider the user asked for. null means "use the chain",
    // which is the old behaviour and stays the default. A named provider is
    // used ALONE: picking one and then silently getting another is worse
    // than being told it is unavailable. Distinct from scene.imageProvider,
    // which records what actually served each scene.
    imageProvider: { type: String, default: null },

    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },

    // --- generated ---
    title: { type: String, default: '' },
    scenes: { type: [sceneSchema], default: [] },
    scriptProvider: { type: String, default: null },

    // --- output ---
    videoPath: { type: String, default: null },
    thumbnailPath: { type: String, default: null },
    durationSec: { type: Number, default: null },
    sizeBytes: { type: Number, default: null },

    // --- job state ---
    status: { type: String, enum: Object.values(STATUS), default: STATUS.QUEUED, index: true },
    // Set by the Stop button while the worker is mid-render; the worker
    // sees it at its next save and stops (see pipeline/cancel.js).
    cancelRequested: { type: Boolean, default: false },
    progress: { type: Number, default: 0, min: 0, max: 100 },
    error: { type: String, default: null },
    attempts: { type: Number, default: 0 },
    startedAt: { type: Date, default: null },
    finishedAt: { type: Date, default: null },
    log: { type: [logSchema], default: [] },
  },
  { timestamps: true },
);

videoSchema.index({ owner: 1, createdAt: -1 });
videoSchema.index({ createdAt: -1 });
videoSchema.index({ status: 1, createdAt: 1 });

videoSchema.methods.pushLog = function pushLog(level, step, message) {
  this.log.push({ level, step, message });
  if (this.log.length > 200) this.log = this.log.slice(-200);
  return this;
};

videoSchema.virtual('isTerminal').get(function isTerminal() {
  return TERMINAL_STATUSES.includes(this.status);
});

videoSchema.set('toJSON', { virtuals: true });

export const Video = mongoose.model('Video', videoSchema);
