import React from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { usePlaybackInfoOptions } from '@/lib/jellyfin/playback-info';
import { useShowOptions } from '@/lib/jellyfin/queries';
import type { BaseItemDto } from '@/lib/jellyfin/types';
import { playableSources } from '@/lib/playback/sources';
import { preparedVersion } from '@/lib/performance/prepared-versions';
import { artworkConstrained } from '@/lib/performance/tv-budgets';
import { playbackNow, titleOf } from '@/lib/playback/session';
import { settings, useSetting } from '@/lib/settings';

/** Only mounted during steady local VOD playback. Foreground menus always
 * remain free to open immediately and share the regular episode queries. */
export function PrepareMenus({ item, episodes, versions }: {
  item: BaseItemDto; episodes: boolean; versions: boolean;
}) {
  const query = useQueryClient();
  const options = usePlaybackInfoOptions();
  const [indexed] = useSetting(settings.performance.filterIndex);
  const show = useShowOptions();
  const latest = React.useRef({ show, options });
  React.useLayoutEffect(() => { latest.current = { show, options }; });
  const { Id: id, SeriesId: series, SeasonId: season } = item;
  React.useEffect(() => {
    if (!id) return;
    let stopped = false;
    let batch: ReturnType<typeof setTimeout> | undefined;
    const ready = () => !stopped && !document.hidden && !artworkConstrained() && titleOf(playbackNow())?.itemId === id;
    const timer = setTimeout(async () => {
      if (!ready()) return;
      const { options, show } = latest.current;
      if (versions && indexed) {
        // Read only. Never fetch PlaybackInfo, resolve a URL or run a search.
        const info = query.getQueryData(options(id).queryKey);
        const sources = playableSources(info).slice(0, 160);
        let at = 0;
        const next = () => {
          if (!ready()) return;
          const end = Math.min(at + 8, sources.length);
          while (at < end) preparedVersion(sources[at++]);
          if (at < sources.length) batch = setTimeout(next, 32);
        };
        next();
      }
      if (!episodes || !series || !season || !ready()) return;
      const policy = { retry: false, staleTime: 30_000 } as const;
      await query.prefetchQuery({ ...show.episodes(series, season), ...policy });
      if (ready()) await query.prefetchQuery({ ...show.seasons(series), ...policy });
    }, 20_000);
    return () => { stopped = true; clearTimeout(timer); clearTimeout(batch); };
  }, [id, series, season, episodes, versions, indexed, query]);
  return null;
}
