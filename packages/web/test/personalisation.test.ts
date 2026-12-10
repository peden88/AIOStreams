import assert from 'node:assert/strict';
import test from 'node:test';
import type { BaseItemDto } from '../src/lib/jellyfin/types';
import { parseSmartRows, smartRowItems, recommendationSeeds, recommendationItems, MAX_SMART_ROWS } from '../src/lib/performance/personalisation.ts';

const row = parseSmartRows([{ id:'a', name:'Anime', source:'favourites', filter:'all', sort:'source', limit:10 }])[0];
const now = Date.parse('2026-12-10T00:00:00Z');
const title = (id: string, patch: Partial<BaseItemDto> = {}): BaseItemDto => ({ Id:id, Type:'Series', Name:id, ...patch });

test('smart rows sanitise settings and cap stored rows without mutating source', () => {
  assert.deepEqual(parseSmartRows(null), []);
  const parsed = parseSmartRows([{...row, limit:1000, filter:'wrong', name:'  Anime  '}, row, ...Array.from({length:10},(_,i)=>({...row,id:'row-'+i}))]);
  assert.equal(parsed.length, MAX_SMART_ROWS);
  assert.equal(parsed[0].limit,20);
  assert.equal(parsed[0].filter,'all');
  assert.equal(parsed[0].name,'Anime');
});
test('smart rows remove hidden and duplicate titles, preserve source order, and do not infer release dates', () => {
  const items = [title('a',{PremiereDate:'2026-12-01', UserData:{Played:false}}), title('b',{PremiereDate:'2026-12-20'}), title('c'), title('a'), title('d',{UserData:{Played:true}})];
  assert.deepEqual(smartRowItems(items,row,[title('d')],now).map(i=>i.Id), ['a','b','c']);
  assert.deepEqual(smartRowItems(items,{...row,filter:'released'},[],now).map(i=>i.Id), ['a']);
  assert.deepEqual(smartRowItems(items,{...row,filter:'upcoming'},[],now).map(i=>i.Id), ['b']);
  assert.deepEqual(smartRowItems(items,{...row,filter:'unwatched'},[],now).map(i=>i.Id), ['a']);
  assert.equal(items.length,5);
});
test('recommendations use at most two distinct titles and exclude known, hidden, watched and future items', () => {
  const history = [title('episode',{Type:'Episode',SeriesId:'a'}),title('a'),title('b'),title('c')];
  assert.deepEqual(recommendationSeeds(history,[]).map(i=>i.Id),['a','b']);
  const result = recommendationItems([[title('a'),title('x'),title('z',{UserData:{Played:true}})],[title('y'),title('x'),title('future',{PremiereDate:'2026-12-20'}),title('hidden')]],history,[title('hidden')],now);
  assert.deepEqual(result.map(i=>i.Id),['y','x']);
});
