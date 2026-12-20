import assert from 'node:assert/strict';
import test from 'node:test';
import { previewVolume, TRAILER_VOLUME_STEPS } from '../src/lib/performance/v413.ts';

test('preview gain is relative, bounded, and leaves its base unchanged', () => {
  const normal = 0.8;
  assert.equal(previewVolume(normal, 25), 0.2);
  assert.equal(previewVolume(normal, 0), 0);
  assert.equal(previewVolume(normal, 100), normal);
  assert.equal(previewVolume(normal, 150), normal);
  assert.equal(previewVolume(normal, -5), 0);
  assert.equal(previewVolume(normal, NaN), 0.2);
  assert.equal(previewVolume(1.3, 100), 1.3);
  assert.equal(TRAILER_VOLUME_STEPS.length, 21);
  assert.equal(TRAILER_VOLUME_STEPS.at(-1), 100);
});
