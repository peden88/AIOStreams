import { readSoon } from '@/lib/read-soon';
import React from 'react';
import { currentHost } from '@/lib/hosts';
import { glideShift } from '@/lib/input/glide';
import { readOnce, ScrollDirection } from '@/lib/performance/viewport';

/**
 * The element a page scrolls inside, where it is not the window. Content it
 * clips never counts as near the screen without it.
 */
export const ScrollRoot = React.createContext<Element | null>(null);

/**
 * A row's own scroller, which clips its cards so a page's margin never reaches
 * them: in a row nearness is measured by it, a row's width either way.
 */
export const RowScroller =
  React.createContext<React.RefObject<Element | null> | null>(null);

const ROW_MARGIN = '0px 100%';

/** In the row's own width, rather than in the width it reaches ahead by on each side. */
function inRowSight(entry: Sighting): boolean {
  const root = entry.rootBounds;
  if (!root) return true;
  const ahead = root.width / 3;
  const box = entry.boundingClientRect;
  return box.left < root.right - ahead && box.right > root.left + ahead;
}

/** The parts of an IntersectionObserverEntry read here. */
export interface Sighting {
  target: Element;
  isIntersecting: boolean;
  boundingClientRect: DOMRectReadOnly;
  rootBounds: DOMRectReadOnly | null;
  /** The actual TV viewport without lookahead margins. */
  viewport?: DOMRectReadOnly | null;
}

type Watch = (entry: Sighting) => void;

interface Pool {
  root: Element | null;
  rootMargin: string;
  reverse?: { margin: string; direction: ScrollDirection };
  watches: Map<Element, Watch>;
  observer?: IntersectionObserver;
  /** Whether each target was in sight when last measured, on TVs. */
  seen: Map<Element, boolean>;
  /**
   * Where each target was against the pool's bounds, and the scroll that moves
   * it then: the page's for the screen, else the root's.
   */
  boxes: Map<Element, Box>;
}

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
  x: number;
  y: number;
  layout: number;
}

/**
 * One observer for each root and margin, as the browser checks every observer
 * on each frame the page scrolls, and one per card costs a TV dearly.
 */
const pools = new Map<Element | null, Map<string, Pool>>();

/*
 * TVs measure by hand after scrolls instead: while any intersection observer
 * watches, the web view runs a main-thread frame on every frame of a transform
 * animation, as each key's glide and focus scale are.
 */
const measured = new Set<Pool>();
const due = new Set<Pool>();
let queued = false;
/** Counts changes that can move targets other than scrolls. */
let layout = 0;
/** How far out of sight a target stays unread, as page scrolls only move it. */
const FAR_SCREENS = 2;

function measureSoon(pools: Iterable<Pool> = measured) {
  for (const pool of pools) due.add(pool);
  if (queued) return;
  queued = true;
  // After the frame, when layout is clean.
  requestAnimationFrame(() =>
    setTimeout(() => {
      queued = false;
      const changes: Change[] = [];
      // Each read of the page's layout costs a TV dearly, so these are shared.
      const screen = {
        y: scrollY,
        box: new DOMRect(0, 0, innerWidth, innerHeight),
      };
      const viewport = readOnce((root: Element | null) => readViewport(root, screen));
      for (const pool of due)
        if (measured.has(pool)) measure(pool, viewport(pool.root), changes);
      due.clear();
      for (const [onEntry, entry] of changes) onEntry(entry);
    })
  );
}

/** A row's scroll changes only what is measured against that row or the screen. */
function onScroll(e: Event) {
  const scroller = e.target instanceof Element ? e.target : null;
  measureSoon(
    [...measured].filter((p) => p.root === scroller || p.root === null)
  );
}

let listening = false;

function listen() {
  if (listening) return;
  listening = true;
  document.addEventListener('scroll', onScroll, {
    capture: true,
    passive: true,
  });
  addEventListener('resize', () => {
    layout++;
    measureSoon();
  });
  addEventListener('hashchange', () => {
    layout++;
    measureSoon();
  });
  new ResizeObserver(() => {
    layout++;
    measureSoon();
  }).observe(document.documentElement);
}

/** The root's box grown by a CSS-style margin, whose percentages are of the root's size. */
function rootBounds(box: DOMRect, margin: string): DOMRect {
  const [top, right = top, bottom = top, left = right] = margin
    .trim()
    .split(/\s+/)
    .map((v, i) =>
      v.endsWith('%')
        ? (parseFloat(v) / 100) * (i % 2 ? box.width : box.height)
        : parseFloat(v) || 0
    );
  return new DOMRect(
    box.left - left,
    box.top - top,
    box.width + left + right,
    box.height + top + bottom
  );
}

type Change = [Watch, Sighting];

interface Screen {
  y: number;
  box: DOMRect;
}

/** Share layout and animation reads across visibility, mounting and prefetch.
 * Callbacks only run once every root has been measured. */
function readViewport(root: Element | null, screen: Screen) {
  const box = root
    ? root.isConnected && root.checkVisibility?.() !== false ? root.getBoundingClientRect() : null
    : screen.box;
  const glide = box && glideShift(root ?? document.documentElement);
  const read = readOnce((el: Element) => {
    if (!el.isConnected || el.closest('[inert]')) return null;
    const rect = el.getBoundingClientRect();
    if (!glide || !(glide.shift[0] || glide.shift[1]) || !glide.layer.contains(el)) return rect;
    return new DOMRect(
      rect.x - glide.shift[0], rect.y - glide.shift[1], rect.width, rect.height
    );
  });
  return { box, read, x: root?.scrollLeft ?? 0, y: root?.scrollTop ?? screen.y };
}

