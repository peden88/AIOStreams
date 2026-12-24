export function neighbours(seasons: readonly { Id?: string }[], id: string) {
  const at = seasons.findIndex(s => s.Id === id);
  if (at < 0) return [];
  return [seasons[at + 1]?.Id, seasons[at - 1]?.Id]
    .filter((other): other is string => !!other && other !== id);
}

/** Leave enough rows for the next repeat even at a window boundary. */
export function episodeWindow(count: number, anchor: number, enabled: boolean) {
  if (!enabled || count <= 32) return { start: 0, end: count };
  const start = Math.max(0, Math.min(count - 25, anchor - 12));
  return { start, end: start + 25 };
}

export function detailTarget(item: { Id?: string; Type?: string; SeriesId?: string | null }) {
  if (item.Type === 'Episode') return item.SeriesId ?? undefined;
  if (item.Type === 'Movie' || item.Type === 'Series') return item.Id;
  return undefined;
}
