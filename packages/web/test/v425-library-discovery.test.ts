import assert from 'node:assert/strict';
import test from 'node:test';
import type {BaseItemDto} from '../src/lib/jellyfin/types';
import {filterLibrary,mergeDiscovery} from '../src/lib/performance/library-v425.ts';
import {parseSmartRows,diverseRecommendationSeeds} from '../src/lib/performance/personalisation.ts';
import {automaticReleaseCandidates,inReleaseWindow,RELEASE_AUTO_INTERVAL} from '../src/lib/performance/release-centre.ts';
const title=(id:string,patch:Partial<BaseItemDto>={}):BaseItemDto=>({Id:id,Type:'Series',Name:id,...patch});
test('smart shelves accept personal lists, followed series and validated watch statuses',()=>{
  const rows=['list:abc','followed','status:planned','status:dropped','status:invalid'].map((source,i)=>({id:'r'+i,name:source,source}));
  assert.deepEqual(parseSmartRows(rows).map(r=>r.source),rows.slice(0,4).map(r=>r.source));
});
test('library search is accent-insensitive and unknown watched state is not unwatched',()=>{
  const rows=[title('a',{Name:'Éclair',UserData:{Played:false},CommunityRating:7}),title('b',{Name:'Eclair 2',CommunityRating:9}),title('c',{Name:'Other',UserData:{Played:true}})];
  assert.deepEqual(filterLibrary(rows,'unwatched','eclair','rating').map(i=>i.Id),['a']);
  assert.deepEqual(filterLibrary(rows,'all','eclair','rating').map(i=>i.Id),['b','a']);
  assert.equal(rows[0].Id,'a');
});
test('cross catalogue results interleave, deduplicate confirmed identities and retain watched evidence',()=>{
  const a=title('a',{ProviderIds:{Tmdb:'10'},UserData:{Played:false}});
  const alias=title('b',{ProviderIds:{Tmdb:'10'},UserData:{Played:true}});
  const other=title('c',{ProviderIds:{Tmdb:'11'}});
  assert.deepEqual(mergeDiscovery([[a,other],[alias,title('d')]],'Series',[]).map(i=>i.Id),['b','c','d']);
  assert.deepEqual(mergeDiscovery([[a],[other]],'Series',[a]).map(i=>i.Id),['c']);
  assert.equal(mergeDiscovery([[title('a',{ProviderIds:{Imdb:'tt1',Mal:'1'}})],[title('b',{ProviderIds:{Imdb:'tt1',Mal:'2'}})]],'Series',[]).length,2);
});
test('recommendation seeds prioritize explicit feedback and diversify history without increasing requests',()=>{
  const movie=title('m',{Type:'Movie'});
  const history=[title('episode',{Type:'Episode',SeriesId:'a'}),title('b'),movie];
  assert.deepEqual(diverseRecommendationSeeds([],history,[]).map(i=>i.Id),['a','m']);
  assert.deepEqual(diverseRecommendationSeeds([title('fav')],history,[]).map(i=>i.Id),['fav','m']);
});
test('automatic release rotation reaches older unchecked episodes instead of repeatedly checking newest six',()=>{
  const now=Date.parse('2026-12-10T12:00:00Z');
  const items=Array.from({length:10},(_,i):BaseItemDto=>({Id:String(i),Type:'Episode',SeriesId:'s',PremiereDate:new Date(now-i*3600000).toISOString()}));
  const checks=Object.fromEntries(items.slice(0,6).map(i=>[i.Id!,{status:'awaiting-sources' as const,english:'unknown' as const,at:now-RELEASE_AUTO_INTERVAL-1}]));
  assert.deepEqual(automaticReleaseCandidates(items,['s'],checks,now).map(i=>i.Id),['6','7','8']);
  assert.equal(inReleaseWindow({PremiereDate:'2026-12-14'},'next-week',new Date(now),now),true);
  assert.equal(inReleaseWindow({PremiereDate:'2026-12-20'},'next-week',new Date(now),now),false);
});
