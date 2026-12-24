import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compactColumns, createArtworkGate, timelineFill, visibleFilters } from '../src/lib/performance/tv-policy.ts';

test('compact layout leaves special shapes at their own width', () => {
  assert.deepEqual(['poster', 'wide', 'square'].map(compactColumns), [8, 3, undefined]);
});

test('only matching quick filters retain their order and identity', () => {
  const all = [{ count: 0 }, { count: 1 }, { count: 0 }, { count: 3 }];
  assert.equal(visibleFilters(all, false), all);
  const visible = visibleFilters(all, true);
  assert.deepEqual(visible, [all[1], all[3]]);
  assert.equal(visible[0], all[1]);
  assert.deepEqual(visibleFilters([{ count: 0 }], true), []);
});

test('timeline transforms bound played and disjoint buffered ranges', () => {
  assert.equal(timelineFill(0, 0, 0).transform, 'translateX(0%) scaleX(0)');
  assert.equal(timelineFill(-1, 200, 100).transform, 'translateX(0%) scaleX(1)');
  assert.equal(timelineFill(25, 50, 100).transform, 'translateX(25%) scaleX(0.25)');
  assert.equal(timelineFill(75, 50, 100).transform, 'translateX(75%) scaleX(0)');
  assert.equal(timelineFill(75, 500, 100).transform, 'translateX(75%) scaleX(0.25)');
});

test('artwork defers speculative work, rechecks once at rest and forgets detached cards', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const gate = createArtworkGate();
  let resumed = 0;
  const check = () => { resumed++; };
  const detached = () => assert.fail('detached');
  const row = {} as Element;
  gate.moved(0, row);
  assert.equal(gate.defer(false, false, check), false);
  gate.moved(90, row);
  assert.equal(gate.defer(false, true, check), false);
  assert.equal(gate.defer(false, false, check), true);
  t.mock.timers.tick(100);
  const owner = {} as Element;
  let promoted = false;
  gate.defer(false, false, () => { promoted = true; }, owner);
  gate.moved(190, {} as Element, owner);
  assert.equal(promoted, true);
  assert.equal(gate.defer(false, true, check), true);
  assert.equal(gate.defer(true, true, check), false);
  assert.equal(gate.defer(false, false, detached), true);
  gate.forget(detached);
  t.mock.timers.tick(179);
  assert.equal(resumed, 0);
  t.mock.timers.tick(1);
  assert.equal(resumed, 1);
  gate.moved(400, row);
  gate.defer(false, false, detached);
  gate.reset();
  t.mock.timers.tick(300);
});

test('new switches use the local settings store and have separate handlers', () => {
  const read = (file: string) => readFileSync(new URL('../src/' + file, import.meta.url), 'utf8');
  const settings = read('lib/settings/index.ts');
  const panel = read('app/settings/interface.tsx');
  for (const key of ['compactHome', 'wideOverlay', 'paceArtwork', 'hideEmptyFilters',
    'lazyVersionBadges', 'transformTimeline', 'quietClock']) {
    assert.ok(settings.includes(key + ': local(device<boolean>('));
    assert.ok(panel.includes('useSetting(settings.performance.' + key + ')'));
    assert.ok(panel.includes('onValueChange={set' + key[0].toUpperCase() + key.slice(1) + '}'));
  }
});
