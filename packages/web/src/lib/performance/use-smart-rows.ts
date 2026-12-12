import React from 'react';
import { useSession } from '@/lib/jellyfin/session';
import { storage } from '@/lib/storage';
import { createLive, useLive, type LiveWriter } from '@/lib/live-value';
import { parseSmartRows, type SmartRow } from './personalisation';

export const smartRowsKey=(base:string,user:string)=>'aiostreams-smart-rows:' + JSON.stringify([base,user]);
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
  const key = smartRowsKey(client.base,user.Id!);
  const store = React.useMemo(() => profileStore(key), [key]);
  const rows = useLive(store);
  React.useEffect(()=>{const reload=(event:Event)=>{if((event as CustomEvent).detail===key)store.set(parseSmartRows(storage.get<unknown>(key)));};store.set(parseSmartRows(storage.get<unknown>(key)));window.addEventListener('aiostreams-app-sync-profile-data',reload);return()=>window.removeEventListener('aiostreams-app-sync-profile-data',reload);},[key,store]);
  const update = React.useCallback((fn: (rows: SmartRow[]) => SmartRow[]) => {
    const next = parseSmartRows(fn(store.get()));
    storage.set(key, next);
    store.set(next);
    window.dispatchEvent(new Event('aiostreams-app-sync-profile-dirty'));
  }, [key, store]);
  return { rows, update };
}
