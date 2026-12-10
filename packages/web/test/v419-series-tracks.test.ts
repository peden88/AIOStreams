import test from 'node:test';
import assert from 'node:assert/strict';
import { readSeriesTracks, editSeriesTracks, matchSeriesTrack, audioPreference, subtitlePreference, MAX_SERIES_TRACKS, seriesTracksKey } from '../src/lib/playback/series-tracks.ts';
const same = (a: string, b?: string) => a === b;
test('portable choices contain no stream-specific ids or arbitrary data', () => {
  assert.deepEqual(readSeriesTracks([{ seriesId: 's', audio: { lang: 'ENG', kind: 'main', id: 'old' }, subtitle: null, url: 'secret' }]), [{ seriesId: 's', audio: { lang: 'eng', kind: 'main' }, subtitle: null }]);
  assert.deepEqual(readSeriesTracks([{ seriesId: 's', audio: { lang: 'und', kind: 'main' } }, { seriesId: 'bad', subtitle: { lang: 'eng', kind: 'bad' } }]), []);
  assert.equal(audioPreference('und','main'), undefined);
  assert.equal(subtitlePreference(undefined,'forced'), undefined);
});
test('audio and subtitle settings are independently saved and cleared', () => {
  let list = editSeriesTracks([], 's', { audio: { lang: 'eng', kind: 'main' } });
  list = editSeriesTracks(list, 's', { subtitle: null });
  assert.deepEqual(list, [{ seriesId:'s', audio:{lang:'eng',kind:'main'}, subtitle:null }]);
  list = editSeriesTracks(list, 's', { audio: undefined });
  assert.deepEqual(list,[{seriesId:'s',subtitle:null}]);
  assert.deepEqual(editSeriesTracks(list,'s',{subtitle:undefined}),[]);
});
test('track matching uses language and kind rather than index or order', () => {
  const tracks = [{id:'0',lang:'jpn',kind:'main'},{id:'1',lang:'eng',kind:'commentary'},{id:'7',lang:'eng',kind:'main'}];
  assert.equal(matchSeriesTrack({lang:'eng',kind:'main'}, tracks, same),'7');
  assert.equal(matchSeriesTrack({lang:'eng',kind:'description'}, tracks, same),undefined);
});
test('anime forced and signs fallback never chooses normal or SDH', () => {
  const tracks = [{id:'full',lang:'eng',kind:'normal'},{id:'signs',lang:'eng',kind:'signs'},{id:'forced',lang:'jpn',kind:'forced'}];
  assert.equal(matchSeriesTrack({lang:'eng',kind:'forced'},tracks,same,true),'signs');
  assert.equal(matchSeriesTrack({lang:'eng',kind:'forced'},[tracks[0],tracks[2]],same,true),undefined);
  assert.equal(matchSeriesTrack({lang:'eng',kind:'forced'},[...tracks,{id:'exact',lang:'eng',kind:'forced'}],same,true),'exact');
});
test('profile storage is bounded and isolated', () => {
  const rows = Array.from({length:MAX_SERIES_TRACKS+1},(_,i)=>({seriesId:String(i),subtitle:null}));
  assert.equal(readSeriesTracks(rows).length,MAX_SERIES_TRACKS);
  assert.notEqual(seriesTracksKey('a','1'),seriesTracksKey('a','2'));
  assert.notEqual(seriesTracksKey('a','1'),seriesTracksKey('b','1'));
});
