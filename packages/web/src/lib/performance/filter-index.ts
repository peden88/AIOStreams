/** React Query structurally shares unchanged objects between refreshes. */
export function memoByIdentity<T extends object, V>(read: (input: T) => V) {
  const values = new WeakMap<T, V>();
  return (input: T) => {
    if (!values.has(input)) values.set(input, read(input));
    return values.get(input)!;
  };
}

export function matchIndex<S, V>(
  sources: S[], test: ((text: V) => boolean) | null,
  texts: ReadonlyMap<S, V>, keep: boolean
) {
  const matches: S[] | undefined = keep ? [] : undefined;
  let count = 0;
  if (test) for (const source of sources) {
    if (!test(texts.get(source)!)) continue;
    count++;
    matches?.push(source);
  }
  return { matches, count };
}
