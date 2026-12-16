import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { watchNativeOverlays } from '../src/app/home/native-overlays.ts';

test('native cards delegate to the standard menu with the original episode and pin context', () => {
  const read = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8');
  const native = read('../src/app/home/native-home.tsx');
  const page = read('../src/app/home/page.tsx');
  const pins = read('../src/app/home/pinned-shows-row.tsx');
  const android = read('../../android/app/src/main/kotlin/io/github/viren070/aiostreams/HybridHome.kt');
  assert.match(android, /event\(request, "context", row, card.id\)/);
  assert.doesNotMatch(android, /actionsDialog/);
  assert.match(android, /key.isLongPress && pressing != null/);
  assert.match(page, /liveEnabled && liveRow.channels.length/);
  assert.match(page, /upcomingItems.some\(item => item.Id\)/);
  assert.match(native, /const openMenu = useOpenItemMenu\(\)/);
  assert.match(native, /dropSeriesId: dropSeriesIds\?\.get\(m.item\)/);
  assert.match(native, /pinnedActions: pinnedActions\?\.\(item\)/);
  for (const action of ['selectResume','selectNext','selectPremiere'])
    assert.ok(page.includes('select: ' + action + ', dropSeriesIds'));
  assert.match(pins, /current\.pins\.some/);
  assert.match(pins, /pinnedStatus\(schedule, current.offsets, Date.now\(\)\)/);
});

test('menu to picker transfer, visibility and disposal retain a single native surface', async t => {
  let open = false;
  let changed = () => {};
  const doc = Object.assign(new EventTarget(), {
    hidden: false, body: {}, querySelector: () => open ? {} : null,
  });
  const globals = globalThis as Record<string, unknown>;
  for (const [name, value] of Object.entries({
    document: doc,
    MutationObserver: class {
      constructor(callback: (records: unknown[]) => void) {
        changed = () => callback([{target:doc.body}]);
      }
      observe() {}
      disconnect() { changed = () => {}; }
    },
  })) {
    const old = Object.getOwnPropertyDescriptor(globals, name);
    Object.defineProperty(globals, name, {value, configurable:true});
    t.after(() => { if (old) Object.defineProperty(globals,name,old); else delete globals[name]; });
  }
  const events: boolean[] = [];
  const settle = () => new Promise(resolve => setTimeout(resolve, 10));
  const stop = watchNativeOverlays(false, value => events.push(value), 1);
  open = true; changed(); changed();
  open = false; changed();
  open = true; changed();
  await settle();
  assert.deepEqual(events, [true]);
  open = false; changed();
  doc.hidden = true;
  await settle();
  assert.deepEqual(events, [true]);
  doc.hidden = false;
  doc.dispatchEvent(new Event('visibilitychange'));
  await settle();
  assert.deepEqual(events, [true, false]);
  open = true; changed();
  open = false; changed(); stop();
  await settle();
  assert.deepEqual(events, [true, false, true]);
});
