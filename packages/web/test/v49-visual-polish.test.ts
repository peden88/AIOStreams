import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CAROUSEL_HEIGHTS, LIVE_CAROUSEL_HEIGHTS, CAROUSEL_OPACITIES,
  CONTROL_TIMEOUTS, HOME_DENSITIES, supportsVisualPolish, controlTimeoutMs,
  homeDensityForHost, pausePlaybackStatus,
  PAUSE_SCREEN_FIELDS, DEFAULT_PAUSE_SCREEN_OPTIONS, pauseScreenOptionsForPlayback,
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

test('pause-screen defaults, master switches and individual options preserve baseline behavior', () => {
  const defaults = DEFAULT_PAUSE_SCREEN_OPTIONS;
  assert.ok(PAUSE_SCREEN_FIELDS.every(field => defaults[field] === true));
  assert.deepEqual(pauseScreenOptionsForPlayback(true, defaults, true), defaults);

  const saved = { ...defaults, enabled: false, title: false, dynamicRange: false, remaining: false };
  assert.deepEqual(pauseScreenOptionsForPlayback(true, saved, true), saved);
  const legacy = pauseScreenOptionsForPlayback(true, saved, false);
  assert.equal(legacy.enabled, false);
  assert.equal(legacy.title, false);
  assert.equal(legacy.synopsis, true);
  for (const field of ['resolution', 'dynamicRange', 'videoCodec', 'audio', 'remaining', 'finish', 'progress'] as const) {
    assert.equal(legacy[field], false);
  }
  assert.equal(saved.progress, true);
  // A web or unsupported player must ignore even a saved disabled master switch.
  const browser = pauseScreenOptionsForPlayback(false, saved, true);
  assert.equal(browser.enabled, true);
  assert.equal(browser.background, true);
  assert.equal(browser.title, true);
  assert.equal(browser.synopsis, true);
  assert.equal(browser.resolution, false);
  assert.equal(browser.finish, false);
});

test('each pause-screen option can be disabled independently', () => {
  for (const field of PAUSE_SCREEN_FIELDS) {
    const saved = { ...DEFAULT_PAUSE_SCREEN_OPTIONS, [field]: false };
    const effective = pauseScreenOptionsForPlayback(true, saved, true);
    for (const other of PAUSE_SCREEN_FIELDS) assert.equal(effective[other], other !== field);
  }
});
