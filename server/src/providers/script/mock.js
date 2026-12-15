import { isStoryboard, storyboard } from '../storyboard.js';
import { sceneCountFor, validateScript } from './prompt.js';

/**
 * Offline script generator. No network, no key, deterministic.
 * Its job is to let you build and test the render pipeline before any
 * API key exists — the output is structurally identical to a real model's.
 */

const BEATS = [
  (t) => `Here is something about ${t} that almost nobody stops to think about.`,
  (t) => `At first glance ${t} looks simple, but the detail underneath is stranger than that.`,
  (t) => `Researchers looking into ${t} kept running into the same surprising pattern.`,
  (t) => `The explanation turns out to depend on timing more than on size or strength.`,
  (t) => `Once you see that pattern in ${t}, you start noticing it everywhere else too.`,
  (t) => `That single mechanism quietly shapes far more than anyone first expected.`,
  (t) => `So the next time ${t} comes up, you will know what is really going on.`,
  (t) => `And that is the part of ${t} worth remembering.`,
];

const FRENCH_BEATS = [
  topic => `Prenons un instant pour explorer ce sujet : ${topic}.`,
  () => 'Regardez la scène de plus près. Quel détail attire votre attention ?',
  () => 'Changeons de point de vue pour voir ce que la première image laissait de côté.',
  () => 'Revenons au début. Voyez-vous maintenant la scène autrement ?',
];

/**
 * Framing only — deliberately no lighting, lens or medium words.
 *
 * The visual style is applied separately by applyStyle(), and a prompt
 * that already said "shallow depth of field" would contradict the
 * stickman suffix's "no shading, no colour". Keeping these neutral lets
 * one script work under every style.
 */
const LOOKS = [
  'wide view showing the whole scene',
  'close-up on the main subject',
  'overhead view looking straight down',
  'side-on view with the subject in profile',
  'low angle looking upward at the subject',
  'simple centred composition with plenty of empty space',
  'two subjects side by side, facing each other',
  'the subject small against a large background',
];

export async function mockScript({ prompt, targetSeconds, style, language }) {
  if (isStoryboard({ prompt, targetSeconds, style })) {
    return validateScript({
      title: 'The Last Orbit',
      scenes: storyboard.map(shot => ({ imagePrompt: shot.imagePrompt, narration: shot[language] || shot.en })),
    });
  }
  const topic = prompt.trim().replace(/[.?!]+$/, '').toLowerCase().slice(0, 60) || 'this subject';
  const count = sceneCountFor(targetSeconds);

  const beats = language === 'fr' ? FRENCH_BEATS : BEATS;
  const scenes = Array.from({ length: count }, (_, i) => ({
    narration: beats[i % beats.length](topic),
    // No style or "no text" wording here — applyStyle() owns both.
    imagePrompt: `${topic}, ${LOOKS[i % LOOKS.length]}`,
    onScreenText: i === 0 ? 'Wait for it' : `Part ${i + 1}`,
  }));

  return validateScript({
    title: prompt.trim().slice(0, 80) || 'Untitled draft',
    scenes,
  });
}