function measure(pool: Pool, view: ReturnType<typeof readViewport>, changes: Change[]) {
  const { root, reverse } = pool;
  const { x, y, box: viewport } = view;
  const margin = reverse?.direction.read(y) ? reverse.margin : pool.rootMargin;
  const bounds = viewport && rootBounds(viewport, margin);
  // Keep cached Y coordinates relative to the viewport, since the expanded
  // bounds change sides on a reversal even without a layout change.
  const above = bounds && viewport ? viewport.top - bounds.top : 0;
  const farX = root && bounds ? bounds.width * FAR_SCREENS : Infinity;
  const farY = (root && bounds ? bounds.height : viewport?.height ?? 0) * FAR_SCREENS;
  for (const [el, onEntry] of pool.watches) {
    const last = pool.boxes.get(el);
    if (bounds && last?.layout === layout && !pool.seen.get(el)) {
      const dx = x - last.x;
      const dy = y - last.y;
      if (
        last.left - dx > bounds.width + farX ||
        last.right - dx < -farX ||
        last.top - dy + above > bounds.height + farY ||
        last.bottom - dy + above < -farY
      )
        continue;
    }
    // A kept page is inert, and its boxes still read as on screen.
    const box = bounds && view.read(el);
    if (box && bounds)
      pool.boxes.set(el, {
        left: box.left - bounds.left,
        top: box.top - bounds.top - above,
        right: box.right - bounds.left,
        bottom: box.bottom - bounds.top - above,
        x,
        y,
        layout,
      });
    const isIntersecting =
      !!box && !!bounds &&
      box.right >= bounds.left &&
      box.left <= bounds.right &&
      box.bottom >= bounds.top &&
      box.top <= bounds.bottom;
    if (pool.seen.get(el) === isIntersecting) continue;
    pool.seen.set(el, isIntersecting);
    changes.push([
      onEntry,
      {
        target: el,
        isIntersecting,
        boundingClientRect: box ?? new DOMRect(),
        rootBounds: bounds,
        viewport,
      },
    ]);
  }
}

export function onScreen(el: Element): boolean {
  const r = el.getBoundingClientRect();
  return (
    r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth
  );
}

/** Calls `onEntry` as the element comes near `root` (the screen when null) and leaves it. */
export function watch(
  el: Element,
  root: Element | null,
  rootMargin: string,
  onEntry: Watch,
  reverseMargin?: string
): () => void {
  const tv = !!currentHost().tv;
  let byMargin = pools.get(root);
  if (!byMargin) pools.set(root, (byMargin = new Map()));
  const key = tv && reverseMargin ? rootMargin + '|' + reverseMargin : rootMargin;
  let pool = byMargin.get(key);
  if (!pool) {
    const watches = new Map<Element, Watch>();
    pool = { root, rootMargin, watches, seen: new Map(), boxes: new Map() };
    if (tv) {
      if (reverseMargin) pool.reverse = { margin: reverseMargin, direction: new ScrollDirection() };
      measured.add(pool);
    } else
      pool.observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) watches.get(entry.target)?.(entry);
        },
        { root, rootMargin }
      );
    byMargin.set(key, pool);
  }
  const { observer, watches, seen, boxes } = pool;
  const owner = pool;
  watches.set(el, onEntry);
  if (observer) observer.observe(el);
  else {
    listen();
    measureSoon([pool]);
  }
  return () => {
    if (watches.get(el) !== onEntry) return;
    watches.delete(el);
    seen.delete(el);
    boxes.delete(el);
    observer?.unobserve(el);
    if (watches.size) return;
    observer?.disconnect();
    measured.delete(owner);
    byMargin.delete(key);
    if (!byMargin.size) pools.delete(root);
  };
}

/**
 * Calls `onVisible` while the element is near the screen. `deps` re-arm it, so
 * a list sentinel still in view after a page loads asks for the next one.
 */
export function useInView<T extends Element>(
  onVisible: () => void,
  rootMargin = '600px',
  deps: unknown[] = []
) {
  const ref = React.useRef<T>(null);
  const root = React.useContext(ScrollRoot);
  const callback = React.useRef(onVisible);
  callback.current = onVisible;
  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    return watch(
      el,
      root,
      rootMargin,
      (entry) => entry.isIntersecting && callback.current()
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [root, rootMargin, ...deps]);
  return ref;
}

/**
 * Whether the element has come near the screen, which it then stays, and
 * whether it was in sight then rather than only coming up in a row.
 */
export function useNear<T extends Element>(
  rootMargin = '600px',
  already = false
) {
  const ref = React.useRef<T>(null);
  const root = React.useContext(ScrollRoot);
  const row = React.useContext(RowScroller);
  const [near, setNear] = React.useState(already);
  const [sight, setSight] = React.useState(true);
  React.useEffect(() => {
    const el = ref.current;
    if (near || !el) return;
    const scroller = row?.current;
    const stop = watch(
      el,
      scroller ?? root,
      scroller ? ROW_MARGIN : rootMargin,
      (entry) => {
        if (!entry.isIntersecting) return;
        stop();
        if (scroller) setSight(inRowSight(entry));
        setNear(true);
      }
    );
    return stop;
  }, [near, root, row, rootMargin]);
  return [ref, near, sight] as const;
}

/** Let callers defer a visibility read until the shared layout pass. */
export function onScreenSoon(el: Element, tell: (shown: boolean) => void) {
  readSoon(() => {
    const shown = onScreen(el);
    return () => tell(shown);
  });
}
