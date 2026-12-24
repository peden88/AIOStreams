export type Effects = 'full' | 'reduced' | 'minimal';
export type Profile = 'quality' | 'balanced' | 'performance' | 'ultra' | 'adaptive';
export interface PerformancePolicy {
  rows: number;
  artwork: number;
  concurrency: number;
  ratio: number;
  effects: Effects;
  virtualize: boolean;
  focus: boolean;
  delay: number;
  adjacent: number;
  cacheMb: number;
  renderMargin: number;
  homeTitles: number;
  fastNavigation: boolean;
  compactRows: boolean;
  progressiveDetails: boolean;
  predictiveTitles: number;
  metadataMinutes: number;
  adaptive: boolean;
}

const V3 = {
  fastNavigation: true, compactRows: true, progressiveDetails: true,
  predictiveTitles: 2, metadataMinutes: 30, adaptive: false,
};

export const PRESETS: Record<Profile, PerformancePolicy> = {
  quality: {
    ...V3,
    rows: 2,
    artwork: 4,
    concurrency: 2,
    ratio: 2,
    effects: 'full',
    virtualize: true,
    focus: true,
    delay: 500,
    adjacent: 1,
    cacheMb: 24,
    renderMargin: 100,
    homeTitles: 0,
  },
  balanced: {
    ...V3,
    rows: 4,
    artwork: 6,
    concurrency: 3,
    ratio: 1.5,
    effects: 'reduced',
    virtualize: true,
    focus: true,
    delay: 400,
    adjacent: 1,
    cacheMb: 24,
    renderMargin: 100,
    homeTitles: 0,
  },
  performance: {
    ...V3,
    rows: 5,
    artwork: 8,
    concurrency: 4,
    ratio: 1,
    effects: 'minimal',
    virtualize: true,
    focus: true,
    delay: 300,
    adjacent: 2,
    cacheMb: 24,
    renderMargin: 100,
    homeTitles: 0,
  },
  ultra: {
    ...V3,
    rows: 10, artwork: 16, concurrency: 6, ratio: 1.5,
    effects: 'minimal', virtualize: true, focus: true,
    delay: 150, adjacent: 3, cacheMb: 96, renderMargin: 150, homeTitles: 3,
  },
  adaptive: {
    ...V3, adaptive: true, rows: 8, artwork: 12, concurrency: 5,
    ratio: 1.5, effects: 'minimal', virtualize: true, focus: true,
    delay: 200, adjacent: 2, cacheMb: 64, renderMargin: 100, homeTitles: 3,
  },
};

export function matchingProfile(policy: PerformancePolicy): Profile | 'custom' {
  return (
    (Object.keys(PRESETS) as Profile[]).find((name) =>
      (Object.keys(policy) as (keyof PerformancePolicy)[]).every(
        (key) => PRESETS[name][key] === policy[key]
      )
    ) ?? 'custom'
  );
}

/** Pixels of lookahead from the current viewport; keep one row behind. */
export function rowMargins(rows: number, direction: 1 | -1): string {
  const ahead = 400 + rows * 260;
  /* eslint-disable lingui/no-unlocalized-strings -- CSS observer margins, not display text */
  return direction > 0
    ? `400px 0px ${ahead}px 0px`
    : `${ahead}px 0px 400px 0px`;
  /* eslint-enable lingui/no-unlocalized-strings */
}

/** Nearest neighbours first, no specials unless the selected season is a special. */
export function adjacentIds<
  T extends { Id?: string | null; IndexNumber?: number | null },
>(seasons: readonly T[], selected: string, count: number): string[] {
  const regular = seasons.filter(
    (s) => (s.IndexNumber ?? 1) > 0 || s.Id === selected
  );
  const index = regular.findIndex((s) => s.Id === selected);
  if (index < 0) return [];
  const ids: string[] = [];
  for (let distance = 1; distance <= count; distance++) {
    for (const i of [index + distance, index - distance]) {
      const id = regular[i]?.Id;
      if (id && id !== selected && !ids.includes(id)) ids.push(id);
    }
  }
  return ids;
}

/** Keep any focused or nearby row mounted, and preserve measured space when parked. */
export function rowWindow(
  virtual: boolean,
  visible: boolean,
  foreground: boolean,
  focused: boolean,
  ever: boolean,
  height: number
) {
  const draw = virtual
    ? visible || foreground || focused
    : ever || foreground || focused;
  return { draw, parked: virtual && !draw && ever && height > 0 };
}

