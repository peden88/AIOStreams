/** Track each vertical scroller independently. Horizontal movement and layout
 * passes with no vertical change keep the last direction. */
export class ScrollDirection {
  private previous?: number;
  private up = false;

  read(y: number) {
    if (this.previous !== undefined && y !== this.previous) this.up = y < this.previous;
    this.previous = y;
    return this.up;
  }
}

/** One read per element for the duration of a single read-only layout pass.
 * Different roots have different glide transforms, so never share between roots. */
export function readOnce<K, V>(read: (key: K) => V) {
  const entries = new Map<K, V>();
  return (key: K): V => {
    const old = entries.get(key);
    if (old !== undefined) return old;
    const result = read(key);
    entries.set(key, result);
    return result;
  };
}
