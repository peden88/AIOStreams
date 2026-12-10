/** Bounded aggregate statistics, no per-title identifiers or URLs. */
export type ViewingKind = 'movie' | 'episode' | 'live';
export type ViewingDay = { day: string; movie: number; episode: number; live: number };
export const statsKey = (base: string, user: string) => 'aiostreams-local-viewing:' + JSON.stringify([base, user]);
const MAX_DAYS = 90;
const finiteMs = (v: unknown) => typeof v === 'number' && Number.isFinite(v) ? Math.min(86_400_000, Math.max(0, Math.round(v))) : 0;
export function localDayKey(at: Date) {
  return [at.getFullYear(), String(at.getMonth()+1).padStart(2,'0'), String(at.getDate()).padStart(2,'0')].join('-');
}
export function readViewingDays(raw: unknown): ViewingDay[] {
  if (!Array.isArray(raw)) return [];
  const days = new Map<string, ViewingDay>();
  for (const row of raw.slice(-MAX_DAYS)) {
    if (!row || typeof row.day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(row.day)) continue;
    days.set(row.day, { day: row.day, movie: finiteMs(row.movie), episode: finiteMs(row.episode), live: finiteMs(row.live) });
  }
  return [...days.values()].sort((a,b) => a.day.localeCompare(b.day)).slice(-MAX_DAYS);
}
export function addViewingTime(raw: unknown, day: string, kind: ViewingKind, elapsed: number): ViewingDay[] {
  const days = readViewingDays(raw);
  if (!Number.isFinite(elapsed) || elapsed <= 0 || elapsed > 15_000) return days;
  const old = days.find(row => row.day === day) ?? {day, movie:0,episode:0,live:0};
  return readViewingDays([...days.filter(row=>row.day!==day), {...old,[kind]:finiteMs(old[kind]+elapsed)}]);
}
export function viewingTotals(days: readonly ViewingDay[]) {
  return days.reduce((sum,row)=>({movie:sum.movie+row.movie,episode:sum.episode+row.episode,live:sum.live+row.live}),{movie:0,episode:0,live:0});
}
