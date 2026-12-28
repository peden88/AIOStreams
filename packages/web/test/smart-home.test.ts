import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseSmartRows, smartRowItems, smartDateRange, smartRowsKey, moveSmartRow, MAX_SMART_ROWS, type SmartRow } from '../src/lib/performance/personalisation.ts';
import { smartRequestGate } from '../src/lib/performance/smart-request-gate.ts';
import { mergeCollection } from '../src/lib/settings/collection-merge.ts';
import type { BaseItemDto } from '../src/lib/jellyfin/types.ts';

function row(patch: Partial<SmartRow> = {}) {
  return parseSmartRows([{ id:'row1', name:'Example', source:'favourites', ...patch }])[0];
}
const now = new Date(2026,11,28,12).getTime();
const when = (days: number) => { const d = new Date(now); d.setDate(d.getDate()+days); return d.toISOString(); };
function item(id: string, patch: Partial<BaseItemDto> = {}): BaseItemDto {
  return {Id:id, Type:'Movie', Name:id, PremiereDate:when(-1), LocationType:'File',
    UserData:{Played:false}, Genres:['Animation'], CommunityRating:8, ...patch};
}
test('legacy rows migrate without losing identity and parse is idempotent', () => {
  const original = {id:'old',name:'Old row',source:'view:catalog',filter:'unwatched',sort:'rating',limit:30,enabled:false,placement:'before'};
  const [migrated] = parseSmartRows([original]);
  for (const [key,value] of Object.entries(original)) assert.equal(migrated[key as keyof SmartRow],value);
  assert.equal(migrated.kind,'all');
  assert.equal(migrated.watch,'any');
  assert.deepEqual(parseSmartRows([migrated]),[migrated]);
  assert.notEqual(smartRowsKey('server1','user'),smartRowsKey('server2','user'));
  assert.notEqual(smartRowsKey('server1','user1'),smartRowsKey('server1','user2'));
});
test('unsafe sources and IDs, duplicate row identities, invalid choices and overflow are bounded', () => {
  const valid = row();
  assert.deepEqual(parseSmartRows([null,{}, {...valid,source:'https://example.org'}, {...valid,id:'<bad>'}, {...valid,name:'\u0001'}, valid, valid]),[valid]);
  const [cleaned] = parseSmartRows([{...valid,limit:1000,kind:'Bad',watch:'Bad',window:'Bad',minimumReady:99,genre: 'a'.repeat(100)}]);
  assert.equal(cleaned.limit,20);
  assert.equal(cleaned.kind,'all');
  assert.equal(cleaned.minimumReady,0);
  assert.equal(cleaned.genre.length,80);
  assert.equal(parseSmartRows(Array.from({length:100},(_,i)=>({...valid,id:String(i)}))).length,MAX_SMART_ROWS);
});
test('combine unwatched, released within last 30 days, genre/type/rating; hide excluded and deduplicate aliases', () => {
  const r=row({kind:'Movie', watch:'unwatched',filter:'released',window:'last30',genre:'animation',minimumRating:7,sort:'rating'});
  const list=[item('a',{CommunityRating:7,ProviderIds:{Imdb:'tt1'}}),item('b',{CommunityRating:9}),
    item('dup',{ProviderIds:{Imdb:'tt1'}}),item('old',{PremiereDate:when(-35)}),item('future',{PremiereDate:when(1)}),
    item('virtual',{LocationType:'Virtual'}),item('watched',{UserData:{Played:true}}),item('unknown',{UserData:undefined}),
    item('wrong type',{Type:'Series'}),item('other genre',{Genres:['Drama']}),item('low',{CommunityRating:6}),item('hidden')];
  assert.deepEqual(smartRowItems(list,r,[item('hidden')],now).map(x=>x.Id),['b','a']);
});
test('calendar respects local days and distinct episodes in same series, future status', () => {
  const today=smartDateRange('today',now)!;
  assert.equal(new Date(today[0]).getHours(),0);
  const calendar=row({source:'calendar',kind:'Episode',window:'today',sort:'soonest'});
  const episode = (id:string,days:number)=>item(id,{Type:'Episode',SeriesId:'one',PremiereDate:when(days),LocationType:'Virtual'});
  assert.deepEqual(smartRowItems([episode('e1',0),episode('e2',0),episode('tomorrow',1),episode('past',-1)],calendar,[],now).map(x=>x.Id),['e1','e2']);
  const upcoming = row({source:'calendar',kind:'Episode',window:'next7',filter:'upcoming'});
  assert.deepEqual(smartRowItems([episode('today',0),episode('tomorrow',1)],upcoming,[],now).map(x=>x.Id),['tomorrow']);
});
test('ready count cannot be guessed from unwatched counts; hidden, virtual and pending schedules do not qualify', () => {
  const r=row({source:'pinned',kind:'Series',minimumReady:3,sort:'ready'});
  const series=(id:string)=>item(id,{Type:'Series',UserData:{Played:false,UnplayedItemCount:100}});
  const ready = new Map([['a',3],['b',5],['c',2]]);
  assert.deepEqual(smartRowItems(['a','b','c','d'].map(series),r,[],now,ready).map(x=>x.Id),['b','a']);
  assert.deepEqual(smartRowItems(['a','b'].map(series),r,[],now),[]);
});
test('rows retain identity across moves within placement; sync merges different field edits and disjoint additions', () => {
  const a=row({id:'a',placement:'before'}),b=row({id:'b',placement:'after'}),c=row({id:'c',placement:'before'});
  assert.deepEqual(moveSmartRow([a,b,c],'c',-1).map(r=>r.id),['c','b','a']);
  assert.equal(moveSmartRow([a,b,c],'c',1)[2].id,'c');
  const base=JSON.stringify([a]);
  const local=JSON.stringify([{...a,genre:'Anime'},b]);
  const remote=JSON.stringify([{...a,watch:'unwatched'},c]);
  const result=parseSmartRows(JSON.parse(mergeCollection('smartRows',base,local,remote,true)!));
  assert.deepEqual(result.map(r=>r.id),['a','b','c']);
  assert.equal(result[0].genre,'Anime');
  assert.equal(result[0].watch,'unwatched');
  assert.deepEqual(JSON.parse(mergeCollection('smartRows',base,'[]',base,false)!),[]);
});
test('installed builder, Home and App Sync share the same profile scope and no stream resolution', () => {
  const read=(path:string)=>readFileSync(new URL('../src/'+path,import.meta.url),'utf8');
  const sync=read('lib/settings/app-sync.ts');
  const hook=read('lib/performance/use-smart-rows.ts');
  const home=read('app/home/smart-home-rows.tsx');
  assert.match(sync,/extra\('smartRows', smartRowsKey\(client.base,userId\), parseSmartRows\)/);
  assert.match(sync,/smartRows.*personalisation/);
  assert.match(sync,/smartRows.*'profile'/);
  assert.match(hook,/smartRowsKey\(client.base, user.Id!\)/);
  assert.match(hook,/aiostreams-app-sync-profile-dirty/);
  assert.match(home,/shown && !playing/);
  assert.match(home,/active && near/);
  assert.match(home,/cancelQueries/);
  assert.doesNotMatch(home,/PlaybackInfo|\/resolve/);
  assert.match(read('app/home/page.tsx'),/SmartHomeRows placement="before"/);
  assert.match(read('app/home/page.tsx'),/SmartHomeRows placement="after"/);
  assert.match(read('app/settings/browsing.tsx'),/<SmartHomeBuilder/);
});

test('smart row requests have a two-connection budget and queued cancellation', async () => {
  const run = smartRequestGate(2);
  const abort = new AbortController();
  const signal = new AbortController().signal;
  let complete!: (value:number) => void;
  let complete2!: (value:number) => void;
  let started = 0;
  const a = run(signal, () => {started++; return new Promise<number>(r=>{complete=r;});});
  const b = run(signal, () => {started++; return new Promise<number>(r=>{complete2=r;});});
  const c = run(abort.signal, async () => {started++; return 3;});
  const d = run(signal, async () => {started++; return 4;});
  await Promise.resolve();
  assert.equal(started,2);
  abort.abort();
  await assert.rejects(c);
  complete(1);
  assert.equal(await d,4);
  assert.equal(started,3);
  complete2(2);
  assert.deepEqual(await Promise.all([a,b]),[1,2]);
});
