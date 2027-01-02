import assert from 'node:assert/strict';
import test from 'node:test';
import { adaptiveVisibleRange, wideHomeLayout, CARD_EXPANSION_MS, ADAPTIVE_ART_FADE_MS, ADAPTIVE_COLLAPSE_MS, episodeCaptionKind, adaptivePosterLabel } from '../src/lib/performance/adaptive-wide.ts';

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

test('episode rows use the correct adaptive caption policy, including merged premieres', () => {
  assert.equal(episodeCaptionKind('resume', false), 'resume');
  assert.equal(episodeCaptionKind('next-up', false), 'next-up');
  assert.equal(episodeCaptionKind('premieres', true), 'premiere');
  assert.equal(episodeCaptionKind('resume', true), 'premiere');
  assert.equal(episodeCaptionKind('upcoming', false), undefined);
  assert.equal(episodeCaptionKind('live', false), undefined);
});

test('closed adaptive posters show only remaining time or premiere airtime, not episode text', () => {
  assert.equal(adaptivePosterLabel('resume', '17m left', 'Sun 3 Jan'), '17m left');
  assert.equal(adaptivePosterLabel('resume', '', 'Sun 3 Jan'), undefined);
  assert.equal(adaptivePosterLabel('next-up', '17m left', 'Sun 3 Jan'), undefined);
  assert.equal(adaptivePosterLabel('pinned', '17m left', 'Sun 3 Jan'), undefined);
  assert.equal(adaptivePosterLabel('premiere', '17m left', 'Sun 3 Jan · 18:00'), 'Sun 3 Jan · 18:00');
  assert.equal(adaptivePosterLabel('premiere', undefined, 'Sun 3 Jan'), 'Sun 3 Jan');
  assert.equal(adaptivePosterLabel('premiere'), undefined);
});
