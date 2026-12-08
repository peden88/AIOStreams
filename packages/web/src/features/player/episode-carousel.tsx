import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import React from 'react';
import { LuLoaderCircle, LuPlay } from 'react-icons/lu';
import { Drawer } from '@aiostreams/ui/drawer';
import { cn } from '@aiostreams/ui/core/styling';
import { EpisodeThumb, episodeLine, episodeState, seasonEpisodeTitle } from '@/components/media/episodes';
import { MediaRow } from '@/components/media/media-row';
import { SeasonPills } from '@/components/media/season-pills';
import { useVersionPicker } from '@/features/versions/version-picker';
import { untilLabel } from '@/lib/format';
import { focusDialog, focusOn, navWait, useAction, useDialogStart, useRestoreFocus } from '@/lib/input';
import { usePlayhead, type Playhead } from '@/lib/playback/playhead';
import { createLive, useLive, type Live } from '@/lib/live-value';
import { useEpisodes, useSeasons } from '@/lib/jellyfin/queries';
import type { BaseItemDto } from '@/lib/jellyfin/types';
import { episodeCarouselChoice, episodeCarouselPreview, episodeStartIndex, futureEpisodeDate } from '@/lib/performance/episode-carousel';

// Uniform slide widths let the existing row renderer window long seasons and
// scroll on the compositor. Reserve space for the synopsis within the lower
// half rather than making the entire overlay taller on short displays.
const EPISODE_WIDTH = 'basis-[clamp(6rem,28vw,22rem)] max-w-[max(6rem,calc((50vh_-_var(--episode-chrome,10rem))*16/9+1rem))]';

export function EpisodeCarouselSheet({
  item,
  open,
  loadingId,
  playhead,
  durationMs,
  onPlay,
  onClose,
}: {
  item: BaseItemDto;
  open: boolean;
  loadingId: string | null;
  playhead: Playhead;
  durationMs: number;
  onPlay(episode: BaseItemDto): void;
  onClose(): void;
}) {
  const seriesId = item.SeriesId!;
  const seasons = useSeasons(seriesId, open);
  const [picked, setPicked] = React.useState<string>();
  // Focus changes redraw only the synopsis, never the entire windowed row.
  const [highlighted] = React.useState(() => createLive<string | undefined>(undefined));
  const seasonId = picked ?? item.SeasonId ?? seasons.data?.Items?.[0]?.Id;
  const episodes = useEpisodes(seriesId, open ? seasonId : undefined);
  const list = React.useRef<HTMLDivElement>(null);
  const seasonSelector = React.useRef<HTMLDivElement>(null);
  const lastCard = React.useRef<HTMLElement | null>(null);
  const restoreFocus = useRestoreFocus(open);
  const picker = useVersionPicker();
  const items = episodes.data?.Items ?? [];
  const shownSeasons = seasons.data?.Items ?? [];
  const startIndex = episodeStartIndex(items, item.Id);
  const waiting = episodes.isLoading || (!seasonId && seasons.isLoading);

  const close = () => {
    highlighted.set(undefined);
    setPicked(undefined);
    onClose();
  };

  // The dialog holds focus while loading; start at the playing card as soon
  // as it mounts, unless the viewer has already navigated to another control.
  useDialogStart(list, open && !waiting);
  useAction('nav.up', () => {
    if (!list.current?.contains(document.activeElement)) return false;
    const selected = seasonSelector.current?.querySelector<HTMLElement>('[aria-selected=true]');
    if (!selected) return false;
    focusOn(selected);
    return true;
  }, open);
  useAction('nav.down', () => {
    if (!seasonSelector.current?.contains(document.activeElement)) return false;
    const box = list.current;
    const target = box?.contains(lastCard.current)
      ? lastCard.current
      : box?.querySelector<HTMLElement>('[data-nav-start]');
    if (!target) return false;
    focusOn(target);
    return true;
  }, open);

  return (
    <Drawer
      data-ui="dialog"
      data-name="episodes"
      data-episode-carousel
      open={open}
      onOpenChange={value => { if (!value) close(); }}
      onOpenAutoFocus={focusDialog}
      onCloseAutoFocus={restoreFocus}
      title={t`Episodes`}
      headerClass="sr-only"
      side="bottom"
      size="md"
      overlayClass="!bg-transparent"
      contentClass="!m-0 !w-full !max-w-none !rounded-none !border-0 !shadow-none !bg-transparent h-[50vh] supports-[height:100dvh]:h-[50dvh] flex flex-col gap-0 overflow-hidden bg-gradient-to-t from-black via-black/90 to-black/60 p-0 text-white"
      closeClass="end-2 top-2"
    >
      <div data-ui="player-episodes-header" className="flex min-h-0 flex-none items-center justify-between gap-3 px-4 pe-12 pt-2">
        <p className="min-w-0 truncate text-lg font-semibold">{item.SeriesName ?? t`Episodes`}</p>
        {shownSeasons.length > 1 && (
          <div ref={seasonSelector} data-ui="player-episodes-seasons" className="min-w-0 max-w-[55%]">
            <SeasonPills
              seasons={shownSeasons}
              selected={seasonId}
              onSelect={id => {
                if (id === seasonId) return;
                highlighted.set(undefined);
                setPicked(id);
              }}
            />
          </div>
        )}
      </div>
      <div
        ref={list}
        data-ui="vod-episode-carousel"
        onFocusCapture={event => {
          const card = event.target.closest<HTMLElement>('[data-ui=player-episode]');
          if (card) lastCard.current = card;
        }}
        className="min-h-0 flex-none overflow-hidden ps-4 pe-4 lg:pe-10 [@media(pointer:fine)]:[--episode-chrome:12rem] [[data-tv]_&]:[--episode-chrome:10rem] [@media(max-height:500px)]:[--episode-chrome:10rem] [@media(max-height:500px)]:[&_[data-ui=media-row-nav]]:hidden"
      >
        {waiting ? (
          <div ref={navWait}>
            <MediaRow shape="wide" itemClass={EPISODE_WIDTH} loading />
          </div>
        ) : items.length ? (
          <MediaRow
            key={seasonId}
            shape="wide"
            itemClass={EPISODE_WIDTH}
            startIndex={startIndex}
            stableCards
          >
            {items.map((episode, index) => (
              <EpisodeCard
                key={episode.Id}
                episode={episode}
                current={episode.Id === item.Id}
                start={index === startIndex}
                playhead={playhead}
                durationMs={durationMs}
                loading={loadingId === episode.Id}
                onHighlight={() => highlighted.set(episode.Id)}
                onPick={() => {
                  switch (episodeCarouselChoice(episode, item.Id)) {
                    case 'close': close(); break;
                    case 'play':
                      if (!loadingId) picker.askIfUnaired([episode], () => onPlay(episode));
                      break;
                  }
                }}
              />
            ))}
          </MediaRow>
        ) : (
          <p className="py-4 text-center text-sm text-white/70">
            {episodes.isError || seasons.isError
              ? <Trans>Could not load the episodes.</Trans>
              : <Trans>No episodes available.</Trans>}
          </p>
        )}
      </div>
      {!waiting && !!items.length && (
        <EpisodeSynopsis episodes={items} playing={item} highlighted={highlighted} />
      )}
    </Drawer>
  );
}

