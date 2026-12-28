import React from 'react';
import { flushSync } from 'react-dom';
import { beginPlayerInput, commitPlayerInput } from '@/lib/performance/player-input';
import { menuPressGuard, selectOnPress } from './player-buttons';
import { useLatest } from '@/hooks/use-latest';
import { currentHost } from '@/lib/hosts';
import { createHomeRepeat } from './home-repeat';
import { tvLayout } from '@/lib/device';
import { usePageShown } from '@/lib/page-shown';
import { action, actionsFor, type ActionId } from './actions';
import {
  activate,
  dialogOpen,
  inKeyedList,
  isQuiet,
  isTextField,
  markPointerFocus,
  movePlayerButton,
  type Direction,
  remember,
  overlayOpen,
  topOverlay,
  openMenu,
  focusOn,
  ownsKey,
  sendKey,
} from './focus';
import { keyInput } from './keys';
import { setRepeating } from './glide';

/** False passes the input on; a function a `Hold+` handler returns runs when the key is let go. */
export type ActionHandler = (
  input: string,
  repeat: boolean
) => boolean | void | (() => void);

type Outcome = boolean | (() => void);

interface Entry {
  id: ActionId;
  run: ActionHandler;
  order: number;
  fallback: boolean;
  overlay?: string;
}

const entries = new Set<Entry>();
let order = 0;

/** The newest handler runs first; fallbacks run after all others. */
export function onAction(
  id: ActionId,
  run: ActionHandler,
  { fallback = false, overlay }: { fallback?: boolean; overlay?: string } = {}
): () => void {
  const entry = { id, run, order: order++, fallback, overlay };
  entries.add(entry);
  return () => void entries.delete(entry);
}

/** Off on a page kept hidden behind another. */
export function useAction(
  id: ActionId,
  run: ActionHandler,
  enabled = true
): void {
  const latest = useLatest(run);
  const on = enabled && usePageShown();
  React.useEffect(() => {
    if (!on) return;
    return onAction(id, (input, repeat) => latest.current(input, repeat));
  }, [id, on, latest]);
}

// The split-screen surface owns navigation, ahead of the general player and
// page shortcuts. Dialogs still own their own arrows and Select.
function multiscreenRoot(): HTMLElement | null {
  return overlayOpen() ? null : document.querySelector<HTMLElement>('[data-ui=multiscreen]');
}

function multiscreenPane(root: HTMLElement): HTMLButtonElement | null {
  const active = document.activeElement;
  if (active instanceof HTMLButtonElement && root.contains(active) && active.matches('[data-ui=multiscreen-pane]')) return active;
  return root.querySelector<HTMLButtonElement>('[data-ui=multiscreen-pane][data-focused=true]') ??
    root.querySelector<HTMLButtonElement>('[data-ui=multiscreen-pane][aria-pressed=true]') ??
    root.querySelector<HTMLButtonElement>('[data-ui=multiscreen-pane]');
}

function multiscreenInput(root: HTMLElement, ids: readonly ActionId[], input: string, repeat: boolean): boolean {
  const side = input === 'ArrowLeft' || ids.includes('nav.left') ? 'left' :
    input === 'ArrowRight' || ids.includes('nav.right') ? 'right' : null;
  if (side) {
    const pane = root.querySelector<HTMLElement>(`[data-ui=multiscreen-pane][data-side=${side}]`);
    if (pane) focusOn(pane);
    return true;
  }
  if (input === 'ArrowUp' || input === 'ArrowDown' || ids.includes('nav.up') || ids.includes('nav.down') ||
      input === 'ChannelUp' || input === 'ChannelDown' || input === 'PageUp' || input === 'PageDown' ||
      ids.includes('live.channelUp') || ids.includes('live.channelDown') || ids.includes('player.jump')) return true;
  if (input === 'Enter' || input === 'GamepadA' || ids.includes('nav.select') || ids.includes('player.controls')) {
    if (!repeat) multiscreenPane(root)?.click();
    return true;
  }
  if (ids.includes('nav.menu') || input === 'Hold+Enter' || input === 'Hold+GamepadA') {
    const pane = multiscreenPane(root);
    if (pane && document.activeElement !== pane) focusOn(pane);
    if (!repeat) openMenu();
    return true;
  }
  return false;
}

