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

import { menuBackdrop } from '../src/app/home/menu-backdrop.ts';

test('a missing snapshot immediately yields focus and closing resets the next hold', () => {
  const events: boolean[] = [];
  const backdrop = menuBackdrop(open => events.push(open));
  backdrop.prepare();
  backdrop.open(() => backdrop.overlay(true));
  assert.deepEqual(events, []);
  backdrop.frame('');
  backdrop.overlay(false);
  backdrop.prepare();
  backdrop.frame('X'.repeat(524289));
  backdrop.open(() => backdrop.overlay(true));
  backdrop.overlay(false);
  assert.deepEqual(events, [true,false,true,false]);
});

test('a slow frame never traps input or revives a dismissed menu', async () => {
  const events: boolean[] = [];
  const backdrop = menuBackdrop(open => events.push(open));
  backdrop.prepare();
  backdrop.open(() => backdrop.overlay(true));
  await new Promise(resolve => setTimeout(resolve, 330));
  // A frame arriving while the fallback menu is still open must be ignored.
  backdrop.frame('late');
  backdrop.overlay(false);
  backdrop.frame('late');
  assert.deepEqual(events, [true,false]);
});

test('decoded rows paint below the menu before native input transfers, then clear on Back', async t => {
  const events: string[] = [];
  const frames: Array<() => void> = [];
  const globals = globalThis as Record<string, unknown>;
  for (const [name, value] of Object.entries({
    Image: class {
      style = {};
      setAttribute() {}
      removeAttribute() {}
      decode() { return Promise.resolve(); }
      remove() { events.push('removed'); }
    },
    document: { hidden:false, getElementById: () => ({append() { events.push('mounted'); }}) },
    requestAnimationFrame: (fn: () => void) => frames.push(fn),
  })) {
    const old = Object.getOwnPropertyDescriptor(globals, name);
    Object.defineProperty(globals, name, {value, configurable:true});
    t.after(() => { if (old) Object.defineProperty(globals,name,old); else delete globals[name]; });
  }
  const backdrop = menuBackdrop(open => events.push(open ? 'menu' : 'home'));
  backdrop.prepare();
  backdrop.frame('sample');
  await Promise.resolve();
  assert.deepEqual(events, []);
  backdrop.open(() => { events.push('open'); backdrop.overlay(true); });
  assert.deepEqual(events, ['mounted']);
  frames.shift()!();
  assert.deepEqual(events, ['mounted']);
  frames.shift()!();
  assert.deepEqual(events, ['mounted','open','menu']);
  backdrop.overlay(false);
  assert.deepEqual(events, ['mounted','open','menu','home']);
  backdrop.restored();
  assert.deepEqual(events, ['mounted','open','menu','home','removed']);
});

test('releasing before a long press discards the frame without transferring focus', () => {
  const events: boolean[] = [];
  const backdrop = menuBackdrop(open => events.push(open));
  backdrop.prepare();
  backdrop.dispose();
  backdrop.frame('late');
  assert.deepEqual(events, []);
});

test('Back while waiting for the still cancels the queued menu', () => {
  const events: string[] = [];
  const backdrop = menuBackdrop(() => events.push('transfer'));
  backdrop.prepare();
  backdrop.open(() => events.push('opened'));
  backdrop.dispose();
  backdrop.frame('late');
  assert.deepEqual(events, []);
});

test('native restore acknowledgement is wired across the bridge', () => {
  const read = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8');
  const native = read('../src/app/home/native-home.tsx');
  const android = read('../../android/app/src/main/kotlin/io/github/viren070/aiostreams/HybridHome.kt');
  assert.match(native, /m.action === 'menu-restored'/);
  assert.match(android, /event\(request, "menu-restored", row, ""\)/);
});
