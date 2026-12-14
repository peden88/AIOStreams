import React from 'react';
import { ScrollRoot, watch } from '@/hooks/use-in-view';
import { usePageShown } from '@/lib/page-shown';
import { settings, useSetting } from '@/lib/settings';
import { tvPerformance } from '.';
import { rowMargins, rowWindow } from './policy';
import { useLimits } from './resources';
import { renderDistance } from './snapshot-policy';
import { afterCatalogMotion } from './compositor';

/** Two windows: nearby rows are rendered, a larger directional window only
 * prefetches their data. A hidden retained page keeps its last rendered window.
 */
export function useRowWindow(first: boolean, snapshot=false) {
  const tv = tvPerformance();
  const [span] = useSetting(settings.performance.snapshotWindow);
  const limits = useLimits();
  const lookahead = limits.rows;
  const [virtualize] = useSetting(settings.performance.virtualize);
  const [compositor] = useSetting(settings.performance.compositor);
  const shown = usePageShown();
  const root = React.useContext(ScrollRoot);
  const ref = React.useRef<HTMLDivElement>(null);
  const [visible, setVisible] = React.useState(first);
  const [foreground, setForeground] = React.useState(first);
  const [ever, setEver] = React.useState(first);
  const [ahead, setAhead] = React.useState(false);
  const height = React.useRef(0);
  const distance = React.useRef(0);
  const [focused, setFocused] = React.useState(false);
  const focusIndex = React.useRef(0);
  const focusAddress = React.useRef<string | null>(null);
  const virtual = tv && (virtualize || limits.forceVirtualize);
  // Keep a generous symmetric mount window for D-pad targets and a longer
  // directional data window. A focus/menu owner is never unmounted.
  // eslint-disable-next-line lingui/no-unlocalized-strings -- CSS observer margin
  const extent = snapshot && typeof window !== 'undefined'
    ? renderDistance(span,height.current || 260,window.innerHeight,limits.renderMargin,limits.forceVirtualize)
    : `${limits.renderMargin}%`;
  const margin = virtual ? `${extent} 0px` : '400px';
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
    return watch(el, root, rowMargins(lookahead, 1), (entry) => {
      if (entry.isIntersecting && entry.viewport) {
        const { top, bottom } = entry.boundingClientRect;
        distance.current = Math.max(0, top - entry.viewport.bottom, entry.viewport.top - bottom);
      }
      setAhead(entry.isIntersecting);
    }, rowMargins(lookahead, -1));
  }, [root, shown, tv, lookahead]);
  const { draw, parked } = rowWindow(
    virtual,
    visible,
    foreground,
    focused,
    ever,
    height.current
  );
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !virtual || !draw || !shown) return;
    const observer = new ResizeObserver(([entry]) => {
      const h = entry?.contentRect.height ?? 0;
      if (h > 0) height.current = h;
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
    height: height.current,
    distance,
    limits,
    focusIndex,
    focusAddress,
    focused,
    focus: setFocused,
    speculative:
      tv && shown && lookahead > 0 && ahead && !foreground && !focused,
  };
}