/** The title and overview of the card being browsed, using the metadata already
 * returned with the season. No extra per-focus requests or layout observers. */
function EpisodeSynopsis({
  episodes, playing, highlighted,
}: {
  episodes: BaseItemDto[];
  playing: BaseItemDto;
  highlighted: Live<string | undefined>;
}) {
  const id = useLive(highlighted);
  const preview = episodeCarouselPreview(episodes, playing, id);
  if (!preview) return null;
  return (
    <div
      data-ui="player-episode-synopsis"
      className="min-h-0 flex-1 overflow-hidden px-4 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] [@media(max-height:500px)]:pt-1 [@media(max-height:500px)]:pb-[max(0.25rem,env(safe-area-inset-bottom))]"
    >
      <p className="line-clamp-2 whitespace-pre-line text-sm leading-snug text-white/90 [@media(min-height:640px)]:line-clamp-3 [@media(min-height:640px)]:text-base [@media(max-height:400px)]:text-xs">
        <span className="font-semibold text-white">{seasonEpisodeTitle(preview.episode)}</span>
        {' — '}
        {preview.synopsis ?? <Trans>No synopsis available.</Trans>}
      </p>
    </div>
  );
}

function EpisodeCard({
  episode,
  current,
  start,
  playhead,
  durationMs,
  loading,
  onHighlight,
  onPick,
}: {
  episode: BaseItemDto;
  current: boolean;
  start: boolean;
  playhead: Playhead;
  durationMs: number;
  loading: boolean;
  onHighlight(): void;
  onPick(): void;
}) {
  const unavailable = !episode.Id || episode.LocationType === 'Virtual';
  const future = futureEpisodeDate(episode);
  // Only the playing card subscribes, in whole percentages, not the row.
  const progress = usePlayhead(playhead, head =>
    current && durationMs > 0 ? Math.floor(100 * head.positionMs / durationMs) : undefined,
    current
  );
  return (
    <button
      type="button"
      data-ui="player-episode"
      {...episodeState(episode)}
      data-current={current || undefined}
      data-nav-start={start || undefined}
      data-focus="own"
      aria-current={current || undefined}
      aria-disabled={unavailable || undefined}
      aria-busy={loading || undefined}
      onFocus={onHighlight}
      onPointerEnter={event => { if (event.pointerType === 'mouse') onHighlight(); }}
      onClick={onPick}
      className={cn(
        'group/episode block w-full min-w-0 rounded-xl text-start outline-none focus-visible:ring-2 focus-visible:ring-white [[data-tv]_&]:focus-visible:ring-[3px] transition-colors hover:bg-white/10',
        ' [&_[data-ui=progress-bar-fill]]:bg-green-500 [&_[data-ui=watched-badge]]:bg-green-600',
        current && 'ring-2 ring-green-500'
      )}
    >
      <div className="relative">
        <EpisodeThumb
          episode={episode}
          playable={!unavailable && !current}
          watched={!!episode.UserData?.Played}
          progressPercent={progress}
          foregroundArtwork
          className="w-full rounded-lg"
          numberClass="text-2xl sm:text-4xl"
        />
        {current && (
          <span className="absolute bottom-2 start-1.5 flex items-center gap-1 rounded bg-black/80 px-1.5 py-0.5 text-xs font-semibold">
            <LuPlay className="text-green-400" />
            <Trans>Now playing</Trans>
          </span>
        )}
        {!current && future && (
          <span className="absolute bottom-2 start-1.5 rounded bg-black/80 px-1.5 py-0.5 text-xs font-semibold">
            {untilLabel(future)}
          </span>
        )}
        {loading && (
          <div className="absolute inset-0 grid place-items-center rounded-lg bg-black/60">
            <LuLoaderCircle className="animate-spin text-2xl" />
          </div>
        )}
      </div>
      <p data-ui="episode-title" className="mt-1 truncate text-sm font-semibold px-0.5">
        {seasonEpisodeTitle(episode)}
      </p>
      <p className="truncate text-xs text-white/70 px-0.5">
        {episodeLine(episode) || '\u00a0'}
      </p>
    </button>
  );
}
