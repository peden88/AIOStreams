import type { LiveWriter } from '../live-value';
import { storage } from '../storage.ts';

/** Cards and shelves share one snapshot and one sync listener per profile.
 * Re-read when an unused profile is opened again, including after a restore. */
export function profileData<T>(
  parse: (raw: unknown) => T,
  events: EventTarget = window,
  read: (key: string) => unknown = storage.get
) {
  const stores = new Map<string, LiveWriter<T>>();
  return (key: string, onSync?: () => void): LiveWriter<T> => {
    const existing = stores.get(key);
    if (existing) return existing;
    const listeners = new Set<() => void>();
    let snapshot: { value: T } | undefined;
    const load = () => parse(read(key));
    const receive = (event: Event) => {
      if ((event as CustomEvent).detail !== key) return;
      const next = load();
      if (snapshot && JSON.stringify(next) === JSON.stringify(snapshot.value)) return;
      store.set(next);
      onSync?.();
    };
    const store: LiveWriter<T> = {
      get: () => (snapshot ??= { value: load() }).value,
      set(value) {
        if (Object.is(snapshot?.value, value)) return;
        snapshot = { value };
        listeners.forEach(notify => notify());
      },
      subscribe(notify) {
        if (!listeners.size) events.addEventListener('aiostreams-app-sync-profile-data', receive);
        listeners.add(notify);
        return () => {
          listeners.delete(notify);
          if (listeners.size) return;
          events.removeEventListener('aiostreams-app-sync-profile-data', receive);
          snapshot = undefined;
        };
      },
    };
    stores.set(key, store);
    return store;
  };
}
