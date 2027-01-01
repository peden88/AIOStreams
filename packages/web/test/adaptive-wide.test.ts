import assert from 'node:assert/strict';
import test from 'node:test';
import { adaptiveVisibleRange, wideHomeLayout, CARD_EXPANSION_MS, ADAPTIVE_ART_FADE_MS, ADAPTIVE_COLLAPSE_MS } from '../src/lib/performance/adaptive-wide.ts';

test('only landscape Home media rows opt in; live TV and custom geometry are excluded', () => {
  for (const mode of ['adaptive', 'portrait', 'landscape'] as const) {
    assert.equal(wideHomeLayout(mode, 'wide', 'resume'), mode);
    assert.equal(wideHomeLayout(mode, 'wide', 'live'), 'landscape');
    assert.equal(wideHomeLayout(mode, 'poster', 'view:1'), 'landscape');
    assert.equal(wideHomeLayout(mode, 'wide', 'custom', true), 'landscape');
  }
});

test('windowing uses actual boundaries when the first or middle card expands', () => {
  const first = [[0, 240], [250, 330], [340, 420], [430, 510]] as const;
  const middle = [[0, 80], [90, 330], [340, 420], [430, 510]] as const;
  assert.deepEqual(adaptiveVisibleRange(first.length, 260, 400, i => first[i]), [1, 4]);
  assert.deepEqual(adaptiveVisibleRange(middle.length, 100, 300, i => middle[i]), [1, 3]);
  assert.deepEqual(adaptiveVisibleRange(middle.length, 450, 550, i => middle[i]), [3, 4]);
  assert.deepEqual(adaptiveVisibleRange(0, 0, 100, () => [0, 0]), [0, 0]);
});

test('card shape transitions are three times slower without changing focus dwell', () => {
  assert.equal(CARD_EXPANSION_MS, 3 * 250);
  assert.equal(ADAPTIVE_ART_FADE_MS, 3 * 220);
  assert.equal(ADAPTIVE_COLLAPSE_MS, 3 * 150);
});
