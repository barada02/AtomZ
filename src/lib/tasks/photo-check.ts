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
 * Words: sharp / blurry, damage / nodamage, label / nolabel. Example: "mug-sharp-damage-nolabel-3.jpg".
 */
export function expectedFromName(name: string): Expected {
  const words = new Set(name.toLowerCase().replace(/\.[a-z0-9]+$/, '').split(/[^a-z]+/));
  const pick = (yes: string, no: string) => (words.has(yes) ? true : words.has(no) ? false : undefined);
  const out: Expected = {};
  const sharp = pick('sharp', 'blurry');
  const damage = pick('damage', 'nodamage');
  const label = pick('label', 'nolabel');
  if (sharp !== undefined) out.sharp = sharp;
  if (damage !== undefined) out.damageVisible = damage;
  if (label !== undefined) out.labelReadable = label;
  return out;
}
