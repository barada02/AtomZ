import { test } from 'node:test';
import assert from 'node:assert/strict';
import { afterLocal, decideRoute, estimateTokens, type RouteInput } from './router.ts';

const base: RouteInput = {
  privacy: 'cloud-ok',
  cloudConsent: true,
  deviceReady: true,
  estimatedTokens: 200,
  imageCount: 1,
  unsupportedParts: 0,
  needsReasoning: false,
};

test('short structured task runs locally with cloud fallback', () => {
  const r = decideRoute(base);
  assert.equal(r.target, 'local');
  assert.equal(r.fallback, 'cloud');
});

test('local-only data never routes to the cloud', () => {
  for (const change of [{}, { deviceReady: false }, { estimatedTokens: 9000 }, { needsReasoning: true }, { unsupportedParts: 1 }]) {
    const r = decideRoute({ ...base, privacy: 'local-only', ...change });
    assert.notEqual(r.target, 'cloud', JSON.stringify(change));
    assert.equal(r.fallback, 'none');
  }
});

test('local-only data is blocked when the device cannot handle it', () => {
  assert.equal(decideRoute({ ...base, privacy: 'local-only', deviceReady: false }).target, 'blocked');
  assert.equal(decideRoute({ ...base, privacy: 'local-only', estimatedTokens: 5000 }).target, 'blocked');
});

test('without consent, cloud-ok data behaves like local-only', () => {
  assert.equal(decideRoute({ ...base, cloudConsent: false, deviceReady: false }).target, 'blocked');
  assert.equal(decideRoute({ ...base, cloudConsent: false }).fallback, 'none');
});

test('long input, too many images, unsupported input, reasoning or no device go to the cloud', () => {
  for (const change of [
    { estimatedTokens: 3001 },
    { imageCount: 2 },
    { unsupportedParts: 1 },
    { needsReasoning: true },
    { deviceReady: false },
  ]) {
    assert.equal(decideRoute({ ...base, ...change }).target, 'cloud', JSON.stringify(change));
  }
});

test('the token limit is inclusive and configurable', () => {
  assert.equal(decideRoute({ ...base, estimatedTokens: 3000 }).target, 'local');
  assert.equal(decideRoute({ ...base, estimatedTokens: 3000 }, { maxLocalTokens: 2000, maxLocalImages: 1 }).target, 'cloud');
});

test('afterLocal escalates only when a fallback is allowed', () => {
  assert.equal(afterLocal(decideRoute(base), true), 'done');
  assert.equal(afterLocal(decideRoute(base), false), 'cloud');
  assert.equal(afterLocal(decideRoute({ ...base, privacy: 'local-only' }), false), 'failed');
});

test('token estimate rounds up and counts images', () => {
  assert.equal(estimateTokens('abcde'), 2);
  assert.equal(estimateTokens('', 2), 600);
  // Lab: 2,977 characters measured 609 tokens. The estimate must not be lower.
  assert.ok(estimateTokens('x'.repeat(2977)) >= 609);
});