function runHandlers(
  ids: readonly ActionId[],
  input: string,
  repeat = false
): Outcome {
  // A drawer may own Back explicitly. Only the top overlay can claim it;
  // nested menus and ordinary dialogs retain their normal Escape behaviour.
  const overlay = ids.includes('back') ? topOverlay() : undefined;
  if (overlay) {
    const owner = [...entries].filter((e) => e.id === 'back' && e.overlay && overlay.matches(e.overlay)).sort((a, b) => b.order - a.order)[0];
    if (!owner || owner.run(input, repeat) === false) sendKey('Escape', { quiet: true });
    return true;
  }
  const paneRoot = multiscreenRoot();
  if (paneRoot && multiscreenInput(paneRoot, ids, input, repeat)) return true;
  const ordered = [...entries]
    .filter((e) => !e.overlay && ids.includes(e.id))
    .sort(
      (a, b) => Number(a.fallback) - Number(b.fallback) || b.order - a.order
    );
  for (const e of ordered) {
    const result = e.run(input, repeat);
    if (result !== false) return typeof result === 'function' ? result : true;
  }
  return false;
}

export const runAction = (id: ActionId, input = ''): boolean =>
  !!runHandlers([id], input);

/** Whether Back would reach its fallback, with no overlay or handler taking it first. */
export const backIsFree = (): boolean =>
  !overlayOpen() && ![...entries].some((e) => e.id === 'back' && !e.fallback);

let keys: boolean | null = null;

/** Whether keys, a remote or a gamepad came last, rather than a pointer; before any input, whether the layout is for a remote. */
export const usingKeys = () => keys ?? tvLayout();

let inputs = 0;

/** Grows with every press, click or turn of the wheel: someone is there. */
export const inputCount = () => inputs;

export function noteInput(): void {
  inputs++;
}

const homeRepeat = createHomeRepeat();

const onPointer = () => {
  homeRepeat.stop();
  inputs++;
  keys = false;
  markPointerFocus(true);
};

const onFocus = (e: FocusEvent) => {
  markPointerFocus(!usingKeys());
  if (e.target instanceof Element && document.documentElement.hasAttribute('data-tv-player') &&
      e.target.closest('.UI-Drawer__content[data-immediate]')) commitPlayerInput('open');
  if (e.target instanceof Element) remember(e.target);
};

let recorder: ((input: string) => void) | null = null;

/** Hands every input to `listener` instead of its actions until stopped. */
export function record(listener: (input: string) => void): () => void {
  recorder = listener;
  return () => {
    if (recorder === listener) recorder = null;
  };
}

const worksInDialogs = (id: ActionId) => id === 'back' || id.startsWith('nav.');

export function dispatch(input: string, repeat = false): Outcome {
  inputs++;
  // The wheel is a pointer's.
  if (!input.startsWith('Wheel')) keys = true;
  if (recorder) {
    recorder(input);
    return true;
  }
  const inDialog = dialogOpen();
  setRepeating(repeat);
  try {
    return runHandlers(
      actionsFor(input).filter(
        (id) =>
          (!repeat || action(id).repeat) && (!inDialog || worksInDialogs(id))
      ),
      input,
      repeat
    );
  } finally {
    setRepeating(false);
  }
}

const HOLD_MS = 500;

export function holdable(input: string): boolean {
  if (recorder) return true;
  const ids = actionsFor(`Hold+${input}`);
  return [...entries].some((e) => ids.includes(e.id));
}

/**
 * Runs the `Hold+` form of `input` once it has been down long enough. The
 * returned release ends what the hold started, runs `press` when the hold did
 * nothing, or drops the press.
 */
export function pressAndHold(
  input: string,
  press: () => void,
  hold: () => Outcome = () => dispatch(`Hold+${input}`)
): (drop?: boolean) => void {
  let took: Outcome = false;
  const timer = setTimeout(() => {
    took = hold();
  }, HOLD_MS);
  return (drop) => {
    clearTimeout(timer);
    if (typeof took === 'function') took();
    else if (!took && !drop) press();
  };
}

