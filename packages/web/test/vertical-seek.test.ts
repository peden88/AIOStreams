import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

// Install the real player shortcuts without a renderer or a playing stream.
const source = readFileSync(new URL('../src/features/player/keys.ts', import.meta.url), 'utf8');
const js = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText;

function player() {
  const handlers = new Map<string, (input: string, repeat: boolean) => unknown>();
  const seeks: [number, boolean][] = [];
  const commits: boolean[] = [];
  const rail = { menuOpen: false, scrubbing: false };
  const button = {
    matches: (selector: string) => selector === '[data-vertical-row] [data-ui=player-button]',
    closest: () => null,
  };
  const state = { focus: button as typeof button | null, visible: true, overlay: false };
  const keys = {
    player: { state: { loaded: true } }, ready: true,
    root: { current: { contains: (el: unknown) => el === button } },
    verticalSeek: rail as typeof rail | undefined,
    visible: () => state.visible, glancing: () => false, wake() {},
    seekBy: (ms: number, repeat: boolean) => { seeks.push([ms, repeat]); return rail.scrubbing; },
    endScrub: (commit: boolean) => {
      if (!rail.scrubbing) return false;
      commits.push(commit);
      rail.scrubbing = false;
      return true;
    },
  };
  const imports: Record<string, unknown> = {
    react: { useRef: (current: unknown) => ({ current }), useEffect: (fn: () => void) => fn() },
    '@/hooks/use-latest': { useLatest: (current: unknown) => ({ current }) },
    '@/lib/input': {
      keyboardFocus: () => state.focus,
      movesFocus: (input: string) => input.startsWith('Arrow'),
      onAction: handlers.set.bind(handlers),
    },
    '@/lib/input/focus': { overlayOpen: () => state.overlay },
    '@/lib/settings': { settings: { controls: { seekStep: { read: () => 15 } } } },
  };
  const exports: Record<string, Function> = {};
  runInNewContext(js, {
    exports, require: (id: string) => imports[id] ?? {}, document: { addEventListener() {} },
  });
  exports.usePlayerKeys(keys);
  const press = (id: string, input: string, repeat = false) => handlers.get(id)!(input, repeat);
  return { press, keys, rail, button, state, seeks, commits };
}

test('vertical buttons take horizontal skips at the configured interval and leave Up/Down alone', () => {
  const { press, seeks, keys } = player();
  press('player.skipBack', 'ArrowLeft');
  press('player.skipForward', 'ArrowRight', true);
  assert.equal(press('player.volumeUp', 'ArrowUp'), false);
  assert.equal(press('player.volumeDown', 'ArrowDown'), false);
  keys.verticalSeek = undefined;
  assert.equal(press('player.skipForward', 'ArrowRight'), false);
  assert.deepEqual(seeks, [[-15000, false], [15000, true]]);
});

test('open panels block skips even before focus moves, and only the current rail can resume', () => {
  const { press, rail, state, button, seeks } = player();
  const right = () => press('player.skipForward', 'ArrowRight');
  rail.menuOpen = true;
  assert.equal(right(), false);
  rail.menuOpen = false;
  state.overlay = true;
  assert.equal(right(), false);
  state.focus = null;
  assert.equal(right(), false);
  state.overlay = false;
  assert.equal(right(), false);
  state.focus = { ...button }; // A matching button in a different player.
  assert.equal(right(), false);
  state.focus = button;
  right();
  assert.deepEqual(seeks, [[15000, false]]);
});

test('a remote scrub keeps its repeats, OK and Back, including a hold begun with controls hidden', () => {
  const { press, rail, state, button, seeks, commits } = player();
  state.focus = null;
  state.visible = false;
  press('player.skipForward', 'ArrowRight');
  state.visible = rail.scrubbing = true;
  press('player.skipForward', 'ArrowRight', true);
  state.focus = button;
  press('player.skipBack', 'ArrowLeft', true);
  press('player.controls', 'Enter');
  assert.equal(press('player.controls', 'Enter'), false);
  rail.scrubbing = true;
  press('back', 'Escape');
  assert.deepEqual(commits, [true, false]);
  assert.deepEqual(seeks, [[15000, false], [15000, true], [-15000, true]]);
});
