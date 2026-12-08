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
// 35% overlay rather than clipping the footer on short displays.
const EPISODE_WIDTH = 'basis-[clamp(4.2rem,19.6vw,15.4rem)] max-w-[max(4.2rem,calc((var(--episode-height,35vh)_-_var(--episode-chrome,7.5rem))*16/9+0.7rem))] ps-[0.7rem]';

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
      contentClass="!m-0 !w-full !max-w-none !rounded-none !border-0 !shadow-none !bg-transparent [--episode-height:35vh] supports-[height:100dvh]:[--episode-height:35dvh] h-[var(--episode-height)] flex flex-col gap-0 overflow-hidden bg-gradient-to-t from-black via-black to-black/70 p-0 text-white"
      closeClass="end-2 top-1 [&_svg]:size-4"
    >
      <div data-ui="player-episodes-header" className="flex min-h-0 flex-none items-center justify-between gap-2 px-4 pe-10 pt-1.5">
        <p className="min-w-0 truncate text-sm font-semibold">{item.SeriesName ?? t`Episodes`}</p>
        {shownSeasons.length > 1 && (
          <div ref={seasonSelector} data-ui="player-episodes-seasons" className="min-w-0 max-w-[55%] [&_[data-ui=season-pill]]:h-6 [&_[data-ui=season-pill]]:px-2 [&_[data-ui=season-pill]]:text-xs [&_.UI-Carousel__chevronIcon]:size-4 [&_.UI-Carousel__root>button]:size-6">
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
        className="min-h-0 flex-none overflow-hidden ps-4 pe-4 lg:pe-10 [&_.UI-Carousel__innerContent]:mt-2 [&_.UI-Carousel__innerContent]:-ms-[0.7rem] [&_[data-ui=media-row-nav]_button]:size-6 [&_[data-ui=media-row-nav]_svg]:size-4 [@media(pointer:fine)]:[--episode-chrome:9.5rem] [[data-tv]_&]:[--episode-chrome:7.5rem] [@media(max-height:500px)]:[--episode-chrome:7.5rem] [@media(max-height:500px)]:[&_[data-ui=media-row-nav]]:hidden"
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
          <p className="py-2 text-center text-xs text-white/70">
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
      className="min-h-0 flex-1 overflow-hidden px-4 pt-1.5 pb-[max(0.25rem,env(safe-area-inset-bottom))] [@media(max-height:500px)]:pt-1"
    >
      <p className="line-clamp-2 whitespace-pre-line text-xs leading-snug text-white/90 [@media(min-height:640px)]:line-clamp-3 [@media(max-height:400px)]:line-clamp-1 [@media(max-height:400px)]:text-[0.65rem]">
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
        'group/episode block w-full min-w-0 rounded-lg text-start outline-none focus-visible:ring-2 focus-visible:ring-white [[data-tv]_&]:focus-visible:ring-[3px] transition-colors hover:bg-white/10',
        '[&_[data-ui=progress-bar]]:h-[3px] [&_[data-ui=progress-bar-fill]]:bg-green-500 [&_[data-ui=watched-badge]]:size-4 [&_[data-ui=watched-badge]]:end-1 [&_[data-ui=watched-badge]]:top-1 [&_[data-ui=watched-badge]]:bg-green-600 [&_[data-ui=watched-badge]_svg]:text-sm [&_[data-ui=episode-status]]:start-1 [&_[data-ui=episode-status]]:top-1 [&_[data-ui=episode-status]_.UI-Badge__root]:h-3.5 [&_[data-ui=episode-status]_.UI-Badge__root]:px-1 [&_[data-ui=episode-status]_.UI-Badge__root]:text-[0.625rem] [&_[data-ui=episode-play]_svg]:text-2xl',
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
          className="w-full rounded-md"
          numberClass="text-lg sm:text-2xl"
        />
        {current && (
          <span className="absolute bottom-1 start-1 flex max-w-[calc(100%-0.5rem)] items-center gap-0.5 rounded bg-black/80 px-1 py-0.5 text-[0.625rem] leading-none font-semibold">
            <LuPlay className="size-3 shrink-0 text-green-400" />
            <span className="truncate"><Trans>Now playing</Trans></span>
          </span>
        )}
        {!current && future && (
          <span className="absolute bottom-1 start-1 max-w-[calc(100%-0.5rem)] truncate rounded bg-black/80 px-1 py-0.5 text-[0.625rem] leading-none font-semibold">
            {untilLabel(future)}
          </span>
        )}
        {loading && (
          <div className="absolute inset-0 grid place-items-center rounded-md bg-black/60">
            <LuLoaderCircle className="animate-spin text-lg" />
          </div>
        )}
      </div>
      <p data-ui="episode-title" className="mt-0.5 truncate text-xs leading-tight font-semibold px-0.5">
        {seasonEpisodeTitle(episode)}
      </p>
      <p className="truncate text-[0.625rem] leading-tight text-white/70 px-0.5">
        {episodeLine(episode) || '\u00a0'}
      </p>
    </button>
  );
}
