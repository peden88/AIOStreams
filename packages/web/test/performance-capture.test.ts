import assert from 'node:assert/strict';
import test from 'node:test';
import { summary, measureRequest } from '../src/lib/performance/capture.ts';

test('capture percentiles handle empty and unsorted samples', () => {
  assert.deepEqual(summary([]), { count: 0, p50Ms: null, p95Ms: null });
  assert.deepEqual(summary([50, 10, 20, 30, 40]), { count: 5, p50Ms: 30, p95Ms: 50 });
});
test('inactive capture preserves result and rejection of request', async () => {
  assert.equal(await measureRequest('title', async () => 42), 42);
  await assert.rejects(measureRequest('episodes', async () => { throw Error('offline'); }), /offline/);
});

import { startCapture, recordGlide, captureStats } from '../src/lib/performance/capture.ts';

test('scroll capture separates directions and skips time in the background', t => {
  let tick: FrameRequestCallback;
  const events = new EventTarget();
  const fake = {
    requestAnimationFrame: (callback: FrameRequestCallback) => { tick=callback; return 1; },
    cancelAnimationFrame: () => {},
    PerformanceObserver: undefined,
    document: Object.assign(events, {
      hidden: false,
      documentElement: {classList:{contains:()=>false}},
      querySelector:()=>({getAttribute:()=>'home',querySelectorAll:()=>[],getElementsByTagName:()=>[]}),
    }),
  };
  for (const [key,value] of Object.entries(fake)) {
    const old = Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{configurable:true,value});
    t.after(()=>old ? Object.defineProperty(globalThis,key,old) : Reflect.deleteProperty(globalThis,key));
  }
  t.mock.method(globalThis,'setTimeout',()=>0);
  startCapture();
  const at = performance.now();
  tick!(at);
  recordGlide('X', 180);
  tick!(at+16);
  recordGlide('Y', 180);
  tick!(at+56);
  events.dispatchEvent(new Event('visibilitychange'));
  tick!(at+2000);
  const result = captureStats()!;
  assert.equal(result.horizontalGlides.p95Ms,16);
  assert.equal(result.verticalGlides.p95Ms,40);
  assert.equal(result.frameIntervals.count,2);
});
