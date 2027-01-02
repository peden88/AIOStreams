export const CARD_SCALES = [100, 130, 150, 180] as const;
export type CardScale = (typeof CARD_SCALES)[number];
export const DEFAULT_CARD_SCALE: CardScale = 130;

export function titleCardScale(host: string, tv: boolean, saved: CardScale): CardScale {
  return host === 'android-app' && tv && CARD_SCALES.includes(saved) ? saved : 100;
}

/** Custom-width controls, player drawers and the Live TV row keep their own layout. */
export function rowCardScale(scale: CardScale, id?: string, customWidth = false, scaleCustomWidth = false): CardScale {
  return id === 'live' || (customWidth && !scaleCustomWidth) ? 100 : scale;
}

/** Fractional columns are intentional: keep the exact row pitch multiplier,
 * with a separately rounded-up count for the rendering window. */
export function scaledRowColumns(columns: number, scale: CardScale) {
  const pitch = Math.max(1, columns * 100 / scale);
  return { pitch, visible: Math.ceil(pitch) };
}

const BREAKPOINTS = ['base', 'sm', 'md', 'lg', 'xl', '2xl'] as const;
/** Whole grid tracks must stay aligned; nearest column count approximates the
 * requested scale, without empty tracks or sub-pixel transform hitboxes. */
export function scaledGridColumns(classes: string, scale: CardScale): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const token of classes.split(/\s+/)) {
    const match = /^(?:(sm|md|lg|xl|2xl):)?grid-cols-(\d+)$/.exec(token);
    if (match) counts[match[1] ?? 'base'] = Number(match[2]);
  }
  let base = 1;
  return Object.fromEntries(BREAKPOINTS.map(key => {
    base = counts[key] ?? base;
    return ['--scaled-grid-' + key, Math.max(1, Math.round(base * 100 / scale))];
  }));
}
