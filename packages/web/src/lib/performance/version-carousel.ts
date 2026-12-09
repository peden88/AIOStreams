/** Keep exactly two complete cards in the viewport (or one for a single source).
 * A move inside the current window leaves the other card in place. */
export function versionCarouselStart(count: number, index: number, previous?: number): number {
  const end = Math.max(0, count - 2);
  const selected = Math.max(0, Math.min(count - 1, index));
  let start = Math.max(0, Math.min(end, previous ?? selected));
  if (selected < start) start = selected;
  if (selected > start + 1) start = selected - 1;
  return Math.max(0, Math.min(end, start));
}

export function versionCarouselIndex(
  sources: readonly { Id?: string | null }[], selected?: string | null,
  playing?: string | null, previous?: number
): number {
  if (!sources.length) return 0;
  const remembered = selected ? sources.findIndex(s => s.Id === selected) : -1;
  if (remembered >= 0) return remembered;
  if (previous !== undefined) return Math.max(0, Math.min(sources.length - 1, previous));
  const current = playing ? sources.findIndex(s => s.Id === playing) : -1;
  return Math.max(0, current);
}

export function versionCarouselStep(count: number, index: number, direction: number): number {
  return Math.max(0, Math.min(count - 1, index + Math.sign(direction)));
}
