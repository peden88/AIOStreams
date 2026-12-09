import assert from 'node:assert/strict';
import test from 'node:test';
import { previewVolume, TRAILER_VOLUME_STEPS, liveClockSample, liveClockFrozen } from '../src/lib/performance/v413.ts';
import { slowFrameShare } from '../src/lib/performance/capture.ts';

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

test('frozen watchdog requires previous progress and ten seconds without advance', () => {
  let sample = liveClockSample(undefined, 0, 0);
  for (let t = 1000; t <= 15000; t += 1000) sample = liveClockSample(sample, 0, t);
  assert.equal(liveClockFrozen(sample), false);
  sample = liveClockSample(sample, 1000, 16000);
  for (let t = 17000; t < 26000; t += 1000) sample = liveClockSample(sample, 1000, t);
  assert.equal(liveClockFrozen(sample), false);
  sample = liveClockSample(sample, 1000, 26000);
  assert.equal(liveClockFrozen(sample), true);
  assert.equal(liveClockFrozen(liveClockSample(sample, 2000, 27000)), false);
  assert.equal(liveClockFrozen(liveClockSample(sample, 1000, 35000)), false);
  assert.equal(liveClockFrozen(liveClockSample(sample, 0, 27000)), false);
});

test('slow-frame percentage uses valid frame intervals only', () => {
  assert.equal(slowFrameShare([]), null);
  assert.equal(slowFrameShare([NaN, 0, Infinity]), null);
  assert.equal(slowFrameShare([16, 20, 33.4, 50, 80]), 40);
  assert.equal(slowFrameShare([16, NaN, 0, 50]), 50);
});
