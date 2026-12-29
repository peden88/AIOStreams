import React from 'react';
import { useSession } from '@/lib/jellyfin/session';
import { storage } from '@/lib/storage';
import { createLive, useLive } from '@/lib/live-value';

type Recent = { playlist: string; movie: string };
const changes = createLive(0);

// Only the most recently started collection needs an entries request on Home.
// The server remains authoritative for individual watched flags and positions.
function useRecentKey() {
  const { client, user } = useSession();
  return 'aios-movie-collection:' + JSON.stringify([client.base, user.Id]);
}

export function useRecentCollection() {
  const key = useRecentKey();
  const revision = useLive(changes);
  return React.useMemo(() => storage.get<Recent>(key), [key, revision]);
}

export function useRememberCollection(playlist?: string, movie?: string) {
  const key = useRecentKey();
  React.useEffect(() => {
    if (!playlist || !movie) return;
    storage.set(key, { playlist, movie });
    changes.set(changes.get() + 1);
  }, [key, playlist, movie]);
}
