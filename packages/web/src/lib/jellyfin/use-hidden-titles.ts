import React from 'react';
import { storage } from '@/lib/storage';
import { createLive, useLive, type LiveWriter } from '@/lib/live-value';
import { useSession } from './session';
import type { BaseItemDto } from './types';
import { hiddenIdentity, hiddenProfileKey, updateHiddenTitles } from './hidden-titles';

const stores = new Map<string, LiveWriter<BaseItemDto[]>>();
function profileStore(key: string) {
  let store = stores.get(key);
  if (!store) {
    const value = storage.get<unknown>(key);
    store = createLive(Array.isArray(value) ? value.filter(item => item && hiddenIdentity(item)) : []);
    stores.set(key, store);
  }
  return store;
}

/** Local profile preference; does not change favourites, progress or server metadata. */
export function useHiddenTitles() {
  const { client, user } = useSession();
  const key = hiddenProfileKey(client.base, user.Id!);
  const store = React.useMemo(() => profileStore(key), [key]);
  const hidden = useLive(store);
  const setHidden = React.useCallback((item: BaseItemDto, hide: boolean) => {
    const next = updateHiddenTitles(store.get(), item, hide);
    storage.set(key, next);
    store.set(next);
  }, [key, store]);
  return { hidden, setHidden };
}
