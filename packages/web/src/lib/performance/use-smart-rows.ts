import React from 'react';
import { useLive } from '@/lib/live-value';
import { useSession } from '@/lib/jellyfin/session';
import { storage } from '@/lib/storage';
import { profileData } from '@/lib/settings/profile-data';
import { parseSmartRows, smartRowsKey, type SmartRow } from './personalisation';
import { libraryKey, readPersonalLists, readFollowedSeries, readLibraryStatuses } from './personal-library';

const storeFor = profileData(parseSmartRows);
const listsFor = profileData(readPersonalLists);
const followedFor = profileData(readFollowedSeries);
const statusesFor = profileData(readLibraryStatuses);

export function useSmartRows() {
  const { client, user } = useSession();
  const key = smartRowsKey(client.base, user.Id!);
  const store = React.useMemo(() => storeFor(key), [key]);
  const rows = useLive(store);
  const update = React.useCallback((change: (rows: SmartRow[]) => SmartRow[]) => {
    const next = parseSmartRows(change(store.get()));
    if (JSON.stringify(next) === JSON.stringify(store.get())) return;
    storage.set(key, next);
    store.set(next);
    window.dispatchEvent(new Event('aiostreams-app-sync-profile-dirty'));
  }, [key, store]);
  return { rows, update };
}

/** Legacy personal-library sources remain usable after the renderer migration. */
export function useSmartLibrary() {
  const { client, user } = useSession();
  const lists = useLive(listsFor(libraryKey(client.base, user.Id!, 'lists')));
  const followed = useLive(followedFor(libraryKey(client.base, user.Id!, 'followed')));
  const statuses = useLive(statusesFor(libraryKey(client.base, user.Id!, 'statuses')));
  return { lists, followed, statuses };
}
