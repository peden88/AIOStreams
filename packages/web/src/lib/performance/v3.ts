/** Pure V3 policies, shared by the client and regression tests. */
export type MetadataKind = 'title' | 'seasons' | 'episodes' | 'nextUp';
export function metadataFreshness(minutes: number, kind: MetadataKind): number {
  if (!minutes || kind === 'nextUp') return 30_000;
  const cap = kind === 'title' ? 60 : kind === 'seasons' ? 30 : 15;
  return Math.min(minutes, cap) * 60_000;
}

/** The exact same logical indices even when a run of placeholders is one spacer. */
export function spacerRuns(drawn: readonly boolean[]): { start: number; count: number; drawn: boolean }[] {
  const output: { start: number; count: number; drawn: boolean }[] = [];
  for (let i = 0; i < drawn.length; i++) {
    const last = output.at(-1);
    if (!drawn[i] && last && !last.drawn) last.count++;
    else output.push({ start: i, count: 1, drawn: drawn[i] });
  }
  return output;
}

export function predictionIndices(index: number, count: number, direction: -1 | 1, limit: number) {
  const result: number[] = [];
  if (index < 0 || index >= count) return result;
  for (let i = 1; i <= limit; i++) {
    const candidate = index + i * direction;
    if (candidate >= 0 && candidate < count) result.push(candidate);
  }
  return result;
}

/** Hysteresis: repeated slow active frames throttle; three healthy windows restore. */
export function framePressure(busy: boolean, good: number, slowFraction: number) {
  if (slowFraction > 0.20) return { busy: true, good: 0 };
  if (busy && slowFraction < 0.08) {
    const next = good + 1;
    return { busy: next < 3, good: next < 3 ? next : 0 };
  }
  return { busy, good: 0 };
}

/** Give rapid repeated presses time to stop before spending network capacity. */
export const focusDwell = (delay: number, elapsed: number, adaptive: boolean) =>
  adaptive && elapsed < 180 ? Math.max(delay, 350) : delay;
