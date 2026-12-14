import test from 'node:test';
import assert from 'node:assert/strict';
import { launcherItems, trackDetail, fitId } from '../src/lib/performance/tv-player.ts';

test('launcher excludes hidden shows, live, virtual, future and duplicate entries', () => {
  const movie = {Id:'m',Type:'Movie' as const};
  assert.deepEqual(launcherItems([movie,movie,{Type:'TvChannel',Id:'l'},
    {Type:'Episode',Id:'e',SeriesId:'s'}, {Type:'Episode',Id:'v',LocationType:'Virtual'},
    {Type:'Movie',Id:'f',PremiereDate:'2030-01-01'}], [{Type:'Series',Id:'s'}], 0), [movie]);
});
test('fit follows the series and ignores other media', () => {
  assert.equal(fitId({Type:'Episode',SeriesId:'a',Id:'b'}),'series:a');
  assert.equal(fitId({Type:'Movie',Id:'a'}),'movie:a');
  assert.equal(fitId({Type:'TvChannel',Id:'a'}),undefined);
});
test('subtitle labels preserve forced and accessibility flags', () => {
  assert.equal(trackDetail('English','english · Forced · SDH · SDH'), 'Forced · SDH');
});
