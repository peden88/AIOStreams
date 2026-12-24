import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { neighbours, episodeWindow, detailTarget } from '../src/lib/performance/browse.ts';

test('prediction goes to the series for an episode and excludes non-title items', () => {
  assert.equal(detailTarget({ Type: 'Episode', SeriesId: 's', Id: 'e' }), 's');
  assert.equal(detailTarget({ Type: 'Movie', Id: 'm' }), 'm');
  assert.equal(detailTarget({ Type: 'TvChannel', Id: 'c' }), undefined);
  assert.equal(detailTarget({ Type: 'Episode', Id: 'e' }), undefined);
  assert.equal(detailTarget({ Type: 'Episode', SeriesId: null }), undefined);
  const hook = readFileSync(new URL('../src/lib/performance/browse-ahead.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(hook, /PlaybackInfo|requestVersions|MediaSources|\/Items\//);
  assert.match(hook, /card.contains\(document.activeElement\)/);
});

test('nearby queries are next first and never wrap or fetch all episodes', () => {
  const list = ['one','two','three'].map(Id => ({Id}));
  assert.deepEqual(neighbours(list, 'two'), ['three','one']);
  assert.deepEqual(neighbours(list, 'one'), ['two']);
  assert.deepEqual(neighbours(list, 'three'), ['two']);
  assert.deepEqual(neighbours(list, 'missing'), []);
  assert.deepEqual(neighbours([{Id:'a'},{}], 'a'), []);
});

test('every selected episode and both neighbours fit even on long seasons', () => {
  for (const count of [1, 32, 33, 75, 1000]) {
    for (let i=0; i<count; i++) {
      const {start, end} = episodeWindow(count, i, true);
      assert.ok(start >= 0 && end <= count && end-start <= 32);
      assert.ok(start <= Math.max(i-1, 0) && end > Math.min(i+1, count-1));
    }
    assert.deepEqual(episodeWindow(count, -1, false), {start: 0, end: count});
  }
});