export const PERFORMANCE_CHOICES = {
  rows: [0, 1, 2, 3, 4, 5, 6, 8, 10, 12],
  artwork: [0, 2, 4, 6, 8, 10, 12, 16, 20],
  delay: [100, 150, 200, 250, 300, 400, 500, 750, 1000],
  adjacent: [0, 1, 2, 3, 4],
  cacheMb: [24, 48, 64, 96, 128],
  renderMargin: [50, 100, 150, 200],
  homeTitles: [0, 1, 2, 3, 4, 5],
  predictiveTitles: [0, 1, 2, 3, 4],
  metadataMinutes: [0, 5, 15, 30, 60],
} as const;

export const shouldPageAhead = (index: number, total: number, lookahead: number) =>
  lookahead >= 6 && index >= 0 && index < total &&
  total - index <= Math.min(12, lookahead + 2);

export type MemoryLevel = 'unknown' | 'normal' | 'elevated' | 'pressure';
export interface MemorySample {
  heap?: number;
  available: number;
  total: number;
  threshold: number;
  low: boolean;
}

export function memoryLevel(sample: MemorySample): MemoryLevel {
  const { available, total, threshold, low } = sample;
  if (!Number.isFinite(available) || !Number.isFinite(total) ||
      !Number.isFinite(threshold) || total <= 0 || available < 0 || threshold < 0)
    return 'unknown';
  if (low || available <= Math.max(threshold, 192 * 1024 ** 2)) return 'pressure';
  if (available <= Math.max(threshold * 1.5, 384 * 1024 ** 2, total * 0.12))
    return 'elevated';
  return 'normal';
}

export function resourceLimits(p: PerformancePolicy, level: MemoryLevel, paused: boolean, busy = false) {
  const throttled = p.adaptive && busy;
  const cap = level === 'pressure' ? 24 : level === 'elevated' || level === 'unknown' ? 48 : 128;
  const cacheMb = Math.min(p.cacheMb, cap);
  const constrained = level === 'pressure' || level === 'elevated' || throttled;
  return {
    rows: paused || level === 'pressure' ? 0 : Math.min(p.rows, constrained ? 3 : level === 'unknown' ? 6 : 12),
    artwork: paused || level === 'pressure' ? 0 : Math.min(p.artwork, constrained ? 4 : level === 'unknown' ? 10 : 20),
    renderMargin: Math.min(p.renderMargin, level === 'pressure' ? 50 : constrained || level === 'unknown' ? 100 : 200),
    cacheMb,
    forceVirtualize: level === 'pressure',
    retainedPages: level === 'pressure' ? 1 : level === 'elevated' ? 2 : 4,
    urlLimit: Math.min(1200, Math.round(cacheMb / 24 * 400)),
    pending: Math.min(192, Math.round(cacheMb / 24 * 64)),
    concurrency: paused || level === 'pressure' ? 0 : Math.min(p.concurrency, constrained ? 2 : level === 'unknown' ? 4 : 6),
    workers: level === 'pressure' || throttled ? 1 : level === 'elevated' || level === 'unknown' ? 2 : 3,
    ratio: throttled || level === 'pressure' ? Math.min(1, p.ratio) : p.ratio,
    predictiveTitles: paused || constrained ? 0 : p.predictiveTitles,
    homeTitles: constrained || paused ? 0 : Math.min(p.homeTitles, level === 'unknown' ? 1 : 5),
  };
}

/** React to pressure immediately. Require two improving readings per step
 * to avoid repeated eviction and reload near an Android memory threshold. */
export function artworkPressure() {
  let level: MemoryLevel = 'unknown';
  let better = 0;
  const rank = { normal: 0, unknown: 0, elevated: 1, pressure: 2 };
  return (sample: MemorySample) => {
    const next = memoryLevel(sample);
    if (next === 'unknown') { better = 0; return level; }
    if (rank[next] >= rank[level]) { better = 0; level = next; }
    else if (++better >= 2) {
      level = level === 'pressure' ? 'elevated' : 'normal';
      better = 0;
    }
    return level;
  };
}

export function artworkBudget(level: MemoryLevel, playing: boolean) {
  if (level === 'pressure') return { bytes: 6_000_000, urls: 80 };
  if (level === 'elevated' && playing) return { bytes: 8_000_000, urls: 120 };
  if (level === 'elevated' || playing) return { bytes: 12_000_000, urls: 200 };
  return { bytes: 24_000_000, urls: 400 };
}
