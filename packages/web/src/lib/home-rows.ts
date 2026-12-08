/** Only the packaged AIOStreams apps customise these built-in shelves. */
export const supportsHomeRows = (host: string) => host === 'android-app' || host === 'desktop';

export const HOME_ROWS = ['resume', 'next-up', 'pinned-shows', 'premieres', 'live', 'upcoming'] as const;
export type HomeRow = (typeof HOME_ROWS)[number];

export interface HomeRowPreferences {
  order: HomeRow[];
  hidden: HomeRow[];
}

const known = (value: unknown): value is HomeRow => HOME_ROWS.includes(value as HomeRow);
const readList = (value: unknown): HomeRow[] =>
  Array.isArray(value) ? [...new Set(value.filter(known))] : [];

/** Missing or newly added rows retain their default visibility. */
export function parseHomeRows(raw: string): HomeRowPreferences {
  let saved: { order?: unknown; hidden?: unknown } | null = null;
  try { saved = JSON.parse(raw); } catch {}
  const order = readList(saved?.order);
  return { order: [...order, ...HOME_ROWS.filter(id => !order.includes(id))], hidden: readList(saved?.hidden) };
}

export function formatHomeRows(value: HomeRowPreferences): string {
  const clean = parseHomeRows(JSON.stringify(value));
  return !clean.hidden.length && clean.order.every((id, i) => id === HOME_ROWS[i])
    ? '' : JSON.stringify(clean);
}

/** Browser and other clients always keep their original row order. */
export function homeRowsForHost(host: string, raw: string): HomeRowPreferences {
  return parseHomeRows(supportsHomeRows(host) ? raw : '');
}

export function showHomeRow(value: HomeRowPreferences, id: HomeRow, shown: boolean): HomeRowPreferences {
  const hidden = value.hidden.filter(row => row !== id);
  if (!shown) hidden.push(id);
  return { ...value, hidden };
}

export function moveHomeRow(value: HomeRowPreferences, from: number, by: -1 | 1): HomeRowPreferences {
  const to = from + by;
  if (from < 0 || from >= value.order.length || to < 0 || to >= value.order.length) return value;
  const order = [...value.order];
  order.splice(to, 0, ...order.splice(from, 1));
  return { ...value, order };
}

/** A hidden dedicated shelf must not promote titles out of the other shelves. */
export function visiblePremierePlacement<T extends 'off' | 'row' | 'continue'>(placement: T, prefs: HomeRowPreferences): T | 'off' {
  return (placement === 'row' && prefs.hidden.includes('premieres')) ||
    (placement === 'continue' && prefs.hidden.includes('resume')) ? 'off' : placement;
}
