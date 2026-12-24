import React from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useItemOptions, useShowOptions, openingSeason } from '@/lib/jellyfin/queries';
import { useSession } from '@/lib/jellyfin/session';
import type { BaseItemDto } from '@/lib/jellyfin/types';
import { backdropUrl } from '@/lib/artwork/urls';
import { settings } from '@/lib/settings';
import { usePageShown } from '@/lib/page-shown';
import { background } from '@/lib/performance';
import { useTvOption } from './tv-visuals';
import { playbackNow } from '@/lib/playback/session';
import { detailTarget, neighbours } from './browse';
import { artworkConstrained } from './tv-budgets';
import { beginRender, recordRendered } from './capture';

const speculative = { staleTime: 60_000, retry: false } as const;
const browsing = () => !artworkConstrained() && !document.hidden && !playbackNow() && !document.documentElement.classList.contains('playing');

export const HomePrediction = React.createContext<{
  focus(item: BaseItemDto, card: HTMLElement): void;
  leave(): void;
} | null>(null);

// The same scoped keys serve the real page. Never cancel a request it may
// already be using. Leaving focus drops queued work and stops the next step.
export function useHomePrediction(shown: boolean) {
  const enabled = useTvOption(settings.performance.predictDetails);
  const query = useQueryClient();
  const itemOptions = useItemOptions();
  const show = useShowOptions();
  const { client, user } = useSession();
  const options = React.useRef({ itemOptions, show });
  React.useLayoutEffect(() => { options.current = { itemOptions, show }; });
  const predictor = React.useMemo(() => {
    if (!shown || !enabled) return null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let owner: AbortController | undefined;
    function leave() {
      clearTimeout(timer);
      owner?.abort();
      owner = undefined;
    }
    function focus(cardItem: BaseItemDto, card: HTMLElement) {
      leave();
      const id = detailTarget(cardItem);
      if (!id) return;
      timer = setTimeout(() => {
        owner = new AbortController();
        const signal = owner.signal;
        const current = () => !signal.aborted && browsing() && card.isConnected &&
          !card.closest('[inert]') && card.contains(document.activeElement);
        if (!current()) return;
        const { itemOptions, show } = options.current;
        const details = itemOptions(id);
        void background.enqueue(JSON.stringify(details.queryKey), 1, signal, async () => {
          if (!current()) return;
          const item = await query.fetchQuery({ ...details, ...speculative });
          if (!current()) return;
          // The follow hero already loads this exact size. A low priority
          // browser cache request also covers rotating heroes.
          const src = backdropUrl(client, item, { maxWidth: 1920 });
          if (src) {
            const image = new Image();
            image.fetchPriority = 'low';
            image.src = src;
          }
          if (item.Type !== 'Series') return;
          const seasons = await query.fetchQuery({ ...show.seasons(id), ...speculative });
          if (!current()) return;
          const season = cardItem.SeasonId ?? openingSeason(seasons.Items ?? [])?.Id;
          if (season) await query.prefetchQuery({ ...show.episodes(id, season), ...speculative });
          if (current()) await query.prefetchQuery({ ...show.nextUp(id), ...speculative });
        });
      }, 400);
    }
    return { focus, leave };
  }, [enabled, shown, client, user.Id, query]);
  React.useLayoutEffect(() => () => predictor?.leave(), [predictor]);
  return predictor;
}

export function useSeasonAhead(seriesId: string, seasons: BaseItemDto[], seasonId: string | undefined,
  loaded: boolean, updatedAt: number) {
  const enabled = useTvOption(settings.performance.fastSeasons);
  const shown = usePageShown();
  const query = useQueryClient();
  const show = useShowOptions();
  const latest = React.useRef(show);
  React.useLayoutEffect(() => { latest.current = show; });
  React.useLayoutEffect(() => {
    if (shown && seasonId) beginRender('episodes');
  }, [shown, seasonId, seriesId]);
  React.useLayoutEffect(() => {
    if (shown && seasonId && loaded) recordRendered('episodes', updatedAt);
  }, [shown, seriesId, seasonId, loaded, updatedAt]);
  React.useEffect(() => {
    if (!shown || !enabled || !loaded || !seasonId) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      for (const id of neighbours(seasons, seasonId)) {
        const { signal } = controller;
        if (signal.aborted || !browsing()) break;
        const options = latest.current.episodes(seriesId, id);
        await background.enqueue(JSON.stringify(options.queryKey), 4, signal, async () => {
          if (!signal.aborted && browsing()) await query.prefetchQuery({ ...options, ...speculative });
        });
      }
    }, 650);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [shown, enabled, loaded, seasonId, seasons, seriesId, query]);
}
