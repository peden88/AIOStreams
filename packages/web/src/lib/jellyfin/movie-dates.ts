import type { BaseItemDto } from './types';

export type Kind = 'digital' | 'physical' | 'tv' | 'cinema';
export type Dates = Partial<Record<Kind, string>>;
export type Policy = {
  region: 'world' | 'GB';
  preferred: 'digital' | 'cinema';
  discs: boolean;
  tv: boolean;
  hide: boolean;
  offsets: Record<string, number>;
};
export type Film = BaseItemDto & { releaseKind?: Kind };
export const DAY = 86_400_000;

export function movieId(item: BaseItemDto) {
  if (item.Type !== 'Movie') return;
  const ids = item.ProviderIds;
  const tmdb = ids?.Tmdb ?? ids?.TMDB ?? ids?.tmdb;
  if (tmdb && /^\d{1,12}$/.test(tmdb)) return tmdb;
  const imdb = ids?.Imdb ?? ids?.IMDB ?? ids?.imdb;
  if (imdb && /^tt\d{1,12}$/.test(imdb)) return imdb;
}

export function offsetsFrom(raw?: string): Record<string, number> {
  try {
    const data = JSON.parse(raw || '{}');
    return Object.fromEntries(
      Object.entries(data)
        .filter(
          ([id, days]) =>
            /^(tt)?\d{1,12}$/.test(id) &&
            typeof days === 'number' &&
            Number.isInteger(days) &&
            Math.abs(days) <= 7 &&
            days !== 0
        )
        .slice(-200)
    ) as Record<string, number>;
  } catch {
    return {};
  }
}

// TMDB provides calendar days, not the time a specific service goes live.
export function classify(rows: string[], region: Policy['region']): Dates {
  const dates: Dates = {};
  const types: Record<string, Kind> = {
    2: 'cinema',
    3: 'cinema',
    4: 'digital',
    5: 'physical',
    6: 'tv',
  };
  for (const row of rows) {
    const parsed = /^([A-Z]{2}):([2-6]):(\d{4}-\d\d-\d\d)$/.exec(row);
    if (!parsed || (region !== 'world' && region !== parsed[1])) continue;
    const kind = types[parsed[2]],
      day = parsed[3];
    if (
      !Number.isFinite(Date.parse(day)) ||
      new Date(day).toISOString().slice(0, 10) !== day
    )
      continue;
    if (!dates[kind] || day < dates[kind]!) dates[kind] = day;
  }
  return dates;
}

export function selectDate(dates: Dates, policy: Policy, id: string) {
  const kinds: Kind[] =
    policy.preferred === 'cinema' ? ['cinema'] : ['digital'];
  if (policy.preferred === 'digital') {
    if (policy.discs) kinds.push('physical');
    if (policy.tv) kinds.push('tv');
  }
  const kind = kinds
    .filter((k) => dates[k])
    .sort((a, b) => dates[a]!.localeCompare(dates[b]!))[0];
  if (!kind) return;
  const day = new Date(
    Date.parse(dates[kind]!) + (policy.offsets[id] ?? 0) * DAY
  )
    .toISOString()
    .slice(0, 10);
  return { kind, day, at: new Date(day + 'T00:00:00').getTime() };
}

export function mergeDates(
  original: BaseItemDto[],
  favourites: BaseItemDto[],
  table: Map<string, Dates>,
  policy: Policy,
  from: number,
  to: number
): Film[] {
  const seen = new Set<string>();
  const output: Film[] = [];
  for (const [items, extra] of [
    [original, false],
    [favourites, true],
  ] as const) {
    for (const item of items) {
      const id = movieId(item);
      if (!id) {
        if (!extra) output.push(item);
        continue;
      }
      if (seen.has(id)) continue;
      seen.add(id);
      const dates = table.get(id);
      const selected = dates && selectDate(dates, policy, id);
      if (!selected) {
        // Retain the original server item on errors, disabled lookups or missing IDs.
        if (!extra && (!dates || !policy.hide)) output.push(item);
      } else if (selected.at >= from && selected.at <= to) {
        output.push({
          ...item,
          PremiereDate: selected.day,
          releaseKind: selected.kind,
        });
      }
    }
  }
  const time = (item: Film) =>
    Date.parse(
      (item.PremiereDate ?? '') + (item.releaseKind ? 'T00:00:00' : '')
    );
  return output.sort((a, b) => time(a) - time(b));
}

export function alertKey(item: Film) {
  return movieId(item) + '/' + item.PremiereDate;
}
