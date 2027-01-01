export const WIDE_LAYOUTS = ['landscape', 'portrait', 'adaptive'] as const;
export type WideLayout = (typeof WIDE_LAYOUTS)[number];
export const WIDE_DELAYS = [250, 500, 750, 1000] as const;
export type WideDelay = (typeof WIDE_DELAYS)[number];

/** Home media rows only; the Live TV row must retain its original geometry. */
export function wideHomeLayout(home: WideLayout, shape: string, id?: string, customWidth = false): WideLayout {
  return shape === 'wide' && id !== 'live' && !customWidth ? home : 'landscape';
}

/** Locate a visible interval without assuming that every slide has the same width. */
export function adaptiveVisibleRange(count: number, from: number, to: number, bounds: (i: number) => readonly [number, number]): [number, number] {
  const lower = (at: number, edge: 0 | 1) => {
    let lo = 0, hi = count;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (bounds(mid)[edge] < at) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  return [Math.min(count, lower(from, 1)), Math.min(count, lower(to, 0) + 1)];
}
