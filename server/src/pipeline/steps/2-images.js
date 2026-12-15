import fs from 'node:fs/promises';
import { isStoryboard } from '../../providers/storyboard.js';
import { AllProvidersFailed, isPaymentReason, isQuotaReason } from '../../providers/chain.js';
import { generateImage } from '../../providers/image/index.js';
import { STATUS } from '../../models/Video.js';
import { getFormat } from '../formats.js';
import { applyStyle, getStyle } from '../styles.js';
import { publish, resolvePath, toKey } from '../../storage/index.js';

/** Step 2 — one still image per scene. */
export async function stepImages(video, log) {
  video.status = STATUS.IMAGING;
  video.pushLog('info', 'images', `generating ${video.scenes.length} images (${getStyle(video.style).label})`);
  await video.save();

  const fmt = getFormat(video.format);
  const style = getStyle(video.style);

  // A provider the user picked is used on its own: no fallback, so the job
  // fails with that provider's own reason instead of quietly producing
  // placeholder images from mock and looking like a quality problem.
  const pinned = video.imageProvider;
  const chainOpts = pinned ? { order: [pinned] } : undefined;
  if (pinned) video.pushLog('info', 'images', `using ${pinned} only (no fallback)`);
  // Generate above the output size so the Ken Burns zoom has pixels to spare.
  const genWidth = Math.round(fmt.width * 1.25);
  const genHeight = Math.round(fmt.height * 1.25);

  for (const scene of video.scenes) {
    const filename = `${video._id}-s${scene.index}.png`;

    let result;
    let provider;
    try {
      ({ result, provider } = await generateImage(
        {
          prompt: applyStyle(scene.imagePrompt, video.style),
          negativePrompt: style.negative,
          // Providers that can pick a model per style (aihorde) need the key
          // itself, not just the prompt suffix derived from it.
          style: video.style,
          useStoryboard: isStoryboard(video),
          width: genWidth,
          height: genHeight,
          index: scene.index,
          seed: scene.index * 7919,
          filename,
        },
        ({ name, ok, reason }) => {
          if (!ok) video.pushLog('warn', 'images', `scene ${scene.index}: ${name} failed: ${reason}`);
        },
        chainOpts,
      ));
    } catch (err) {
      throw describeImageFailure(err, pinned, scene.index, video);
    }

    const outName = `${video._id}-s${scene.index}.${result.ext}`;
    const abs = resolvePath('images', outName);
    await fs.writeFile(abs, result.buffer);

    scene.imagePath = await publish(toKey('images', outName), video.owner);
    scene.imageProvider = provider;

    video.progress = 15 + Math.round(((scene.index + 1) / video.scenes.length) * 35);
    await video.save();
    log.info(`image ${scene.index + 1}/${video.scenes.length} via ${provider}`);
  }

  video.pushLog('info', 'images', 'all images ready');
  await video.save();
  return video;
}

/**
 * Turn a chain failure into a sentence the user can act on.
 *
 * The pipeline's own error ends up in `video.error`, which the UI shows
 * verbatim, so it has to say WHICH provider failed, WHY, and what to do
 * next. "every image provider failed" on its own sends people to the logs.
 */
function describeImageFailure(err, pinned, sceneIndex, video) {
  // Providers already name themselves in their own errors, and the chain
  // prefixes the name again. Pinned to one provider the name is in the
  // sentence anyway, so strip the repeats instead of saying it three times.
  const strip = (name, reason) => {
    let once = String(reason).trim();
    const prefix = `${name}:`.toLowerCase();
    while (once.toLowerCase().startsWith(prefix)) once = once.slice(prefix.length).trim();
    return pinned ? once : `${name}: ${once}`;
  };
  const reasons = err instanceof AllProvidersFailed
    ? err.attempts.map((a) => strip(a.name, a.reason))
    : [pinned ? strip(pinned, err?.message ?? String(err)) : (err?.message ?? String(err))];

  // Some providers answer an error with an image-ish body, and assertOk puts
  // the first 220 characters of it in the reason. Raw JPEG bytes in a message
  // the UI prints verbatim are worse than no detail, so keep it printable.
  const detail = reasons
    .join(' | ')
    .replace(/[^ -~ -ɏ‐-›]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, 300);
  const needsMoney = isPaymentReason(detail);
  const quota = !needsMoney && isQuotaReason(detail);

  const message = pinned
    ? needsMoney
      ? `${pinned} has no credit left — ${detail}. This does not reset on its own: ` +
        'the account needs credits or a paid plan. Pick another provider or choose Automatic.'
      : quota
        ? `${pinned} is out of quota — ${detail}. It resets daily; pick another provider ` +
          'or choose Automatic to let the chain fall through.'
        : `${pinned} could not generate scene ${sceneIndex + 1} — ${detail}. ` +
          'Pick another provider or choose Automatic.'
    : `no image provider could generate scene ${sceneIndex + 1} — ${detail}`;

  video.pushLog('error', 'images', message);
  const wrapped = new Error(message);
  wrapped.cause = err;
  return wrapped;
}
