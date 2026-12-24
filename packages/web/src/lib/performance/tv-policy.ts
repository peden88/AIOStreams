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
export function createArtworkGate(batched = false) {
  let focused: Element | null = null;
  let forward = true;
  let drain: ReturnType<typeof setTimeout> | undefined;
  const visibleCards = new Set<() => void>();
  let last = -Infinity;
  let row: Element | null = null;
  let vertical = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const waiting = new Map<() => void, Element | null>();
  const rest = () => {
    timer = undefined;
    const next = forward ? focused?.nextElementSibling : focused?.previousElementSibling;
    const second = forward ? next?.nextElementSibling : next?.previousElementSibling;
    // Use DOM order and the visibility already measured by useNear. No layout reads.
    const batch = [...waiting].map(([check, owner]) => {
      const current = batched && !!owner && row?.contains(owner);
      const rank = !batched ? 0 : owner && owner === focused ? 0 :
        current && visibleCards.has(check) ? 1 :
        current && (owner === next || owner === second) ? 2 :
        visibleCards.has(check) ? 3 : current ? 4 : 5;
      return { check, rank };
    });
    if (batched) batch.sort((a, b) => a.rank - b.rank);
    let at = 0;
    const run = () => {
      drain = undefined;
      let budget = batched ? 4 : Infinity;
      while (budget && at < batch.length) {
        const { check } = batch[at++];
        const owner = waiting.get(check);
        if (!waiting.delete(check)) continue;
        visibleCards.delete(check);
        if (batched && owner && !owner.isConnected) continue;
        check();
        budget--;
      }
      if (at < batch.length) drain = setTimeout(run, 24);
    };
    run();
  };
  return {
    moved(now: number, next: Element | null, card?: Element | null) {
      if (batched && focused && card && next === row && focused !== card)
        forward = focused.nextElementSibling === card || card.previousElementSibling === focused;
      focused = card ?? null;
      const draining = drain !== undefined;
      clearTimeout(drain);
      drain = undefined;
      // A previously speculative card may become the focus before rest.
      if (card) for (const [check, owner] of waiting) {
        if (owner !== card) continue;
        waiting.delete(check);
        visibleCards.delete(check);
        check();
      }
      vertical = next !== row;
      row = next;
      if (draining || now - last < 240 || timer !== undefined) {
        clearTimeout(timer);
        timer = setTimeout(rest, 180);
      }
      last = now;
    },
    defer(focused: boolean, visible: boolean, recheck: () => void, owner: Element | null = null, inView = visible) {
      if (focused || (!vertical && visible) || timer === undefined) return false;
      waiting.set(recheck, owner);
      if (batched && inView) visibleCards.add(recheck);
      return true;
    },
    forget(recheck: () => void) { waiting.delete(recheck); visibleCards.delete(recheck); },
    reset() {
      clearTimeout(timer);
      timer = undefined;
      last = -Infinity;
      row = null;
      waiting.clear();
      visibleCards.clear();
      clearTimeout(drain);
      drain = undefined;
      focused = null;
    },
  };
}
