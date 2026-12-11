import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {handoffSample,confirmedHandoff} from '../src/lib/remote/handoff.ts';
import {continuationEligible} from '../src/features/player/next-episode-policy.ts';
import {decodeDocument,emptyDocument,encodeDocument} from '../src/lib/settings/app-sync-model.ts';
const read=(p:string)=>readFileSync(new URL('../src/'+p,import.meta.url),'utf8');
test('handoff accepts advancing same-item server check-ins, rejects stale, paused and wrong-item reports',()=>{
 const start=Date.parse('2026-12-10T12:00:00Z');
 const sample=(delta:number,position:number,paused=false,id='a')=>handoffSample({NowPlayingItem:{Id:id},LastPlaybackCheckIn:new Date(start+delta).toISOString(),PlayState:{IsPaused:paused,PositionTicks:position*10000}},'a',start);
 assert.ok(confirmedHandoff(sample(1000,10000),sample(5000,14000),10000));
 assert.ok(!confirmedHandoff(sample(1000,10000),sample(5000,10000),10000));
 assert.ok(!confirmedHandoff(sample(1000,10000),sample(5000,14000,true),10000));
 assert.ok(!confirmedHandoff(sample(-1000,10000),sample(5000,14000),10000));
 assert.ok(!confirmedHandoff(sample(1000,10000),sample(5000,14000,false,'other'),10000));
});
test('party Next transport and autoplay honour eligibility',()=>{
 assert.equal(continuationEligible({Id:'a',Type:'Episode',PremiereDate:'2026-12-11'},Date.parse('2026-12-10')),false);
 assert.match(read('features/player/next-episode.tsx'),/if \(\(automatic \|\| key === 'next'\) && !continuationEligible\(target\)\)/);
});
test('sync decoding measures UTF-8 bytes and rejects oversized documents',()=>{
 const doc=emptyDocument();doc.entries.a={value:'界'.repeat(140000),clock:1,writer:'device'};
 assert.throws(()=>decodeDocument(JSON.stringify(doc)));
 assert.throws(()=>encodeDocument(doc));
});
test('secondary retry is bounded, preserves original mute, and checks visibility',()=>{
 const source=read('features/player/multiscreen.ts');
 assert.match(source,/\.slice\(0,3\)/);
 assert.match(source,/attempts.current=multiscreenAttempts\(candidates\)/);
 assert.match(source,/primaryMuted:originalAudio.current.muted/);
 assert.match(source,/document.hidden/);
 assert.match(source,/player.state.paused\|\|player.state.waiting\|\|player.state.error/);
});
test('native notification opt-in stays device-local and no token is sent',()=>{
 const source=read('app/calendar/anime-release-agenda.tsx');
 assert.match(read('lib/settings/index.ts'),/'aiostreams-experimental-native-release-alerts', false/);
 assert.match(source,/type:'release-notification',title:/);
 assert.doesNotMatch(source,/type:'release-notification'[^\n]*token:/);
});
