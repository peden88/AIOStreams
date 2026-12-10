import React from 'react';
import { useSession } from '@/lib/jellyfin/session';
import { storage } from '@/lib/storage';
import { createLive, useLive, type LiveWriter } from '@/lib/live-value';
import { parseSmartRows, type SmartRow } from './personalisation';

const stores = new Map<string, LiveWriter<SmartRow[]>>();
function profileStore(key: string) {
  let store = stores.get(key);
  if (!store) {
    store = createLive(parseSmartRows(storage.get<unknown>(key)));
    stores.set(key, store);
  }
  return store;
}
export function useSmartRows() {
  const { client, user } = useSession();
  const key = 'aiostreams-smart-rows:' + JSON.stringify([client.base, user.Id]);
  const store = React.useMemo(() => profileStore(key), [key]);
  const rows = useLive(store);
  const update = React.useCallback((fn: (rows: SmartRow[]) => SmartRow[]) => {
    const next = parseSmartRows(fn(store.get()));
    storage.set(key, next);
    store.set(next);
  }, [key, store]);
  return { rows, update };
}
