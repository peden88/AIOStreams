import React from 'react';
import { ScrollRoot, watch } from '@/hooks/use-in-view';
import { usePageShown } from '@/lib/page-shown';
import { settings, useSetting } from '@/lib/settings';
import { tvPerformance } from '.';
import { rowMargins, rowWindow } from './policy';
import { useLimits } from './resources';
import { afterCatalogMotion } from './compositor';

let direction: 1 | -1 = 1;
let previousY = 0;
const listeners = new Set<() => void>();
const publish = () => {
  const y = window.scrollY;
  const diff = y - previousY;
  if (diff === 0) return;
  previousY = y;
  const next = diff > 0 ? 1 : -1;
  if (next === direction) return;
  direction = next;
  listeners.forEach((listener) => listener());
};

function subscribe(listener: () => void) {
  if (!listeners.size) {
    previousY = window.scrollY;
    window.addEventListener('scroll', publish, { passive: true });
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (!listeners.size) window.removeEventListener('scroll', publish);
  };
}

/** Two windows: nearby rows are rendered, a larger directional window only
 * prefetches their data. A hidden retained page keeps its last rendered window.
 */
export function useRowWindow(first: boolean) {
  const tv = tvPerformance();
  const limits = useLimits();
  const lookahead = limits.rows;
  const [virtualize] = useSetting(settings.performance.virtualize);
  const [compositor] = useSetting(settings.performance.compositor);
  const shown = usePageShown();
  const dir = React.useSyncExternalStore(
    tv && shown ? subscribe : () => () => {},
    () => direction
  );
  const root = React.useContext(ScrollRoot);
  const ref = React.useRef<HTMLDivElement>(null);
  const [visible, setVisible] = React.useState(first);
  const [foreground, setForeground] = React.useState(first);
  const [ever, setEver] = React.useState(first);
  const [ahead, setAhead] = React.useState(false);
  const [height, setHeight] = React.useState(0);
  const [focused, setFocused] = React.useState(false);
  const focusIndex = React.useRef(0);
  const focusAddress = React.useRef<string | null>(null);
  const virtual = tv && (virtualize || limits.forceVirtualize);
  // Keep a generous symmetric mount window for D-pad targets and a longer
  // directional data window. A focus/menu owner is never unmounted.
  // eslint-disable-next-line lingui/no-unlocalized-strings -- CSS observer margin
  const margin = virtual ? `${limits.renderMargin}% 0px` : '400px';
  React.useEffect(() => {
    const el = ref.current;
    if (!el || !shown) return;
    return watch(el, root, '400px', (entry) => {
      setForeground(entry.isIntersecting);
      if (!virtual) {
        setVisible(entry.isIntersecting);
        if (entry.isIntersecting) setEver(true);
      }
    });
  }, [root, shown, virtual]);
  React.useEffect(() => {
    const el = ref.current;
    if (!el || !shown || !virtual) return;
    let cancel: (() => void) | undefined;
    const stop = watch(el, root, margin, (entry) => {
      cancel?.();
      if (entry.isIntersecting) {
        setVisible(true);
        setEver(true);
      } else if (compositor !== 'standard' && !limits.forceVirtualize) {
        cancel = afterCatalogMotion(() => setVisible(false));
      } else setVisible(false);
    });
    return () => { cancel?.(); stop(); };
  }, [root, shown, margin, virtual, compositor, limits.forceVirtualize]);
  React.useEffect(() => {
    const el = ref.current;
    if (!el || !shown || !tv || !lookahead) return;
    return watch(el, root, rowMargins(lookahead, dir), (entry) =>
      setAhead(entry.isIntersecting)
    );
  }, [root, shown, tv, lookahead, dir]);
  const { draw, parked } = rowWindow(
    virtual,
    visible,
    foreground,
    focused,
    ever,
    height
  );
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !virtual || !draw || !shown) return;
    const observer = new ResizeObserver(([entry]) => {
      const h = entry?.contentRect.height ?? 0;
      if (h > 0) setHeight(h);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [virtual, draw, shown]);
  // Retain the actual dimensions rather than estimates, including custom CSS.
  return {
    ref,
    shown,
    draw,
    foreground: foreground || focused,
    ever,
    parked,
    height,
    focusIndex,
    focusAddress,
    focus: setFocused,
    speculative:
      tv && shown && lookahead > 0 && ahead && !foreground && !focused,
  };
}
