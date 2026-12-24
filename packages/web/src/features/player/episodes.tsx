import { useEpisodeMemory } from './episode-memory';
import { episodeWindow } from '@/lib/performance/browse';
import { useTvDrawer, useDrawerBody } from './tv-drawer';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import React from 'react';
import { LuLoaderCircle } from 'react-icons/lu';
import { Drawer } from '@aiostreams/ui/drawer';
import { Skeleton } from '@aiostreams/ui/skeleton';
import { cn } from '@aiostreams/ui/core/styling';
import { focusOn, keyboardFocus, navWait } from '@/lib/input';
import { unavailableKind } from '@/lib/format';
import { useVersionPicker } from '@/features/versions/version-picker';
import { useEpisodes, useSeasons } from '@/lib/jellyfin/queries';
import type { BaseItemDto } from '@/lib/jellyfin/types';
import {
  EpisodeThumb,
  episodeLine,
  episodeState,
  seasonEpisodeTitle,
} from '@/components/media/episodes';
import { SeasonPills } from '@/components/media/season-pills';

export function EpisodesSheet({
  item,
  open,
  loadingId,
  onPlay,
  onClose,
}: {
  item: BaseItemDto;
  open: boolean;
  loadingId: string | null;
  onPlay(episode: BaseItemDto): void;
  onClose(): void;
}) {
  const ready = useDrawerBody(open);
  const seriesId = item.SeriesId!;
  const seasons = useSeasons(seriesId, open);
  const [picked, setPicked] = React.useState<string>();
  const shownSeasons = seasons.data?.Items ?? [];
  const memory = useEpisodeMemory(item, open, shownSeasons);
  const seasonId = picked ?? memory.position?.season ?? item.SeasonId ?? shownSeasons[0]?.Id;
  const episodes = useEpisodes(seriesId, open ? seasonId : undefined);
  const list = React.useRef<HTMLDivElement>(null);
  const picker = useVersionPicker();

  const items = ready ? episodes.data?.Items ?? [] : [];
  const saved = memory.position;
  const target = saved && saved.season === seasonId &&
    items.some(e => e.Id === saved.episode && !unavailableKind(e)) ? saved.episode : item.Id;
  const initial = items.findIndex(e => e.Id === target);
  const playing = initial >= 0;
  const [anchor, setAnchor] = React.useState<number>();
  React.useLayoutEffect(() => { setAnchor(undefined); }, [seasonId, open, item.Id]);
  const { start, end } = episodeWindow(items.length, anchor ?? initial, memory.enabled);
  const windowed = end - start < items.length;
  // Include a reachable neighbour across any run of unavailable episodes.
  let first = start, after = end;
  while (first > 0 && unavailableKind(items[first])) first--;
  while (after < items.length && unavailableKind(items[after - 1])) after++;
  const step = 6.5; // 6.25 rem per row plus the 0.25 rem gap
  // After the dialog focuses its first button.
  React.useEffect(() => {
    if (!open || !playing) return;
    const timer = setTimeout(() => {
      const box = list.current;
      const row = box?.querySelector<HTMLElement>('[data-episode-start]');
      if (!box || !row) return;
      box.scrollTop = row.offsetTop - (box.clientHeight - row.offsetHeight) / 2;
      const at = keyboardFocus();
      if (at && box.closest('[role=dialog]')?.contains(at)) focusOn(row);
    });
    return () => clearTimeout(timer);
  }, [open, playing, seasonId, target]);

  useTvDrawer('episodes', open, () => { onClose(); setPicked(undefined); });
  return (
    <Drawer
      data-ui="dialog"
      data-name="episodes"
      dismissImmediately
      open={open}
      onOpenChange={(open) => {
        if (open) return;
        onClose();
        setPicked(undefined);
      }}
      title={t`Episodes`}
      headerClass="sr-only"
      side="right"
      size="md"
      contentClass="flex flex-col gap-0 overflow-hidden p-0"
      closeClass="end-2 top-[calc(0.75rem+env(safe-area-inset-top))]"
    >
      <div
        data-ui="player-episodes-header"
        className="space-y-3 pb-3 pt-[calc(0.75rem+env(safe-area-inset-top))]"
      >
        <div className="min-w-0 px-4 pe-12">
          <p className="text-xs font-semibold uppercase tracking-wider text-[--muted]">
            <Trans>Episodes</Trans>
          </p>
          <p className="truncate font-semibold">{item.SeriesName}</p>
        </div>
        {shownSeasons.length > 1 && (
          <div data-ui="player-episodes-seasons" className="px-4">
            <SeasonPills
              seasons={shownSeasons}
              selected={seasonId}
              onSelect={setPicked}
            />
          </div>
        )}
      </div>
      {!ready ? (
        <div className="min-h-20 flex-1" aria-busy="true" />
      ) : episodes.isLoading || !seasonId ? (
        <div
          ref={navWait}
          className="min-h-0 flex-1 space-y-1 overflow-hidden border-t border-white/5 p-2"
        >
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className="flex gap-3 p-2">
              <Skeleton className="aspect-video h-auto w-32 flex-none rounded-lg sm:w-36" />
              <div className="flex-1 space-y-2 pt-1">
                <Skeleton className="h-4 w-3/4 rounded" />
                <Skeleton className="h-3 w-1/3 rounded" />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div
          key={seasonId}
          ref={list}
          data-ui="player-episodes-list"
          style={windowed ? {
            paddingTop: `${0.5 + first * step}rem`,
            paddingBottom: `calc(${0.5 + (items.length - after) * step}rem + env(safe-area-inset-bottom))`,
            overflowAnchor: 'none',
          } : undefined}
          onScroll={windowed ? (event) => {
            const box = event.currentTarget;
            const size = parseFloat(getComputedStyle(document.documentElement).fontSize) * step;
            const middle = Math.floor((box.scrollTop + box.clientHeight / 2) / size);
            if (middle < start + 5 || middle >= end - 5) setAnchor(middle);
          } : undefined}
          data-nav-group
          className="relative min-h-0 flex-1 space-y-1 overflow-y-auto border-t border-white/5 p-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))]"
        >
          {episodes.isError && !items.length && (
            <p className="py-6 text-center text-sm text-[--muted]">
              <Trans>Could not load the episodes.</Trans>
            </p>
          )}
          {items.slice(first, after).map((episode, offset) => (
            <EpisodeRow
              key={episode.Id}
              episode={episode}
              start={episode.Id === target}
              windowed={windowed}
              onFocus={() => {
                memory.remember(seasonId, episode.Id);
                const index = first + offset;
                if (windowed && (index < start + 5 || index >= end - 5)) setAnchor(index);
              }}
              current={episode.Id === item.Id}
              loading={loadingId === episode.Id}
              onPick={() =>
                episode.Id === item.Id
                  ? onClose()
                  : picker.askIfUnaired([episode], () => onPlay(episode))
              }
            />
          ))}
        </div>
      )}
    </Drawer>
  );
}

