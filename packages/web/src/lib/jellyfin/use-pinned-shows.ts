import React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSession } from './session';
import { storage } from '@/lib/storage';
import { useLive } from '@/lib/live-value';
import { profileData } from '@/lib/settings/profile-data';
import type { BaseItemDto } from './types';
import { enrichPinnedShows, pinnedProfileKey, readPinnedShows, updatePinnedShows } from './pinned-shows';
import { loadReleaseSchedules } from './use-release-offsets';
import type { ReleaseSchedule } from './release-offsets';

const profileStore = profileData(readPinnedShows);

export function usePinnedShows() {
  const { client, user } = useSession();
  const key = pinnedProfileKey(client.base, user.Id!);
  const store = React.useMemo(() => profileStore(key), [key]);
  const pins = useLive(store);
  const update = React.useCallback((fn: (pins: BaseItemDto[]) => BaseItemDto[]) => {
    const next = fn(store.get());
    if (next === store.get()) return;
    storage.set(key, next);
    store.set(next);
    window.dispatchEvent(new Event('aiostreams-app-sync-profile-dirty'));
  }, [key, store]);
  const setPinned = React.useCallback((item: BaseItemDto, pinned: boolean) =>
    update(pins => updatePinnedShows(pins, item, pinned)), [update]);
  return { pins, setPinned, update };
}

/** Same raw schedule query keys as the offset feature, bounded to three
 * concurrent title lookups. Watch-state invalidation refreshes this shelf. */
export function usePinnedSchedules(shown: boolean) {
  const { pins, update } = usePinnedShows();
  const { client, user } = useSession();
  const query = useQueryClient();
  const result = useQuery({
    queryKey: ['jf', client.base, user.Id, 'pinned-schedules', pins.map(pin => pin.Id).sort()],
    enabled: shown && pins.length > 0,
    staleTime: 60_000,
    // Pinning one more title should not blank the existing badges. Only reuse
    // raw schedules from the current server/profile, never another profile.
    placeholderData: () => pins.flatMap(series => {
      const cached = query.getQueryData<Pick<ReleaseSchedule, 'series' | 'episodes'>>(
        ['jf', client.base, user.Id, 'release-schedule', series.Id]);
      return cached ? [{ offset: { series, days: 0 }, ...cached }] : [];
    }),
    refetchInterval: shown ? 5 * 60_000 : false,
    refetchIntervalInBackground: false,
    queryFn: () => loadReleaseSchedules(query, client, user.Id!, pins.map(series => ({ series, days: 0 })), false),
  });
  // Enrich old fallback snapshots only from successful lookups. No server write.
  React.useEffect(() => {
    if (result.data && !result.isPlaceholderData) update(current => enrichPinnedShows(current, result.data!));
  }, [result.data, result.isPlaceholderData, update]);
  return { pins, schedules: result.data, loading: result.isFetching };
}
