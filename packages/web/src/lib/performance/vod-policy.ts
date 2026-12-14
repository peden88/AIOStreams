/** Move one lower bandwidth standby forward, retaining provider order for ties
 * and all unscored candidates. The user's selected version always starts first. */
export function standbyOrder<T extends { Bitrate?: number | null }>(
  selected: T, alternatives: T[]
): T[] {
  const rate = selected.Bitrate;
  if (!rate || rate <= 0 || alternatives.length < 2) return alternatives;
  const index = alternatives.findIndex(({ Bitrate }) =>
    !!Bitrate && Bitrate > 0 && Bitrate <= rate * 0.75
  );
  if (index <= 0) return alternatives;
  return [alternatives[index], ...alternatives.slice(0,index), ...alternatives.slice(index+1)];
}

export const tvCacheSizes = [0, 250_000_000, 500_000_000, 1_000_000_000] as const;
export function tvCacheLimit(value: number) {
  return tvCacheSizes.find(size => size === value) ?? 0;
}