let holding: {
  key: string;
  at: number;
  release: (drop?: boolean) => void;
} | null = null;

/** A held key's next press within this long is a repeat. */
const REPEAT_GAP_MS = 1000;

const swallow = (e: Event) => {
  e.preventDefault();
  e.stopPropagation();
};

/** The press a hold held back: its shortcut, else what the key does to the focused element. */
function replay(input: string, key: string): void {
  if (dispatch(input)) return;
  if (key === 'Enter' || key === ' ') activate(key);
}

function takesHold(e: KeyboardEvent, input: string): boolean {
  if (holding?.key === e.key) {
    // Android's web view sends a held key's repeats without `repeat`.
    if (e.repeat || e.timeStamp - holding.at < REPEAT_GAP_MS) {
      holding.at = e.timeStamp;
      swallow(e);
      return true;
    }
    // Its release never came.
    holding.release();
    holding = null;
  }
  const target = e.target instanceof Element ? e.target : null;
  // The virtualised live guide/list owns Select, but also has a row context
  // menu. Delay Select on these two surfaces so holding it never starts a stream.
  const liveMenu = !recorder && !!target?.closest('[data-ui=guide], [data-ui=channel-list]') && actionsFor(`Hold+${input}`).includes('nav.menu');
  const paneRoot = !recorder ? multiscreenRoot() : null;
  const paneMenu = !!paneRoot && (input === 'Enter' || input === 'GamepadA' || actionsFor(`Hold+${input}`).includes('nav.menu'));
  const pane = paneMenu && paneRoot ? multiscreenPane(paneRoot) : null;
  if (isTextField(target) || (!liveMenu && !paneMenu && (!holdable(input) || inKeyedList(target))))
    return false;
  swallow(e);
  holding = {
    key: e.key,
    at: e.timeStamp,
    release: paneMenu
      ? pressAndHold(input, () => {
          // No synthetic Select key: only the originally focused pane can
          // change audio, and only if it still owns focus at release.
          if (pane?.isConnected && document.activeElement === pane) pane.click();
        }, () => {
          if (pane?.isConnected && document.activeElement === pane) openMenu();
          return true;
        })
      : liveMenu
        ? pressAndHold(input, () => {
            if (document.activeElement === target) activate(e.key);
          }, () => {
            if (document.activeElement === target) openMenu();
            // Even without a menu (e.g. unloaded row), a hold must not play it.
            return true;
          })
        : pressAndHold(input, () => replay(input, e.key)),
  };
  return true;
}

const menuPress = menuPressGuard();
const arrows: Partial<Record<string, Direction>> = {
  ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
};

function playerButtonKey(e: KeyboardEvent, input: string, start: number): boolean {
  if (menuPress.repeat(e.key, repeats.has(e))) return true;
  const button = e.target;
  if (recorder || holding || !(button instanceof HTMLElement) ||
      button !== document.activeElement || button.dataset.ui !== 'player-button' ||
      !document.documentElement.hasAttribute('data-tv-player') ||
      !button.closest('[data-ui=player-controls][data-visible] [data-direct-nav]') ||
      button.closest('[inert], [aria-hidden=true], [data-ui=multiscreen]') ||
      button.matches(':disabled, [aria-disabled=true]')) return false;
  const dir = input.startsWith('Arrow') ? arrows[input] : undefined;
  // A single vertical column has no horizontal neighbour. Let the player
  // handle the bound skip action without measuring the whole rail on repeat.
  if ((dir === 'left' || dir === 'right') &&
      button.closest('[data-vertical-row]:not([data-channel])')) return false;
  if (overlayOpen()) return false;
  if (dir && actionsFor('Hold+' + input).length === 0) {
    return throttled(e, input, () => {
      beginPlayerInput('focus', start);
      const moved = movePlayerButton(button, dir);
      if (moved) commitPlayerInput('focus');
      return moved;
    });
  }
  if (input !== 'Enter' || repeats.has(e) ||
      !selectOnPress(button.dataset.name, actionsFor(input), actionsFor('Hold+Enter'))) return false;
  // Consume repeats and release even after focus has moved inside the drawer.
  menuPress.begin(e.key);
  beginPlayerInput('open', start);
  flushSync(() => button.click());
  return true;
}

