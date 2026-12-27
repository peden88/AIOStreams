import type { PlaybackInfoResponse } from '../jellyfin/types';

interface Lookup {
  result: Promise<PlaybackInfoResponse>;
  controller: AbortController;
  owners: number;
  claimed: boolean;
  timer?: ReturnType<typeof setTimeout>;
}

// Only title-page speculation owns an abort controller. A mounted picker or an
// imperative fetchQuery takes ownership before its previous screen goes away.
const pools = new WeakMap<object, Map<string, Lookup>>();

export function claimVersions(client: object, key: readonly unknown[]) {
  const lookup = pools.get(client)?.get(JSON.stringify(key));
  if (!lookup) return;
  lookup.claimed = true;
  clearTimeout(lookup.timer);
  return lookup.result;
}

export function warmVersions(
  client: object, key: readonly unknown[],
  load: (signal: AbortSignal) => Promise<PlaybackInfoResponse>,
  save: (value: PlaybackInfoResponse) => void
) {
  const id = JSON.stringify(key);
  const pool = pools.get(client) ?? new Map<string, Lookup>();
  pools.set(client, pool);
  const create = (): Lookup => {
    const controller = new AbortController();
    const result = load(controller.signal);
    const entry: Lookup = { result, controller, owners: 0, claimed: false };
    pool.set(id, entry);
    const finish = () => {
      clearTimeout(entry.timer);
      if (pool.get(id) === entry) pool.delete(id);
    };
    void result.then(value => {
      finish();
      if (!entry.claimed && !controller.signal.aborted && entry.owners) save(value);
    }, finish).catch(() => {});
    return entry;
  };
  const entry = pool.get(id) ?? create();
  clearTimeout(entry.timer);
  entry.owners++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--entry.owners || entry.claimed || pool.get(id) !== entry) return;
    // Let a route change, a focus bounce or a StrictMode remount claim it.
    entry.timer = setTimeout(() => {
      if (entry.owners || entry.claimed || pool.get(id) !== entry) return;
      pool.delete(id);
      entry.controller.abort();
    }, 200);
  };
}
