import assert from 'node:assert/strict';
import test from 'node:test';
import { glidePlan, artworkFrameBudget, trailerAfterMove } from '../src/lib/performance/render-pass.ts';
import { noteHomeFrame, startupStats } from '../src/lib/performance/startup-metrics.ts';

test('rapid glide retains bounded displacement rather than accumulating layers', () => {
  assert.deepEqual(glidePlan(100, 0, false), {offset:100,duration:180});
  assert.deepEqual(glidePlan(100, 400, true), {offset:125,duration:110});
  assert.deepEqual(glidePlan(-100, -400, true), {offset:-125,duration:110});
  assert.equal(glidePlan(-100, 100, true).offset, 0);
});
test('motion reduces ordinary artwork publication without changing idle budget', () => {
  assert.equal(artworkFrameBudget(4, true), 1);
  assert.equal(artworkFrameBudget(4, false), 4);
  assert.equal(artworkFrameBudget(0, false), 1);
});
test('navigation interrupts active trailers but does not replay completed trailers', () => {
  assert.equal(trailerAfterMove('playing'), 'waiting');
  assert.equal(trailerAfterMove('waiting'), 'waiting');
  assert.equal(trailerAfterMove('ended'), 'ended');
});
test('startup metrics keep the first frame and first data frame separately', () => {
  noteHomeFrame(false, 123.4);
  noteHomeFrame(true, 500.8);
  noteHomeFrame(true, 900);
  assert.deepEqual(startupStats(), {webviewHomeFirstFrameMs:123,webviewHomeDataFrameMs:501});
});
