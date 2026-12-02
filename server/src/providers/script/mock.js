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

const LOOKS = [
  'wide establishing shot, soft morning light, shallow depth of field, cinematic color grading',
  'extreme close-up, dramatic side lighting, dark background, high detail macro photography',
  'overhead flat lay on a clean surface, bright even studio lighting, minimal composition',
  'slow motion feel, golden hour backlight, dust particles in the air, warm tones',
  'cool blue tones, moody atmosphere, volumetric light through haze, moody cinematic still',
  'bright airy scene, pastel palette, clean negative space, editorial photography',
  'dramatic low angle, strong contrast, deep shadows, epic scale',
  'calm symmetrical composition, muted earth tones, documentary photography style',
];

export async function mockScript({ prompt, targetSeconds }) {
  const topic = prompt.trim().replace(/[.?!]+$/, '').toLowerCase().slice(0, 60) || 'this subject';
  const count = sceneCountFor(targetSeconds);

  const scenes = Array.from({ length: count }, (_, i) => ({
    narration: BEATS[i % BEATS.length](topic),
    imagePrompt: `${topic}, ${LOOKS[i % LOOKS.length]}, no text, no watermark`,
    onScreenText: i === 0 ? 'Wait for it' : `Part ${i + 1}`,
  }));

  return validateScript({
    title: prompt.trim().slice(0, 80) || 'Untitled draft',
    scenes,
  });
}
