import assert from 'node:assert/strict';
import test from 'node:test';
import { hideWatchedTitles, playbackMethod, skipPromptFresh } from '../src/lib/performance/v412.ts';

test('skip prompt modes preserve timeout and do not resurrect absent offers', () => {
  assert.equal(skipPromptFresh('timeout', true, true), true);
  assert.equal(skipPromptFresh('timeout', false, true), false);
  assert.equal(skipPromptFresh('segment', false, true), true);
  assert.equal(skipPromptFresh('segment', true, false), false);
  assert.equal(skipPromptFresh('controls', true, true), false);
});

test('library filtering hides only explicitly played titles without mutating source order', () => {
  const items = [{ Id: 'a', UserData: { Played: true } }, { Id: 'b', UserData: { Played: false } },
    { Id: 'c', UserData: null }, { Id: 'd' }];
  assert.equal(hideWatchedTitles(items, false), items);
  assert.deepEqual(hideWatchedTitles(items, true).map(i => i.Id), ['b', 'c', 'd']);
  assert.equal(items.length, 4);
});

test('playback method is not asserted before playback starts', () => {
  assert.equal(playbackMethod(false, false), undefined);
  assert.equal(playbackMethod(false, true), undefined);
  assert.equal(playbackMethod(true, false), 'direct');
  assert.equal(playbackMethod(true, true), 'transcode');
});
