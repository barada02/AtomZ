import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reviewBrief, shotPassed, type ShotFinding } from './evidence.ts';
import { TEMPLATES } from '../templates.ts';

const template = TEMPLATES[0];
const pass = { sharp: true, subjectVisible: true, requirementMet: true, tip: '' };

test('private photos are described but never marked as attached', () => {
  const findings: ShotFinding[] = [
    { shot: template.shots[0], checks: pass, keptOnDevice: false },
    { shot: template.shots[3], checks: pass, keptOnDevice: true, privacyNote: 'address on shipping label' },
    { shot: template.shots[2], keptOnDevice: false },
  ];
  const brief = reviewBrief(template, 'Arrived cracked.', findings);
  assert.match(brief, /Whole item.*Photo attached\./);
  assert.match(brief, /Shipping box.*kept on the device for privacy \(address on shipping label\); not attached\./);
  assert.match(brief, /Serial or model label.*no photo\./);
  assert.equal(brief.match(/Photo attached/g)?.length, 1);
  assert.match(brief, /Policy: Claims must be filed/);
});

test('a shot passes only when every check is true', () => {
  assert.equal(shotPassed(pass), true);
  assert.equal(shotPassed({ ...pass, sharp: false }), false);
  assert.equal(shotPassed({ ...pass, requirementMet: false }), false);
});

test('every template has a unique id and four shots with unique ids', () => {
  assert.equal(new Set(TEMPLATES.map((t) => t.id)).size, TEMPLATES.length);
  for (const t of TEMPLATES) {
    assert.equal(t.shots.length, 4);
    assert.equal(new Set(t.shots.map((s) => s.id)).size, 4);
  }
});
