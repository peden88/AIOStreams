import React from 'react';
import { settings } from '@/lib/settings';
import { useTvOption } from '@/lib/performance/tv-visuals';
import type { BaseItemDto } from '@/lib/jellyfin/types';

interface Position { playing: string; season: string; episode: string }

/** Scoped to one mounted player. A remembered position never replaces the
 * playing marker, progress, or any of the episode data. */
export function useEpisodeMemory(item: BaseItemDto, open: boolean, seasons: BaseItemDto[]) {
  const enabled = useTvOption(settings.performance.fastSeasons);
  const last = React.useRef<Position | undefined>(undefined);
  const [saved, setSaved] = React.useState<Position>();
  React.useLayoutEffect(() => {
    if (!enabled || last.current?.playing !== item.Id) {
      last.current = undefined;
      setSaved(undefined);
    } else if (!open) setSaved(last.current);
  }, [enabled, open, item.Id]);
  const position = enabled && saved && saved.playing === item.Id &&
    (!seasons.length || seasons.some(s => s.Id === saved.season)) ? saved : undefined;
  return {
    enabled, position,
    remember(season: string | undefined, episode: string | undefined) {
      if (enabled && item.Id && episode && season)
        last.current = { playing: item.Id, season, episode };
    },
    reset() { last.current = undefined; setSaved(undefined); },
  };
}
