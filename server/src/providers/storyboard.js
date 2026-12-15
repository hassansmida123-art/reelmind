import { env } from '../config/env.js';

// A fixed three-shot example for presenting the real renderer offline.
// It is only selected for the matching classroom preset.
export const storyboard = [
  {
    art: 'orbit',
    imagePrompt: 'A lone astronaut on a ridge beneath a ringed planet',
    en: 'On my last orbit, I heard a signal from the planet below.',
    fr: 'Lors de ma dernière orbite, un signal est venu de la planète.',
  },
  {
    art: 'signal',
    imagePrompt: 'A reflection in the visor as the radio crackles',
    en: 'It was my own voice, calling from thirty years in the future.',
    fr: 'Ma propre voix me parlait, trente ans dans le futur.',
  },
  {
    art: 'launch',
    imagePrompt: 'The rocket rises through the dust at sunset',
    en: 'I finally understood the message. This time, I took the long way home.',
    fr: 'Enfin, j’ai compris le message. Cette fois, je suis rentrée par le chemin le plus long.',
  },
];

export function isStoryboard({ prompt, style, targetSeconds }) {
  return env.classroom && style === 'realistic' &&
    targetSeconds === 15 && /^the last orbit[.!]?$/i.test(prompt.trim());
}
