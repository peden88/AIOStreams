/** Settings navigation is independent of the global geometry search. */
export function settingsStep<T>(items: readonly T[], current: T, direction: -1 | 1): T | undefined {
  const at = items.indexOf(current);
  return at < 0 ? undefined : items[at + direction];
}

/** Active pane first, then recently used panes. Never exceed the memory budget. */
export function settingsPaneCache(
  active: string, recent: readonly string[], available: readonly string[], limit: number
): string[] {
  const allowed = new Set(available);
  return [...new Set([active, ...recent])].filter(id => allowed.has(id)).slice(0, Math.max(1, limit));
}

/** A pending Right/Select belongs only to the exact category that requested it. */
export function settingsEntryMatches(
  requested: string | null, selected: string, shown: string, focusedCategory: string | undefined
): boolean {
  return requested !== null && requested === selected && requested === shown && requested === focusedCategory;
}
