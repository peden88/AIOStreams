import React from 'react';
import { useSession } from '@/lib/jellyfin/session';
import { storage } from '@/lib/storage';
import { useLive } from '@/lib/live-value';
import { profileData } from '@/lib/settings/profile-data';
import { parseSmartRows, type SmartRow } from './personalisation';

export const smartRowsKey=(base:string,user:string)=>'aiostreams-smart-rows:' + JSON.stringify([base,user]);
const profileStore = profileData(parseSmartRows);

export function useSmartRows() {
  const { client, user } = useSession();
  const key = smartRowsKey(client.base,user.Id!);
  const store = React.useMemo(() => profileStore(key), [key]);
  const rows = useLive(store);
  const update = React.useCallback((fn: (rows: SmartRow[]) => SmartRow[]) => {
    const next = parseSmartRows(fn(store.get()));
    storage.set(key, next);
    store.set(next);
    window.dispatchEvent(new Event('aiostreams-app-sync-profile-dirty'));
  }, [key, store]);
  return { rows, update };
}