function EpisodeRow({
  episode,
  start,
  windowed,
  onFocus,
  current,
  loading,
  onPick,
}: {
  episode: BaseItemDto;
  start: boolean;
  windowed: boolean;
  onFocus(): void;
  current: boolean;
  loading: boolean;
  onPick(): void;
}) {
  const unavailable = !!unavailableKind(episode);
  return (
    <button
      type="button"
      data-ui="player-episode"
      {...episodeState(episode)}
      data-current={current || undefined}
      data-episode-start={start || undefined}
      onFocus={onFocus}
      style={windowed ? { height: '6.25rem' } : undefined}
      data-focus="own"
      aria-current={current || undefined}
      disabled={unavailable}
      onClick={onPick}
      className={cn(
        'group/episode flex w-full items-start gap-3 rounded-xl p-2 text-start outline-none transition-colors hover:bg-white/5 focus-visible:bg-white/10 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[--ring] disabled:pointer-events-none [[data-tv]_&]:focus-visible:ring-[3px]',
        current && 'bg-white/10'
      )}
    >
      <EpisodeThumb
        episode={episode}
        playable={!unavailable && !current}
        watched={!!episode.UserData?.Played}
        className="w-32 flex-none rounded-lg sm:w-36"
        numberClass="text-2xl"
      />
      <div className="min-w-0 flex-1 py-0.5">
        <p
          data-ui="episode-title"
          className="line-clamp-2 text-sm font-semibold"
        >
          {seasonEpisodeTitle(episode)}
        </p>
        <p className="mt-1 truncate text-xs text-[--muted]">
          {current ? (
            <span className="font-medium text-white">
              <Trans>Playing</Trans>
            </span>
          ) : (
            episodeLine(episode)
          )}
        </p>
      </div>
      {loading && (
        <LuLoaderCircle className="mt-1 flex-none animate-spin text-lg" />
      )}
    </button>
  );
}
