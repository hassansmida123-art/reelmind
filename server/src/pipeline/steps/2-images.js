import fs from 'node:fs/promises';
import { generateImage } from '../../providers/image/index.js';
import { STATUS } from '../../models/Video.js';
import { getFormat } from '../formats.js';
import { applyStyle, getStyle } from '../styles.js';
import { resolvePath, toKey } from '../../storage/index.js';

/** Step 2 — one still image per scene. */
export async function stepImages(video, log) {
  video.status = STATUS.IMAGING;
  video.pushLog('info', 'images', `generating ${video.scenes.length} images (${getStyle(video.style).label})`);
  await video.save();

  const fmt = getFormat(video.format);
  const style = getStyle(video.style);
  // Generate above the output size so the Ken Burns zoom has pixels to spare.
  const genWidth = Math.round(fmt.width * 1.25);
  const genHeight = Math.round(fmt.height * 1.25);

  for (const scene of video.scenes) {
    const filename = `${video._id}-s${scene.index}.png`;

    const { result, provider } = await generateImage(
      {
        prompt: applyStyle(scene.imagePrompt, video.style),
        negativePrompt: style.negative,
        // Providers that can pick a model per style (aihorde) need the key
        // itself, not just the prompt suffix derived from it.
        style: video.style,
        width: genWidth,
        height: genHeight,
        index: scene.index,
        seed: scene.index * 7919,
        filename,
      },
      ({ name, ok, reason }) => {
        if (!ok) video.pushLog('warn', 'images', `scene ${scene.index}: ${name} failed: ${reason}`);
      },
    );

    const outName = `${video._id}-s${scene.index}.${result.ext}`;
    const abs = resolvePath('images', outName);
    await fs.writeFile(abs, result.buffer);

    scene.imagePath = toKey('images', outName);
    scene.imageProvider = provider;

    video.progress = 15 + Math.round(((scene.index + 1) / video.scenes.length) * 35);
    await video.save();
    log.info(`image ${scene.index + 1}/${video.scenes.length} via ${provider}`);
  }

  video.pushLog('info', 'images', 'all images ready');
  await video.save();
  return video;
}
