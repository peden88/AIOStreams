import test from 'node:test';
import assert from 'node:assert/strict';
import { completionSummary, followedCalendar, releaseLabelKind } from '../src/lib/performance/release-centre.ts';
import { addViewingTime, readViewingDays, statsKey, viewingTotals } from '../src/lib/playback/viewing-stats.ts';
import type { BaseItemDto } from '../src/lib/jellyfin/types';
const now=Date.parse('2026-12-10T12:00:00Z');
const e=(n:number,played=false,date='2026-12-09',extra:Partial<BaseItemDto>={}):BaseItemDto=>({Id:String(n),Type:'Episode',SeriesId:'s',ParentIndexNumber:1,IndexNumber:n,PremiereDate:date,UserData:{Played:played},...extra});
test('ended completion is distinct from ongoing catch-up and unwatched gaps',()=>{
  assert.equal(completionSummary({Status:'Ended'},[e(1,true),e(2,true)],0,now).kind,'completed');
  assert.equal(completionSummary({Status:'Continuing'},[e(1,true),e(2,false,'2026-12-12')],0,now).kind,'caught-up');
  assert.equal(completionSummary({Status:'Ended'},[e(1,false),e(2,true)],0,now).remaining,1);
  assert.equal(completionSummary({Status:'Ended'},[],0,now).kind,'unknown');
});
test('completion deduplicates aliases and excludes specials; offset changes released counts',()=>{
  const rows=[e(1,true),e(1,false),e(2,false,'2026-12-12'),e(3,false,'2026-12-01',{ParentIndexNumber:0})];
  assert.equal(completionSummary({},rows,0,now).known,2);
  assert.equal(completionSummary({},rows,-3,now).remaining,1);
});
test('calendar metadata never claims verified sources and pinned filter is by series identity',()=>{
  assert.equal(releaseLabelKind(e(1),now),'released');
  assert.equal(releaseLabelKind(e(1,false,'2026-12-09',{LocationType:'Virtual'}),now),'awaiting');
  assert.equal(releaseLabelKind(e(1,false,'2026-12-12'),now),'upcoming');
  assert.deepEqual(followedCalendar([e(1),e(2,false,'2026-12-09',{SeriesId:'other'})],['s']).map(x=>x.Id),['1']);
});
test('viewing statistics count independent categories and discard suspended gaps',()=>{
  let days=addViewingTime([], '2026-12-10','movie',5000);
  days=addViewingTime(days,'2026-12-10','episode',3000);
  days=addViewingTime(days,'2026-12-10','live',60000);
  assert.deepEqual(viewingTotals(days),{movie:5000,episode:3000,live:0});
  assert.notEqual(statsKey('s','a'),statsKey('s','b'));
  assert.equal(readViewingDays([{day:'invalid',movie:10}]).length,0);
});
