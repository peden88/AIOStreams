import test from 'node:test';
import assert from 'node:assert/strict';
import {animeClassification,summarizeReleaseSources,releaseCheckCandidates} from '../src/lib/performance/release-centre.ts';
import type {BaseItemDto} from '../src/lib/jellyfin/types';
test('anime recognition uses explicit metadata and keeps animation without origin unknown',()=>{
 assert.equal(animeClassification({Genres:['Anime']}),'anime');
 assert.equal(animeClassification({}, {Genres:['Animation'],ProductionLocations:['Japan']}),'anime');
 assert.equal(animeClassification({Genres:['Animation']}),'unknown');
 assert.equal(animeClassification({Genres:['Drama']}),'other');
 assert.equal(animeClassification({}),'unknown');
});
test('source checks reject notices and do not infer dubbed audio from subtitles',()=>{
 assert.equal(summarizeReleaseSources([{Id:'a',Type:'Placeholder'}],1).status,'awaiting-sources');
 assert.equal(summarizeReleaseSources([{Id:'a',MediaStreams:[{Type:'Subtitle',Language:'eng'}]}],1).english,'unknown');
 assert.equal(summarizeReleaseSources([{Id:'a',MediaStreams:[{Type:'Audio',Language:'eng'}]}],1).english,'reported');
 assert.equal(summarizeReleaseSources([{Id:'a'}],1,true).status,'temporarily-failed');
});
test('batch checks only recent released unwatched followed episodes and are capped',()=>{
 const now=Date.parse('2026-12-10T12:00:00Z');
 const e=(id:string,extra:Partial<BaseItemDto>={}):BaseItemDto=>({Id:id,Type:'Episode',SeriesId:'s',PremiereDate:'2026-12-10',...extra});
 const items=[...Array.from({length:10},(_,i)=>e(String(i))),e('future',{PremiereDate:'2026-12-11'}),e('old',{PremiereDate:'2026-11-01'}),e('other',{SeriesId:'x'}),e('watched',{UserData:{Played:true}})];
 assert.equal(releaseCheckCandidates(items,['s'],now).length,6);
 assert.deepEqual(releaseCheckCandidates(items.slice(-4),['s'],now),[]);
});
