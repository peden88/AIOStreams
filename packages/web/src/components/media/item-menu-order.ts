/** Pure ordering policy. It never creates or invokes an action. */
export type TitleMenuContext = 'original' | 'pinned' | 'continue' | 'standard';

export function titleMenuContext({
  enabled, cardContext, onPage, itemType, pinned, resumeMs,
}: {
  enabled: boolean;
  cardContext?: 'standard' | 'continue';
  onPage?: boolean;
  itemType?: string | null;
  pinned: boolean;
  resumeMs: number;
}): TitleMenuContext {
  if (!enabled || !cardContext || onPage ||
      !['Movie', 'Episode', 'Series'].includes(itemType ?? '')) return 'original';
  if (pinned) return 'pinned';
  if (cardContext === 'continue' || resumeMs > 0) return 'continue';
  return 'standard';
}

/** Retain every existing action, preserving the relative order of the rest.
 * The existing 'play' opens the picker when the alternate is 'play-now'.
 * Never fall back from a missing pinned episode action to series watched.
 */
export function orderTitleMenu<T extends { id: string }>(
  entries: T[], context: TitleMenuContext, separator: T,
): T[] {
  if (context === 'original') return entries;
  const ids = new Set(entries.map(entry => entry.id));
  const priorities = context === 'pinned'
    ? ['pinned-mark-watched', 'pinned-version', 'open']
    : context === 'continue'
      ? ['watched', ids.has('choose-version') ? 'choose-version' :
          ids.has('play-now') ? 'play' : '', 'open']
      : ['watched', 'play', 'choose-version', 'open'];
  const first = priorities.flatMap(id => entries.filter(entry => entry.id === id));
  if (!first.length) return entries;
  const selected = new Set(first);
  const rest = entries.filter(entry => entry.id !== 'separator' && !selected.has(entry));
  return rest.length ? [...first, separator, ...rest] : first;
}
