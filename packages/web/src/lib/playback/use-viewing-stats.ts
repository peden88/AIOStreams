import React from 'react';
import { storage } from '@/lib/storage';
import { useSession } from '@/lib/jellyfin/session';
import { settings, useSetting } from '@/lib/settings';
import { currentHost } from '@/lib/hosts';
import { supportsVisualPolish } from '@/lib/performance/visual-polish';
import { addViewingTime, localDayKey, statsKey, type ViewingKind } from './viewing-stats';
/** Main player only. Pauses, waiting, errors, previews and long suspended
 * timer gaps are excluded; no network calls or per-frame React updates. */
export function useViewingStats(kind: ViewingKind | undefined, playing: boolean, itemId?: string | null) {
  const {client,user} = useSession();
  const [enabled] = useSetting(settings.experimental.localStatistics);
  const key = statsKey(client.base,user.Id!);
  React.useEffect(() => {
    if (!enabled || !kind || !playing || !itemId || !supportsVisualPolish(currentHost().name)) return;
    let last = performance.now();
    const tick = () => {
      const now = performance.now();
      const elapsed = now-last;
      last=now;
      if (elapsed <= 0 || elapsed > 15_000 || !settings.experimental.localStatistics.read()) return;
      storage.set(key, addViewingTime(storage.get<unknown>(key),localDayKey(new Date()),kind,elapsed));
    };
    const timer=setInterval(tick,5000);
    return () => {clearInterval(timer);tick();};
  },[enabled,kind,playing,itemId,key]);
}
