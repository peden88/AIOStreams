import test from 'node:test';
import assert from 'node:assert/strict';
import {readFollowedSeries,toggleFollowedSeries,MAX_FOLLOWED} from '../src/lib/performance/personal-library.ts';
import {readReleaseChecks,recordReleaseCheck,automaticReleaseCandidates,seasonCompletion,RELEASE_AUTO_INTERVAL} from '../src/lib/performance/release-centre.ts';
import type {BaseItemDto} from '../src/lib/jellyfin/types';
const now=Date.parse('2026-12-10T12:00:00Z');
const title=(Id:string)=>({Id,Type:'Series'});
test('following is a bounded independent series collection',()=>{
 const list=readFollowedSeries(Array.from({length:MAX_FOLLOWED+1},(_,i)=>title(String(i))));
 assert.equal(list.length,MAX_FOLLOWED);assert.equal(toggleFollowedSeries(list,title('0')).length,MAX_FOLLOWED-1);
 assert.deepEqual(readFollowedSeries([{Id:'a',Type:'Movie'}]),[]);
});
test('source and English alerts are separately deduplicated and errors never alert',()=>{
 const result={status:'available' as const,english:'unknown' as const,at:now};
 const first=recordReleaseCheck(undefined,result,true);assert.equal(first.source,true);assert.equal(first.english,false);
 const second=recordReleaseCheck(first.entry,{...result,english:'reported'},true);assert.equal(second.source,false);assert.equal(second.english,true);
 assert.equal(recordReleaseCheck(second.entry,{...result,english:'reported'},true).english,false);
 assert.equal(recordReleaseCheck(undefined,{...result,status:'temporarily-failed'},true).source,false);
 assert.equal(recordReleaseCheck(undefined,result,false).source,false);
});
test('stored check summaries discard stale data and never store source URLs',()=>{
 const v=readReleaseChecks({a:{status:'available',english:'reported',at:now,url:'secret'},b:{status:'available',english:'reported',at:0}},now);
 assert.deepEqual(Object.keys(v),['a']);assert.equal('url' in v.a,false);
});
test('automatic checks are capped and respect per-episode cooldown',()=>{
 const items:BaseItemDto[]=Array.from({length:8},(_,i)=>({Id:String(i),Type:'Episode',SeriesId:'s',PremiereDate:'2026-12-10'}));
 const recent={status:'awaiting-sources' as const,english:'unknown' as const,at:now-RELEASE_AUTO_INTERVAL+1};
 const selected=automaticReleaseCandidates(items,['s'],{'0':recent},now);
 assert.equal(selected.length,3);assert.ok(!selected.some(e=>e.Id==='0'));
 assert.deepEqual(automaticReleaseCandidates(items,[],{},now),[]);
});
test('season progress excludes other seasons and respects release offset',()=>{
 const items:BaseItemDto[]=[{Id:'1',Type:'Episode',ParentIndexNumber:1,IndexNumber:1,PremiereDate:'2026-12-09',UserData:{Played:true}},{Id:'2',Type:'Episode',ParentIndexNumber:1,IndexNumber:2,PremiereDate:'2026-12-11'},{Id:'3',Type:'Episode',ParentIndexNumber:2,IndexNumber:1,PremiereDate:'2026-12-09'}];
 assert.equal(seasonCompletion(items,1,-2,now).remaining,1);
 assert.equal(seasonCompletion(items,1,0,now).known,2);
});
