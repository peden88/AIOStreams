import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CAROUSEL_HEIGHTS, LIVE_CAROUSEL_HEIGHTS, CAROUSEL_OPACITIES,
  CONTROL_TIMEOUTS, HOME_DENSITIES, supportsVisualPolish, controlTimeoutMs,
  homeDensityForHost, singleHomeRow, pausePlaybackStatus,
} from '../src/lib/performance/visual-polish.ts';

test('visual preferences are restricted to packaged app hosts', () => {
  for (const host of ['android-app', 'desktop']) {
    assert.equal(supportsVisualPolish(host), true);
    for (const density of HOME_DENSITIES) {
      assert.equal(homeDensityForHost(host, density), density);
    }
    for (const seconds of CONTROL_TIMEOUTS) {
      assert.equal(controlTimeoutMs(host, seconds, true), seconds * 1000);
      assert.equal(controlTimeoutMs(host, seconds, false), 5000);
    }
    assert.equal(controlTimeoutMs(host, 0, true), 5000);
    assert.equal(controlTimeoutMs(host, NaN, true), 5000);
  }
  for (const host of ['web', 'browser', 'pwa', 'android-tv', 'unknown']) {
    assert.equal(supportsVisualPolish(host), false);
    assert.equal(homeDensityForHost(host, 'compact'), 'standard');
    assert.equal(homeDensityForHost(host, 'large'), 'standard');
    assert.equal(controlTimeoutMs(host, 15, true), 5000);
  }
});

test('existing carousel and timeout defaults remain selectable', () => {
  assert.deepEqual(CAROUSEL_HEIGHTS, [25, 30, 35, 40, 45, 50]);
  assert.deepEqual(LIVE_CAROUSEL_HEIGHTS, [0, ...CAROUSEL_HEIGHTS]);
  assert.equal(CAROUSEL_OPACITIES[0], 0);
  assert.equal(CAROUSEL_OPACITIES.at(-1), 100);
  assert.ok(CONTROL_TIMEOUTS.includes(5));
  assert.ok(HOME_DENSITIES.includes('standard'));
});

test('pause projection reports media remaining and rate-adjusted finish time', () => {
  const now = 1_000_000;
  assert.deepEqual(pausePlaybackStatus(30_000, 120_000, 1, now),
    { remainingMs: 90_000, progress: 25, endsAt: now + 90_000 });
  assert.deepEqual(pausePlaybackStatus(30_000, 120_000, 1.5, now),
    { remainingMs: 90_000, progress: 25, endsAt: now + 60_000 });
  assert.equal(pausePlaybackStatus(30_000, 120_000, 1, now + 30_000)?.endsAt, now + 120_000);
  for (const invalid of [0, -1, NaN, Infinity]) {
    assert.equal(pausePlaybackStatus(30_000, 120_000, invalid, now)?.endsAt, now + 90_000);
  }
});

test('pause projection clamps positions and omits unknown durations', () => {
  assert.deepEqual(pausePlaybackStatus(-50, 100, 1, 0),
    { remainingMs: 100, progress: 0, endsAt: 100 });
  assert.deepEqual(pausePlaybackStatus(150, 100, 1, 0),
    { remainingMs: 0, progress: 100, endsAt: 0 });
  for (const duration of [0, -1, NaN, Infinity]) {
    assert.equal(pausePlaybackStatus(30, duration, 1, 0), undefined);
  }
  assert.equal(pausePlaybackStatus(NaN, 100, 1, 0), undefined);
  assert.equal(pausePlaybackStatus(30, 100, 1, Infinity), undefined);
});

test('single-row Home only applies to packaged TV follow heroes in Compact and Large', () => {
  for (const host of ['android-app', 'desktop']) {
    assert.equal(singleHomeRow(host, 'compact', true, true), true);
    assert.equal(singleHomeRow(host, 'large', true, true), true);
    assert.equal(singleHomeRow(host, 'standard', true, true), false);
    assert.equal(singleHomeRow(host, 'compact', false, true), false);
    assert.equal(singleHomeRow(host, 'large', true, false), false);
  }
  assert.equal(singleHomeRow('browser', 'large', true, true), false);
  assert.equal(singleHomeRow('jellyfin-app', 'compact', true, true), false);
});