function onKeyUp(e: KeyboardEvent): void {
  homeRepeat.release(e.key);
  down.delete(e.key);
  if (menuPress.release(e.key)) {
    swallow(e);
    return;
  }
  // An autofill's keyup is a plain event with no key.
  if (!holding || holding.key !== e.key) return;
  swallow(e);
  const { release } = holding;
  holding = null;
  release();
}

function onBlur(): void {
  homeRepeat.stop();
  down.clear();
  menuPress.reset();
  holding?.release(true);
  holding = null;
}

let mediaKeyAt = -Infinity;

/**
 * A keyboard's media key also reaches the system's media controls, which hand
 * it back as a press; that press is a repeat once a shortcut took the key.
 */
export const mediaKeyJustTaken = () => performance.now() - mediaKeyAt < 500;

/** When each key last went down, since Android's web view sends a held key's repeats without `repeat`. */
const down = new Map<string, number>();
const repeats = new WeakSet<KeyboardEvent>();

export const isRepeat = (e: KeyboardEvent) => repeats.has(e);

/**
 * Held keys repeat at most this often, and only once the last press reached
 * the screen, so a slow device drops repeats rather than falling behind.
 */
const REPEAT_MS = 100;
const held = new Map<string, { at: number; handled: boolean }>();
let drawing = false;

function throttled(e: KeyboardEvent, input: string, run: () => boolean) {
  const last = held.get(input);
  if (repeats.has(e) && last && (drawing || e.timeStamp - last.at < REPEAT_MS))
    return last.handled;
  const handled = run();
  held.set(input, { at: e.timeStamp, handled });
  if (handled && !drawing) {
    drawing = true;
    requestAnimationFrame(() => setTimeout(() => (drawing = false)));
  }
  return handled;
}

const MOVES: readonly ActionId[] = [
  'nav.up',
  'nav.down',
  'nav.left',
  'nav.right',
];

export const movesFocus = (input: string) =>
  actionsFor(input).some((id) => MOVES.includes(id));

/*
 * Keys that move focus are taken before the page sees them, since widgets that
 * roam with the arrows, or open on them, would keep focus from leaving. Other
 * keys wait, so a widget that handles one itself goes first.
 */
function onKey(e: KeyboardEvent, early: boolean): void {
  if (isQuiet(e)) return;
  const start = early ? performance.now() : 0;
  const input = keyInput(e);
  if (!input) return;
  keys = true;
  if (early) {
    inputs++;
    const at = down.get(e.key);
    if (e.repeat || (at !== undefined && e.timeStamp - at < REPEAT_GAP_MS))
      repeats.add(e);
    down.set(e.key, e.timeStamp);
    if (homeRepeat.keyDown(e.key, repeats.has(e))) {
      swallow(e);
      return;
    }
    if (playerButtonKey(e, input, start)) {
      swallow(e);
      return;
    }
  }
  // A new direction must not finish a previous Select on another pane.
  const paneRoot = !recorder ? multiscreenRoot() : null;
  if (early && paneRoot && holding && holding.key !== e.key) {
    holding.release(true);
    holding = null;
  }
  if (early && takesHold(e, input)) return;
  if (early && paneRoot && multiscreenInput(paneRoot, actionsFor(input), input, repeats.has(e))) {
    swallow(e);
    return;
  }
  if (recorder) {
    if (!early) return;
    e.preventDefault();
    e.stopPropagation();
    recorder(input);
    return;
  }
  const target = e.target instanceof Element ? e.target : null;
  if (movesFocus(input) !== early) return;
  const ids = actionsFor(input);
  // A list closes on Esc itself, but not on a remote's Back.
  const listKey =
    inKeyedList(target) && !(ids.includes('back') && input !== 'Escape');
  if (listKey || (early ? ownsKey(target, input) : e.defaultPrevented)) return;
  // A field keeps the keys typed into it, except Back.
  const typing = !early && (isTextField(target) || !!target?.matches('select'));
  const handled = throttled(e, input, () =>
    typing
      ? ids.includes('back') && runAction('back', input)
      : !!dispatch(input, repeats.has(e))
  );
  if (!handled) return;
  if (early && e.isTrusted && !repeats.has(e) && arrows[input] && tvLayout() &&
      target && currentHost().name === 'android-app' && currentHost().tv) {
    const rows = target.closest('[data-ui=home-rows]');
    if (rows && rows.contains(document.activeElement)) {
      homeRepeat.start(e.key, () => {
        const at = document.activeElement;
        if (document.hidden || recorder || holding || !rows.isConnected || !at ||
            !rows.contains(at) || at.closest('[inert], [aria-hidden=true]') ||
            document.documentElement.classList.contains('playing') ||
            inKeyedList(at) || ownsKey(at, input) || overlayOpen()) return false;
        // Same bindings, row navigation and glide as a native auto-repeat.
        return !!dispatch(input, true) && rows.contains(document.activeElement);
      });
    }
  }
  if (input.split('+').pop()!.startsWith('Media'))
    mediaKeyAt = performance.now();
  e.preventDefault();
  if (early) e.stopPropagation();
}

