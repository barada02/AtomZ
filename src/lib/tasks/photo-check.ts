/** Checks one claim photo. The first real task for the evidence-check app. */
import type { Fields } from '../schema';
import type { Task } from '../engine';

export const PHOTO_FIELDS = {
  sharp: { kind: 'boolean', description: 'The photo is in focus enough to see small details.' },
  itemVisible: { kind: 'boolean', description: 'A physical product or item is clearly visible.' },
  damageVisible: {
    kind: 'boolean',
    description: 'Physical damage is clearly visible: crack, dent, tear, scratch, stain or a broken part.',
  },
  labelReadable: {
    kind: 'boolean',
    description: 'A product label, serial number, barcode or model number can be read.',
  },
  problem: { kind: 'string', description: 'If the photo is not usable as evidence, one short sentence why. Otherwise empty.' },
} satisfies Fields;

export const photoCheck: Task<typeof PHOTO_FIELDS> = {
  name: 'photo-check',
  system:
    'You check photos submitted as evidence for a damaged-item claim. Judge only what is visible. ' +
    'Be strict: if unsure whether something is visible, answer false. Reply with JSON only.',
  prompt: 'Check this photo.',
  fields: PHOTO_FIELDS,
  needsReasoning: false,
};

export type Expected = Partial<Record<'sharp' | 'damageVisible' | 'labelReadable', boolean>>;

/**
 * Reads the expected answers from a file name, for the accuracy test.
 * Example: "mug-sharp-damaged-nolabel-3.jpg". Separators and case don't matter, and "no" may be
 * separate ("no-damage", "no_label"). Words left out are not scored.
 */
const WORDS: Record<string, [keyof Expected, boolean]> = {
  sharp: ['sharp', true], clear: ['sharp', true], focused: ['sharp', true],
  blurry: ['sharp', false], blur: ['sharp', false], blurred: ['sharp', false],
  damage: ['damageVisible', true], damaged: ['damageVisible', true], broken: ['damageVisible', true],
  nodamage: ['damageVisible', false], undamaged: ['damageVisible', false], intact: ['damageVisible', false],
  label: ['labelReadable', true], labelled: ['labelReadable', true], labeled: ['labelReadable', true],
  nolabel: ['labelReadable', false], unlabeled: ['labelReadable', false], unlabelled: ['labelReadable', false],
};

export function expectedFromName(name: string): Expected {
  const raw = name.toLowerCase().replace(/\.[a-z0-9]+$/, '').split(/[^a-z]+/).filter(Boolean);
  const words: string[] = [];
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] === 'no' && raw[i + 1]) words.push(`no${raw[++i]}`);
    else words.push(raw[i]);
  }
  const out: Expected = {};
  for (const w of words) {
    const hit = WORDS[w];
    if (hit) out[hit[0]] = hit[1];
  }
  return out;
}
