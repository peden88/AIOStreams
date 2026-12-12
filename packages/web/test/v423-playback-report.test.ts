import test from 'node:test';
import assert from 'node:assert/strict';
import { startReport, appendEvent, accountTime, appendSample, appendMetrics, bufferedAhead, safeReportText, errorCategory, reportKey } from '../src/lib/playback/playback-report.ts';

test('last playback is isolated by profile and a confirmed version switch retains its history',()=>{
  assert.notEqual(reportKey('server','a'),reportKey('server','b'));
  const r=startReport('one','movie','Title',[],1000);
  appendEvent(r,'first-frame',2000,0);
  appendEvent(r,'version-failover',4000,2000);
  const next=startReport('two','movie','Title',[],5000,r);
  assert.equal(next.attempts.length,2);
  assert.equal(next.attempts[0].startupMs,1000);
  assert.equal(next.failovers,1);
  assert.equal(startReport('three','another','New',[],6000,next).attempts.length,1);
  assert.equal(startReport('four','movie','Title',[],50000,r).attempts.length,1);
});
test('playback phases account separately and exclude suspended timer gaps',()=>{
  const r=startReport('one','movie','Title',[],0);
  accountTime(r,'playing',1000);accountTime(r,'paused',2000);accountTime(r,'buffering',3000);accountTime(r,'starting',4000);accountTime(r,'playing',60000);
  assert.deepEqual([r.playingMs,r.pausedMs,r.bufferingMs,r.startupMs],[1000,2000,3000,4000]);
  appendEvent(r,'buffering',10,1000);appendEvent(r,'ended',20,2000);appendEvent(r,'stopped',21,2000);
  assert.equal(r.stalls,1);assert.equal(r.outcome,'ended');
});
test('bounded reports preserve total counts, redact URLs and do not persist raw errors',()=>{
  const r=startReport('one','movie','Title',[],0);
  for(let i=0;i<250;i++)appendEvent(r,'retry',i,0);
  assert.equal(r.retries,250);assert.equal(r.events.length,200);assert.equal(r.discardedEvents,50);
  for(let i=0;i<140;i++)appendSample(r,{at:i,positionMs:0,durationMs:1,phase:'playing',bufferMs:i,rate:1,muted:false,volume:1,passthrough:null});
  assert.equal(r.samples.length,120);assert.equal(r.bufferSamples,140);assert.equal(r.bufferMinMs,0);assert.equal(r.bufferMaxMs,139);
  for(let i=0;i<65;i++)appendMetrics(r,i,[{label:'Cache',value:'https://example.com/token=abc'}]);
  assert.equal(r.metrics.length,60);assert.equal(r.metrics[0].rows[0].value,'[redacted]');
  assert.equal(safeReportText('Authorization: Bearer xyz'),'[redacted]');
  assert.equal(errorCategory('HTTP https://example.com/private'),'network');
});
test('buffer ahead uses only the range containing the current playhead',()=>{
  assert.equal(bufferedAhead(200,[{startMs:0,endMs:500},{startMs:700,endMs:900}]),300);
  assert.equal(bufferedAhead(600,[{startMs:0,endMs:500}]),0);
  assert.equal(bufferedAhead(600,[]),null);
});
