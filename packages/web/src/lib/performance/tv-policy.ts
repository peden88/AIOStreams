export function compactColumns(shape: string) {
  return shape === 'poster' ? 8 : shape === 'wide' ? 3 : undefined;
}

export function visibleFilters<T extends { count: number }>(filters: T[], hide: boolean) {
  return hide ? filters.filter((filter) => filter.count > 0) : filters;
}

/** Start at the left edge, including in RTL interfaces. */
export function timelineFill(start: number, end: number, duration: number) {
  const ratio = (value: number) => duration > 0 && Number.isFinite(value)
    ? Math.max(0, Math.min(1, value / duration)) : 0;
  const from = ratio(start);
  return {
    left: 0,
    width: '100%',
    transformOrigin: 'left center',
    transform: `translateX(${from * 100}%) scaleX(${Math.max(0, ratio(end) - from)})`,
  };
}

/** One rest timer per home page. Never delay the first move or a focused card. */
export function createArtworkGate() {
  let last = -Infinity;
  let row: Element | null = null;
  let vertical = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const waiting = new Map<() => void, Element | null>();
  const rest = () => {
    timer = undefined;
    const batch = [...waiting.keys()];
    waiting.clear();
    for (const check of batch) check();
  };
  return {
    moved(now: number, next: Element | null, card?: Element | null) {
      // A previously speculative card may become the focus before rest.
      if (card) for (const [check, owner] of waiting) {
        if (owner !== card) continue;
        waiting.delete(check);
        check();
      }
      vertical = next !== row;
      row = next;
      if (now - last < 240 || timer !== undefined) {
        clearTimeout(timer);
        timer = setTimeout(rest, 180);
      }
      last = now;
    },
    defer(focused: boolean, visible: boolean, recheck: () => void, owner: Element | null = null) {
      if (focused || (!vertical && visible) || timer === undefined) return false;
      waiting.set(recheck, owner);
      return true;
    },
    forget(recheck: () => void) { waiting.delete(recheck); },
    reset() {
      clearTimeout(timer);
      timer = undefined;
      last = -Infinity;
      row = null;
      waiting.clear();
    },
  };
}
