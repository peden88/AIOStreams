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

import { anchorItems } from '../src/lib/performance/snapshot-policy.ts';
import { monitorHome, homeMoving, homePaused } from '../src/lib/performance/home-idle.ts';

test('new order keeps the selected ID anchored and never resurrects a hidden item',()=>{
  const items = [{Id:'b',played:true},{Id:'a',played:false},{Id:'c',played:false}];
  const pinned = anchorItems(items,'b',1);
  assert.deepEqual(pinned.map(i=>i.Id),['a','b','c']);
  assert.equal(pinned[1].played,true);
  assert.equal(anchorItems(items,'hidden',0),items);
  assert.equal(items[0].Id,'b');
});

test('D-pad bursts defer the queue, resume once and prioritise row data ahead of posters',async t=>{
  const events = new EventTarget();
  const prior = Object.getOwnPropertyDescriptor(globalThis,'window');
  Object.defineProperty(globalThis,'window',{value:events,configurable:true});
  t.after(()=>prior ? Object.defineProperty(globalThis,'window',prior) : Reflect.deleteProperty(globalThis,'window'));
  let now=0;
  t.mock.method(performance,'now',()=>now);
  t.mock.timers.enable({apis:['setTimeout']});
  const advance=async (ms:number)=>{
    now+=ms;
    t.mock.timers.tick(ms);
    await Promise.resolve();
  };
  const seen:string[]=[];
  let resumes=0;
  const stop=monitorHome(400,()=>true,()=>{resumes++;});
  const move=()=>events.dispatchEvent(Object.assign(new Event('keydown'),{key:'ArrowDown'}));
  whenHomeIdle(async()=>{seen.push('art');}, true);
  whenHomeIdle(async()=>{seen.push('row');});
  await advance(1500);
  move();
  await advance(300);
  move();
  assert.ok(homeMoving() && homePaused());
  await advance(399);
  assert.deepEqual(seen,[]);
  assert.equal(resumes,0);
  await advance(1);
  assert.equal(resumes,1);
  assert.ok(!homeMoving());
  await advance(900);
  assert.deepEqual(seen,['row']);
  await advance(100);
  assert.deepEqual(seen,['row','art']);
  stop();
});
