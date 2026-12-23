import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { menuPressGuard, nextPlayerButton, playerMenus, selectOnPress } from '../src/lib/input/player-buttons.ts';
import { startPlayerTimings, beginPlayerInput, commitPlayerInput, playerTimings } from '../src/lib/performance/player-input.ts';

const box = (left: number, top: number, size = 30) =>
  ({ left, top, right: left + size, bottom: top + size });
const next = (buttons: ReturnType<typeof box>[], from: ReturnType<typeof box>,
  direction: 'up' | 'down' | 'left' | 'right', disabled?: ReturnType<typeof box>) =>
  nextPlayerButton(buttons, from, direction, b => b, b => b !== disabled);

test('vertical CSS follows screen order and skips zero area, disabled and adjacent columns', () => {
  const start = box(20, 10), disabled = box(20, 50), last = box(19, 95);
  const buttons = [last, box(80, 50), disabled, box(20, 80, 0), start];
  assert.equal(next(buttons, start, 'down', disabled), last);
  assert.equal(next(buttons, last, 'up'), disabled);
  assert.equal(next(buttons, last, 'down'), null);
  assert.equal(next(buttons, start, 'right'), null);
});

test('horizontal and wrapped controls use visual positions, edges return to normal navigation', () => {
  const a = box(20, 10), b = box(60, 10), c = box(100, 10), d = box(60, 50);
  const buttons = [c, a, d, b];
  assert.equal(next(buttons, c, 'left'), b);
  assert.equal(next(buttons, a, 'right'), b);
  assert.equal(next(buttons, b, 'down'), d);
  assert.equal(next(buttons, b, 'up'), null);
  assert.equal(next(buttons, d, 'right'), null);
});

test('only four menu openers with normal remote mappings use immediate OK', () => {
  const standard = ['player.controls'], holds = ['player.speedUp', 'nav.menu'];
  for (const name of playerMenus) {
    assert.equal(selectOnPress(name, standard, holds), true);
    assert.equal(selectOnPress(name, standard, [...holds, 'player.stop']), false);
    assert.equal(selectOnPress(name, ['player.playPause'], holds), false);
  }
  for (const name of ['play', 'channels', 'next', 'exit', undefined])
    assert.equal(selectOnPress(name, standard, holds), false);
});

test('holding OK cannot select a menu row on repeat or release and blur clears the guard', () => {
  const guard = menuPressGuard();
  guard.begin('Enter');
  assert.equal(guard.repeat('Enter', true), true);
  assert.equal(guard.repeat('ArrowDown', true), false);
  assert.equal(guard.release('ArrowDown'), false);
  assert.equal(guard.release('Enter'), true);
  assert.equal(guard.release('Enter'), false);
  guard.begin('Enter');
  guard.reset();
  assert.equal(guard.repeat('Enter', true), false);
  guard.begin('Enter');
  assert.equal(guard.repeat('Enter', false), false);
  assert.equal(guard.release('Enter'), false);
});

test('timings are bounded, separated by CSS mode and drop stale frame callbacks', () => {
  const callbacks: FrameRequestCallback[] = [];
  const previous = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = fn => callbacks.push(fn);
  try {
    const stop = startPlayerTimings(false);
    for (let i = 0; i < 65; i++) {
      beginPlayerInput('focus');
      commitPlayerInput('focus');
      callbacks.shift()!(0);
    }
    beginPlayerInput('close');
    commitPlayerInput('close');
    stop();
    callbacks.shift()!(0);
    assert.equal(playerTimings(false, 'close'), undefined);
    assert.equal(playerTimings(false, 'focus')?.count, 60);
    const end = startPlayerTimings(true);
    beginPlayerInput('open');
    commitPlayerInput('open');
    callbacks.shift()!(0);
    assert.equal(playerTimings(true, 'open')?.count, 1);
    assert.equal(playerTimings(false, 'open'), undefined);
    end();
  } finally {
    globalThis.requestAnimationFrame = previous;
  }
});

test('remote Back is scoped to the top sheet and deferred lists cancel both stages on close', async () => {
  const read = (path: string) => readFile(new URL('../src/' + path, import.meta.url), 'utf8');
  const drawer = await read('features/player/tv-drawer.ts');
  assert.match(drawer, /overlay: '.UI-Drawer__content\[data-name=/);
  assert.match(drawer, /flushSync\(\(\) => latest.current\(\)\)/);
  assert.match(drawer, /cancelAnimationFrame\(frame\);\s*clearTimeout\(timer\)/);
  const dispatch = await read('lib/input/dispatch.ts');
  assert.ok(dispatch.indexOf('if (playerButtonKey(') < dispatch.indexOf('if (early && takesHold('));
  assert.match(dispatch, /overlay.matches\(e.overlay\)/);
  assert.match(dispatch, /menuPress.release\(e.key\)/);
  for (const [path, name] of [['player/chapters', 'chapters'], ['player/chapter-carousel', 'chapters'],
    ['player/episodes', 'episodes'], ['player/episode-carousel', 'episodes'],
    ['player/options', 'audio-subtitles'], ['versions/version-picker', 'versions']]) {
    assert.ok((await read('features/' + path + '.tsx')).includes("useTvDrawer('" + name + "'"));
  }
});

test('shared track controls cannot mount a dropdown item outside the standalone menu', async () => {
  const source = await readFile(new URL('../src/features/player/options.tsx', import.meta.url), 'utf8');
  const shared = source.match(/function Stepper\([\s\S]*?<\/TrackPanelContext\.Provider>/);
  assert.ok(shared, 'expected the shared track controls and drawer');
  assert.match(shared[0], /<SoundControls\b/);
  assert.doesNotMatch(shared[0], /<DropdownMenuItem\b/);
});

test('vertical TV layout keeps one set of player actions outside the subtitle lift measurement', async () => {
  const read = (file: string) => readFile(new URL('../src/' + file, import.meta.url), 'utf8');
  const controls = await read('features/player/controls.tsx');
  const page = await read('app/player/page.tsx');
  assert.match(page, /host.name === 'android-app' && !!host.tv && tvLayout\(\) && !mini/);
  assert.equal(controls.match(/<OptionButtons\b/g)?.length, 1);
  assert.match(controls, /\{!vertical && actions\}\s*<\/div>\s*\{vertical && actions\}/);
  assert.match(controls, /ready && !vertical && !defaultBarOrder/);
  assert.doesNotMatch(await read('features/player/vertical-player.css'), /:has\(/);
});
