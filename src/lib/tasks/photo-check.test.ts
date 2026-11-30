import { test } from 'node:test';
import assert from 'node:assert/strict';
import { expectedFromName } from './photo-check.ts';

test('reads expected answers from file names', () => {
  assert.deepEqual(expectedFromName('mug-sharp-damage-nolabel-3.jpg'), { sharp: true, damageVisible: true, labelReadable: false });
  assert.deepEqual(expectedFromName('Box_Blurry_NoDamage_Label.PNG'), { sharp: false, damageVisible: false, labelReadable: true });
  assert.deepEqual(expectedFromName('IMG_1234.jpg'), {});
});

test('accepts word variants and a separate "no"', () => {
  assert.deepEqual(expectedFromName('Damaged_Charger.jpeg'), { damageVisible: true });
  assert.deepEqual(expectedFromName('cable-no-damage-no_label-blurred.jpg'), { damageVisible: false, labelReadable: false, sharp: false });
  assert.deepEqual(expectedFromName('mug_undamaged_labeled_clear.png'), { damageVisible: false, labelReadable: true, sharp: true });
});
