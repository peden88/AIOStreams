export type Effects = 'full' | 'reduced' | 'minimal';
export type Profile = 'quality' | 'balanced' | 'performance';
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
}

export const PRESETS: Record<Profile, PerformancePolicy> = {
  quality: {
    rows: 2,
    artwork: 4,
    concurrency: 2,
    ratio: 2,
    effects: 'full',
    virtualize: true,
    focus: true,
    delay: 500,
    adjacent: 1,
  },
  balanced: {
    rows: 4,
    artwork: 6,
    concurrency: 3,
    ratio: 1.5,
    effects: 'reduced',
    virtualize: true,
    focus: true,
    delay: 400,
    adjacent: 1,
  },
  performance: {
    rows: 5,
    artwork: 8,
    concurrency: 4,
    ratio: 1,
    effects: 'minimal',
    virtualize: true,
    focus: true,
    delay: 300,
    adjacent: 2,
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
