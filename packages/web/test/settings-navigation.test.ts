import assert from 'node:assert/strict';
import test from 'node:test';
import { settingsEntryMatches, settingsPaneCache, settingsStep } from '../src/lib/input/settings-navigation.ts';

test('category and form navigation never skips or wraps', () => {
  const ids = ['audio', 'subtitles', 'interface', 'browsing'];
  assert.equal(settingsStep(ids, 'subtitles', 1), 'interface');
  assert.equal(settingsStep(ids, 'subtitles', -1), 'audio');
  assert.equal(settingsStep(ids, 'audio', -1), undefined);
  assert.equal(settingsStep(ids, 'browsing', 1), undefined);
  assert.equal(settingsStep(ids, 'missing', 1), undefined);
});

test('pane cache deduplicates, evicts, and respects available profiles and memory', () => {
  const ids = ['audio', 'subtitles', 'interface', 'browsing'];
  assert.deepEqual(settingsPaneCache('interface', ['audio', 'audio', 'missing', 'subtitles'], ids, 3), ['interface', 'audio', 'subtitles']);
  assert.deepEqual(settingsPaneCache('interface', ['audio', 'subtitles'], ids, 1), ['interface']);
  assert.deepEqual(settingsPaneCache('browsing', ['interface', 'audio', 'subtitles'], ids, 2), ['browsing', 'interface']);
});

test('Right and Select cannot enter a stale or abandoned pane', () => {
  assert.equal(settingsEntryMatches('audio', 'audio', 'audio', 'audio'), true);
  assert.equal(settingsEntryMatches('audio', 'audio', 'player', 'audio'), false);
  assert.equal(settingsEntryMatches('audio', 'player', 'audio', 'player'), false);
  assert.equal(settingsEntryMatches('audio', 'audio', 'audio', undefined), false);
  assert.equal(settingsEntryMatches(null, 'audio', 'audio', 'audio'), false);
});
