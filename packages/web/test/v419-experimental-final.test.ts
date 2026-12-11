import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {readSeriesTracks,editSeriesTracks,effectiveSeriesSound} from '../src/lib/playback/series-tracks.ts';
import {handoffSample,confirmedHandoff} from '../src/lib/remote/handoff.ts';
import {addQualityEvent,qualityTotals,readQualityDays} from '../src/lib/playback/quality-stats.ts';
test('series sound is independent of audio tracks and opt-in',()=>{
 const global={overallBoost:0,dialogueBoost:0,nightStrength:0 as const},saved={overallBoost:6,dialogueBoost:9,nightStrength:2 as const};
 let list=editSeriesTracks([],'a',{sound:saved});
 assert.deepEqual(list,[{seriesId:'a',sound:saved}]);
 list=editSeriesTracks(list,'a',{subtitle:null});
 assert.deepEqual(list[0].sound,saved);
 assert.deepEqual(effectiveSeriesSound(global,saved,false),global);
 assert.deepEqual(effectiveSeriesSound(global,saved,true),saved);
 assert.deepEqual(readSeriesTracks([{seriesId:'a',sound:{...saved,overallBoost:999}}]),[]);
 assert.deepEqual(editSeriesTracks(list,'a',{sound:undefined}),[{seriesId:'a',subtitle:null}]);
});
test('handoff requires two advancing fresh reports of the requested title',()=>{
 const start=Date.parse('2026-12-10T12:00:00Z');
 const sample=(at:number,position:number,paused=false,id='a')=>handoffSample({NowPlayingItem:{Id:id},LastPlaybackCheckIn:new Date(at).toISOString(),PlayState:{IsPaused:paused,PositionTicks:position*10000}},'a',start);
 assert.equal(sample(start-1,1000),undefined);
 assert.equal(sample(start+1,1000,true),undefined);
 assert.equal(sample(start+1,1000,false,'b'),undefined);
 const a=sample(start+1000,10000),b=sample(start+4000,13000);
 assert.equal(confirmedHandoff(undefined,b,10000),false);
 assert.equal(confirmedHandoff(a,a,10000),false);
 assert.equal(confirmedHandoff(a,b,10000),true);
 assert.equal(confirmedHandoff(a,b,200000),false);
});
test('quality counters are bounded, independent and contain no title data',()=>{
 let rows=addQualityEvent([], '2026-12-10','starts');
 rows=addQualityEvent(rows,'2026-12-10','stalls');
 assert.deepEqual(qualityTotals(rows),{starts:1,stalls:1,errors:0});
 assert.deepEqual(readQualityDays([{day:'2026-12-10',starts:1,title:'secret'}]),[{day:'2026-12-10',starts:1,stalls:0,errors:0}]);
});
test('all final experimental features are opt-in and excluded from sync',()=>{
 const read=(p:string)=>readFileSync(new URL('../src/'+p,import.meta.url),'utf8');
 const settings=read('lib/settings/index.ts');
 for(const key of ['series-sound','remote-mappings','device-handoff','connected-remote','multiscreen','playback-quality-stats'])
   assert.ok(settings.includes("'aiostreams-experimental-"+key+"', false"),key);
 assert.ok(read('lib/settings/app-sync.ts').includes("key.startsWith('aiostreams-experimental-')"));
});
test('native multiscreen is a separate engine and stops on main playback transitions',()=>{
 const native=readFileSync(new URL('../../android/app/src/main/kotlin/io/github/viren070/aiostreams/Playback.kt',import.meta.url),'utf8');
 const activity=readFileSync(new URL('../../android/app/src/main/kotlin/io/github/viren070/aiostreams/MainActivity.kt',import.meta.url),'utf8');
 assert.match(native,/val next=try\{if\(useMpv\)MpvEngine\(context\) else ExoEngine\(context\)\}/);
 assert.match(native,/next\.release\(\)/);
 assert.match(native,/if\(!shown\)stopMultiscreen\(\)/);
 assert.match(activity,/if\(!primaryLive\|\|!playback\.acceptsPrimaryHandoff\([^\n]+\)\)playback\.stopMultiscreen\(\)/);
});