const WHEEL_STEP = 100;
let wheel = { total: 0, at: 0 };

function scrollsUnder(target: EventTarget | null, dy: number): boolean {
  for (
    let el = target instanceof Element ? target : null;
    el;
    el = el.parentElement
  ) {
    const { overflowY } = getComputedStyle(el);
    const scrolls =
      el === document.documentElement
        ? overflowY !== 'hidden'
        : /auto|scroll/.test(overflowY);
    if (!scrolls) continue;
    if (
      dy < 0
        ? el.scrollTop > 0
        : el.scrollTop + el.clientHeight < el.scrollHeight - 1
    )
      return true;
  }
  return false;
}

/** A notch of a mouse wheel is a step; a trackpad gathers its small ones. */
function onWheel(e: WheelEvent): void {
  if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || !e.deltaY) return;
  const input = e.deltaY < 0 ? 'WheelUp' : 'WheelDown';
  if (recorder) return recorder(input);
  const target = e.target instanceof Element ? e.target : null;
  if (scrollsUnder(target, e.deltaY) || inKeyedList(target)) return;
  if (
    e.timeStamp - wheel.at > 300 ||
    Math.sign(wheel.total) === -Math.sign(e.deltaY)
  )
    wheel = { total: 0, at: 0 };
  const scale =
    e.deltaMode === WheelEvent.DOM_DELTA_LINE
      ? 40
      : e.deltaMode === WheelEvent.DOM_DELTA_PAGE
        ? 800
        : 1;
  wheel = { total: wheel.total + e.deltaY * scale, at: e.timeStamp };
  while (Math.abs(wheel.total) >= WHEEL_STEP) {
    dispatch(input);
    wheel.total -= Math.sign(wheel.total) * WHEEL_STEP;
  }
}

export function startInput(target: Window = window): () => void {
  const early = (e: KeyboardEvent) => onKey(e, true);
  const late = (e: KeyboardEvent) => onKey(e, false);
  target.document.addEventListener('visibilitychange', homeRepeat.stop);
  target.addEventListener('keydown', early, true);
  target.addEventListener('keydown', late);
  target.addEventListener('keyup', onKeyUp, true);
  target.addEventListener('blur', onBlur);
  target.addEventListener('wheel', onWheel, { passive: true });
  target.addEventListener('pointerdown', onPointer, true);
  target.addEventListener('focusin', onFocus, true);
  return () => {
    homeRepeat.stop();
    target.document.removeEventListener('visibilitychange', homeRepeat.stop);
    target.removeEventListener('focusin', onFocus, true);
    target.removeEventListener('pointerdown', onPointer, true);
    target.removeEventListener('keyup', onKeyUp, true);
    target.removeEventListener('blur', onBlur);
    target.removeEventListener('keydown', early, true);
    target.removeEventListener('keydown', late);
    target.removeEventListener('wheel', onWheel);
  };
}
