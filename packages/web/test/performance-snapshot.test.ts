import test from 'node:test';
import assert from 'node:assert/strict';
import { nearSnapshotEdge, validRow, snapshotFresh, renderDistance, snapshotSizes } from '../src/lib/performance/snapshot-policy.ts';
import { whenHomeIdle, homeQueueStats } from '../src/lib/performance/home-idle.ts';

test('snapshot is a bounded catalogue page and rejects invalid entries',()=>{
  const page = {Items:Array.from({length:8},(_,i)=>({Id:String(i), Type:'Movie'})),TotalRecordCount:100};
  assert.ok(validRow(page,8));
  assert.ok(validRow({Items:[],TotalRecordCount:0},8));
  for(const value of [null,{Items:[null]},{Items:[{Id:'x'}]}, {...page,TotalRecordCount:-1}])
    assert.equal(validRow(value,8),false);
  assert.equal(validRow(page,6),false);
});
test('snapshot expiry obeys offline cache age and rejects future stamps',()=>{
  assert.ok(snapshotFresh(1,86400001,1));
  assert.ok(!snapshotFresh(1,86400002,1));
  assert.ok(snapshotFresh(1,86400002,0));
  assert.ok(!snapshotFresh(101,100,0));
});
test('horizontal demand is earlier than the end of every snapshot',()=>{
  for(const n of snapshotSizes) {
    assert.ok(!nearSnapshotEdge(0,n));
    assert.ok(nearSnapshotEdge(n-3,n));
  }
});
test('row retention respects adaptive caps',()=>{
  assert.equal(renderDistance(3,260,1080,100,false),'780px');
  assert.equal(renderDistance(5,260,720,100,false),'720px');
  assert.equal(renderDistance(5,260,720,50,true),'50%');
});
test('removing an idle shelf removes its queued work',()=>{
  const cancel=whenHomeIdle(async()=>assert.fail());
  assert.equal(homeQueueStats().pending,1);
  cancel();
  assert.equal(homeQueueStats().pending,0);
});
