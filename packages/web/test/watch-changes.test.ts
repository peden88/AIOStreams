import test from 'node:test';
import assert from 'node:assert/strict';
import { watchPlan, addChanges } from '../src/lib/jellyfin/watch-changes.ts';

const cached = (kind: string, id?: string, data?: unknown, filter?: string) =>
  ({ queryKey: ['jf','base','user',kind,id,filter], state:{data} });
test('changes coalesce by ID, ignore other profiles and fall back on missing IDs', () => {
  const batch = new Map();
  for (const Played of [false, true]) addChanges(batch,{UserId:'user',UserDataList:[{ItemId:'e', Played}]},'user');
  assert.equal(batch.size,1);
  assert.equal(batch.get('e').Played,true);
  assert.equal(addChanges(batch, {UserId:'other'}, 'user'), batch);
  assert.equal(addChanges(batch, {}),null);
  assert.equal(watchPlan([], batch),undefined);
});
test('refresh the episode, parent, filtered lists and shelves without refreshing unrelated rows', () => {
  const list = cached('episodes','s',{Items:[{Id:'e',SeriesId:'s'}]});
  const plan = watchPlan([list], new Map([['e',{ItemId:'e'}]]))!;
  for (const kind of ['resume','upcoming','next-up','pinned-schedules']) assert.ok(plan(cached(kind)));
  assert.ok(plan(list));
  assert.ok(plan(cached('release-schedule','s')));
  assert.ok(!plan(cached('release-schedule','other')));
  assert.ok(plan(cached('items','a',{pages:[{Items:[{Id:'s'}]}]})));
  assert.ok(plan(cached('items','a',{pages:[]},'played')));
  assert.ok(!plan(cached('items','a',{pages:[{Items:[{Id:'other'}]}]})));
  assert.ok(!plan(cached('search','term',{Items:[{Id:'other'}]})));
});
