import { generateScript } from '../../providers/script/index.js';
import { STATUS } from '../../models/Video.js';
import { getStyle } from '../styles.js';

/** Step 1 — turn the user's one-line prompt into a structured scene list. */
export async function stepScript(video, log) {
  video.status = STATUS.SCRIPTING;
  video.progress = 5;
  video.pushLog('info', 'script', 'generating script');
  await video.save();

  const { result, provider } = await generateScript(
    {
      prompt: video.prompt,
      targetSeconds: video.targetSeconds,
      format: video.format,
      language: video.language,
      style: video.style,
      styleHint: getStyle(video.style).scriptHint,
    },
    ({ name, ok, reason }) => {
      if (!ok) video.pushLog('warn', 'script', `${name} failed: ${reason}`);
    },
  );

  video.title = result.title;
  video.scriptProvider = provider;
  video.scenes = result.scenes.map((s) => ({
    index: s.index,
    narration: s.narration,
    imagePrompt: s.imagePrompt,
    onScreenText: s.onScreenText,
  }));
  video.progress = 15;
  video.pushLog('info', 'script', `${result.scenes.length} scenes via ${provider}`);
  await video.save();

  log.ok(`script: ${result.scenes.length} scenes via ${provider}`);
  return video;
}
