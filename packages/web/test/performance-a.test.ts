import test from 'node:test';
import assert from 'node:assert/strict';
import { matchIndex, memoByIdentity } from '../src/lib/performance/filter-index.ts';
import { createArtworkGate } from '../src/lib/performance/tv-policy.ts';
import { summary, slowFrameShare } from '../src/lib/performance/capture.ts';

test('500 results retain order, identity and duplicate positions without testing on selection', () => {
  const sources = Array.from({ length: 500 }, (_, id) => ({ id }));
  let calls = 0, reads = 0;
  const describe = memoByIdentity((s: {id:number}) => { reads++; return s.id; });
  const texts = new Map(sources.map(s => [s, describe(s)]));
  const indices = Array.from({ length: 10 }, (_, i) =>
    matchIndex(sources, value => { calls++; return value % 10 === i; }, texts, true));
  for (let i = 0; i < 10; i++) {
    assert.equal(indices[i].count, 50);
    assert.deepEqual(indices[i].matches, sources.filter(s => s.id % 10 === i));
  }
  assert.equal(calls, 5000);
  sources.forEach(describe);
  describe({id: 500});
  assert.equal(reads, 501);
  assert.deepEqual(matchIndex(sources, null, texts, true).matches, []);
  assert.equal(matchIndex(sources, () => true, texts, false).matches, undefined);
});

test('visible artwork and the next two neighbours precede distant work, four checks per batch', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const gate = createArtworkGate(true);
  const owners = Array.from({ length: 10 }, () => ({isConnected:true})) as unknown as Element[];
  owners.forEach((card, i) => Object.assign(card, {nextElementSibling: owners[i+1]}));
  const row = {contains: (node: Element) => owners.indexOf(node) < 6} as Element;
  gate.moved(0, row, owners[0]);
  gate.moved(70, row, owners[1]);
  const seen: number[] = [];
  for (const i of [9,8,7,6,5,4,3,2]) gate.defer(false, false, () => seen.push(i), owners[i], i===4);
  t.mock.timers.tick(180);
  assert.deepEqual(seen, [4,3,2,5]);
  gate.reset();
  t.mock.timers.tick(500);
  assert.equal(seen.length,4);
});

test('capture summaries distinguish no samples from fast frames', () => {
  assert.equal(slowFrameShare([]), null);
  assert.equal(slowFrameShare([16,17,34,40]), 50);
  assert.deepEqual(summary([33,10,20]), { count:3, p50Ms:20, p95Ms:33 });
});
