/** Bounded, one-shot cache of in-flight disk reads, not a second data store. */
export class StartupReads<T> {
  private entries = new Map<string, { until: number; value: Promise<T> }>();
  private readonly ttl: number;
  private readonly max: number;
  constructor(ttl = 10_000, max = 3) { this.ttl = ttl; this.max = max; }
  prime(keys: readonly string[], read: (key: string) => Promise<T>, now: number) {
    this.clear();
    for (const key of [...new Set(keys)].slice(0, this.max))
      this.entries.set(key, { until: now + this.ttl, value: read(key) });
  }
  take(key: string, now: number): Promise<T> | undefined {
    const entry = this.entries.get(key);
    this.entries.delete(key);
    return entry && now < entry.until ? entry.value : undefined;
  }
  clear() { this.entries.clear(); }
}
export function homeStartupKeys(base: string, userId: string) {
  return ['views', 'resume', 'next-up'].map(kind => ['jf', base, userId, kind]);
}
export function coreHomeQuery(key: readonly unknown[]) {
  return key[0] === 'jf' && key.length === 4 &&
    (key[3] === 'views' || key[3] === 'resume' || key[3] === 'next-up');
}
export function artworkReadRefused(blocked: number, read: number, blockedAt: number, now: number) {
  return read === 0 && blocked >= 8 && now - blockedAt < 120_000;
}

/** Both reads are already running. A successful network response can skip
 * a slow disk read. A failed response must leave offline fallback intact. */
export function initialHomeRead<T>(disk: Promise<T | null>, request: Promise<unknown>) {
  return Promise.race([disk, request.then(() => null, () => disk)]);
}
