import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import React from 'react';
import { toast } from '@/lib/toast';
import { useQueryClient } from '@tanstack/react-query';
import { androidTvPlayback, lowPlaybackMemory, notePlayRequest } from '@/lib/performance/playback-tv';
import { preparation, type Preparation } from '@/lib/performance/playback-policy';
import { tvLayout } from '@/lib/device';
import { useSession } from '@/lib/jellyfin/session';
import { useItemOptions } from '@/lib/jellyfin/queries';
import { prepareEpisode } from '@/lib/performance/episode-handoff';
import { transcodes } from '@/lib/playback/transcoding';
import { usePlaybackInfoOptions } from '@/lib/jellyfin/playback-info';
import {
  useFollowing,
  usePlaylistName,
  useUpNext,
  type UpNext,
} from '@/lib/playlists';
import type { PartyNeighbours } from '@/lib/party/follow';
import { isCollection } from '@/features/movie-collections/model';
import { useRememberCollection } from '@/features/movie-collections/recent';
import { landscapeUrl } from '@/lib/artwork/urls';
import {
  fullTitle,
  itemSubtitle,
  itemTitle,
  ticksToMs,
} from '@/lib/format';
import { versionsPath } from '@/lib/paths';
import {
  listVersionsFromPlayer,
  playOn as moveOn,
} from '@/lib/playback/session';
import { playableSources } from '@/lib/playback/sources';
import { directUrl, playerUrl, requiredHeaders } from '@/lib/playback/stream';
import { openFromEngine, streamsFromEngine } from '@/lib/playback/start';
import type { EngineStream } from '@/lib/streams';
import { useFindDownloaded } from '@/lib/downloads';
import {
  focusOn,
  inputCount,
  keyboardFocus,
  moveTo,
  noteInput,
  useAction,
} from '@/lib/input';
import { settings, useSetting, type NextPrompt } from '@/lib/settings';
import { usePlaybackPrefs } from '@/lib/jellyfin/user-config';
import { useLatest } from '@/hooks/use-latest';
import type { PlayerController } from '@/lib/playback/controller';
import type {
  BaseItemDto,
  MediaSegmentDto,
  SourceInfo,
} from '@/lib/jellyfin/types';
import { CachedImage } from '@/components/cached-image';
import { FloatingLoadingSpinner } from '@/components/loading-indicator';
import { PlayerAction } from './buttons';
import { usePlayhead } from '@/lib/playback/playhead';

/** Shorter than this, a video gets no prompt. */
const MIN_DURATION_MS = 40_000;
/** Credits count as the end when they finish this close to it. */
const CREDITS_TAIL_MS = 30_000;
/** How long before the next episode comes up its versions are looked up. */
const LIST_LEAD_MS = 2 * 60_000;
/** With no prompt, how long before the end the version that plays on is opened. */
const OPEN_LEAD_MS = 30_000;

/**
 * When the prompt shows: at the credits when they end the video, else `lead`
 * seconds before the end.
 */
/** A segment ending in the episode's last stretch, whose credits the next episode's card can take over. */
export const endsEpisode = (durationMs: number, endMs: number) =>
  endMs >= durationMs * 0.9 && durationMs - endMs <= CREDITS_TAIL_MS;

function promptAt(
  durationMs: number,
  outro: MediaSegmentDto | undefined,
  prompt: NextPrompt,
  lead: number
): number | null {
  if (prompt === 'off' || durationMs < MIN_DURATION_MS) return null;
  if (prompt === 'credits' && outro) {
    const start = ticksToMs(outro.StartTicks);
    const end = ticksToMs(outro.EndTicks);
    if (endsEpisode(durationMs, end)) return start;
  }
  return durationMs - lead * 1000;
}

/**
 * Gapless Next follows the same server order as the unfiltered Versions list.
 * Other transitions keep the viewer's binge-group and fallback preferences.
 */
function carryOn(
  sources: SourceInfo[],
  current: SourceInfo,
  fallbackFirst: boolean,
  rankedNext: boolean
): SourceInfo | undefined {
  if (rankedNext) return sources.find((s) => !!s.Id);
  const group = current.aiostreams?.bingeGroup;
  const same = group
    ? sources.find((s) => s.aiostreams?.bingeGroup === group)
    : undefined;
  return (
    same ?? (sources.length === 1 || fallbackFirst ? sources[0] : undefined)
  );
}

function resumeMs(item: BaseItemDto): number {
  return item.UserData?.Played
    ? 0
    : ticksToMs(item.UserData?.PlaybackPositionTicks);
}

/** Titles the player moved on to by itself since the last input it saw. */
const unattended = { titles: 0, inputs: -1 };

function unattendedTitles(): number {
  const inputs = inputCount();
  if (inputs !== unattended.inputs) {
    unattended.titles = 0;
    unattended.inputs = inputs;
  }
  return unattended.titles;
}

export function countPlayedOn(): void {
  unattendedTitles();
  unattended.titles++;
}

/** Whether playing on now would make `limit` titles in a row with nobody there. */
function asksFirst(limit: number): boolean {
  return limit > 0 && unattendedTitles() + 1 >= limit;
}

/** In a party, what plays either side is its queue's, for everyone. */
function partyUpNext(
  item: BaseItemDto,
  queued: PartyNeighbours | undefined
): UpNext {
  const next = queued?.next ?? null;
  const previous = queued?.previous ?? null;
  const step = next ?? previous;
  const listed =
    !!step && (step.Type !== 'Episode' || step.SeriesId !== item.SeriesId);
  return { next, previous, listed };
}

/**
 * Offers what plays next near the end: the next episode, or the next title
 * of the playlist it plays from. It counts down to it when the user lets
 * titles play on, and asks whether anyone is still watching after a run of
 * them. `onFileEnd` handles the end of the file.
 */
export function useUpNextPrompt({
  item,
  source,
  player,
  segments,
  onBack,
  group,
  playlist,
  finish,
}: {
  item: BaseItemDto;
  source: SourceInfo;
  player: PlayerController;
  segments: MediaSegmentDto[] | null | undefined;
  onBack: () => void;
  /** Moves a watch party on instead, for everyone. */
  group?: {
    queued: PartyNeighbours | undefined;
    step(direction: 'next' | 'previous'): void;
    play(target: BaseItemDto, playlist?: string): void;
  };
  /** The playlist it was started from. */
  playlist?: string;
  /** Has the stop report this title played through. */
  finish: () => void;
}) {
  const { client } = useSession();
  const queryClient = useQueryClient();
  const infoOptions = usePlaybackInfoOptions();
  const itemOptions = useLatest(useItemOptions());
  const prepared = React.useRef<ReturnType<typeof prepareEpisode> | undefined>(undefined);
  const downloaded = useFindDownloaded();
  const own = useUpNext(item, playlist, source.aiostreams?.episodes);
  const upNext = group ? partyUpNext(item, group.queued) : own;
  const { next, previous } = upNext;
  const listed = !!upNext.playlist || !!upNext.listed;
  const playlistName = usePlaylistName(upNext.playlist);
  const [prompt] = useSetting(settings.next.prompt);
  const [lead] = useSetting(settings.next.lead);
  const [countdown] = useSetting(settings.next.countdown);
  const [fallbackFirst] = useSetting(settings.next.fallbackFirst);
  const [stillWatching] = useSetting(settings.next.stillWatching);
  const { prefs } = usePlaybackPrefs();
  const autoplay = prefs.EnableNextEpisodeAutoPlay !== false;
  const { durationMs, paused } = player.state;

  const outro = segments?.find((s) => String(s.Type) === 'Outro');
  const at = promptAt(durationMs, outro, prompt, lead);
  // Some servers open a stream on a named lookup. Keep it near the prompt.
  const comesUpAt = at ?? durationMs;
  const { playhead } = player;
  const pastPrompt = usePlayhead(
    playhead,
    (h) => h.positionMs >= (at ?? Infinity)
  );
  const pastList = usePlayhead(
    playhead,
    (h) => h.positionMs >= comesUpAt - LIST_LEAD_MS
  );
  const [gaplessEnabled] = useSetting(settings.performance.gaplessEpisodes);
  const collection = !!upNext.playlist && isCollection(playlistName) && item.Type === 'Movie';
  useRememberCollection(collection && player.state.started ? upNext.playlist : undefined, item.Id);
  const movieNext = collection && next?.Type === 'Movie';
  const prepare = player.prepareEpisode;
  const gapless = gaplessEnabled && !!prepare && androidTvPlayback() &&
    !group && !player.external && !source.IsInfiniteStream &&
    (movieNext || (!playlist && !listed && item.Type === 'Episode' &&
      next?.Type === 'Episode' && !!item.SeriesId && item.SeriesId === next.SeriesId));
  const ranked = gapless || movieNext;
  const pastOpen = usePlayhead(
    playhead,
    (h) => h.positionMs >= (at === null ? durationMs - OPEN_LEAD_MS :
      at - (gapless ? 15_000 : 0))
  );
  // Until it starts, a file still has the length of the one before it.
  // EOF can precede the last position report. Keep the card mounted even
  // if the engine goes idle while there are seconds left to count.
  const [atEnd, setAtEnd] = React.useState(false);
  if (atEnd && (!player.state.started || (player.state.seeking && !pastPrompt)))
    setAtEnd(false);
  const due = !!next && (pastPrompt || atEnd) && player.state.started;
  const [dismissed, setDismissed] = React.useState(false);
  // Seeking back before the prompt brings it back next time.
  if (!due && dismissed) setDismissed(false);
  const [asking, setAsking] = React.useState(false);
  const shown = due && !dismissed && !asking;

  const leaving = React.useRef(false);
  // The latest press wins; a lookup it overtook is dropped when it lands.
  const wanted = React.useRef<{ key: string } | null>(null);
  const mounted = React.useRef(true);
  React.useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      wanted.current = null;
    };
  }, []);
  /** `previous`, `next`, or the id of a title picked from a list. */
  const [loading, setLoading] = React.useState<string | null>(null);
  const past = useLatest(pastPrompt);
  const following = useLatest(useFollowing());
  const playOne = React.useCallback(
    async (key: string, target: BaseItemDto | null, playlist?: string) => {
      if (!mounted.current || leaving.current) return true;
      if (!target) return false;
      // Moving on past the prompt counts as watched, wherever the server's threshold is.
      const finishing = key === 'next' && past.current;
      if (group) {
        if (finishing) finish();
        if (key === 'next' || key === 'previous') group.step(key);
        else group.play(target, playlist);
        return true;
      }
      if (wanted.current?.key === key) return true;
      const attempt = { key };
      wanted.current = attempt;
      const current = () => mounted.current && wanted.current === attempt;
      const leave = () => {
        leaving.current = true;
        if (finishing) finish();
      };
      const rankedNext = key === 'next' && ranked;
      const go = (title: BaseItemDto, sourceId: string, ranked = false) =>
        moveOn({
          itemId: title.Id!,
          sourceId,
          startMs: resumeMs(title),
          playlist,
          rankedNext: ranked || undefined,
        });
      setLoading(key);
      try {
        let title = target;
        let after: BaseItemDto[] | undefined;
        for (;;) {
          // A downloaded title plays its own file, as Play does.
          const local = downloaded(title);
          if (local) {
            leave();
            go(title, local.source!.Id!);
            return true;
          }
          const info = await queryClient.fetchQuery(
            infoOptions(title.Id!, undefined, { rankedNext })
          );
          if (!current()) return true;
          const versions = playableSources(info);
          if (!versions.length && key === 'next' && playlist && !movieNext) {
            if (!after) {
              const rest = await following.current(item, playlist);
              if (!current()) return true;
              after = rest.slice(rest.findIndex((e) => e.Id === title.Id) + 1);
            }
            const passed = after.shift();
            if (passed) {
              title = passed;
              continue;
            }
          }
          leave();
          const version = carryOn(versions, source, fallbackFirst, rankedNext);
          if (version) {
            if (gapless && rankedNext && !lowPlaybackMemory())
              prepared.current?.transfer(title.Id!, version.Id!);
            go(title, version.Id!, rankedNext);
          } else listVersionsFromPlayer(versionsPath(title, playlist));
          return true;
        }
      } catch {
        if (!current()) return true;
        toast.error(
          playlist
            ? t`Could not find versions of that title`
            : t`Could not find versions of that episode`
        );
        return false;
      } finally {
        if (current()) {
          wanted.current = null;
          setLoading(null);
        }
      }
    },
    [
      queryClient,
      infoOptions,
      item,
      source,
      fallbackFirst,
      group,
      downloaded,
      past,
      gapless,
      ranked,
      movieNext,
      following,
      finish,
    ]
  );
  const playNext = React.useCallback(
    () => {
      if (next?.Id && !group && !wanted.current && !leaving.current) notePlayRequest(next.Id, true);
      return playOne('next', next, upNext.playlist);
    },
    [playOne, next, upNext.playlist, group]
  );
  const playPrevious = React.useCallback(
    () => playOne('previous', previous, upNext.playlist),
    [playOne, previous, upNext.playlist]
  );
  // An episode picked from the show's list leaves the playlist.
  const playEpisode = React.useCallback(
    (episode: BaseItemDto) => void playOne(episode.Id!, episode),
    [playOne]
  );
  const playEntry = React.useCallback(
    (entry: BaseItemDto, playlist: string) =>
      void playOne(entry.Id!, entry, playlist),
    [playOne]
  );

  const latestPlayer = useLatest(player);
  const playOn = React.useCallback(
    ({ pause = false } = {}) => {
      if (!next) return Promise.resolve(false);
      if (!group && asksFirst(stillWatching)) {
        const { state, togglePlay } = latestPlayer.current;
        if (pause && !state.paused) togglePlay();
        setAsking(true);
        return Promise.resolve(true);
      }
      countPlayedOn();
      return playNext();
    },
    [next, stillWatching, playNext, latestPlayer, group]
  );

  // A player in its own window takes input there; its pauses are what the page sees of it.
  const external = !!player.external;
  const wasPaused = React.useRef(paused);
  React.useEffect(() => {
    if (external && wasPaused.current !== paused) noteInput();
    wasPaused.current = paused;
  }, [external, paused]);

  const listWindow =
    !!next &&
    durationMs >= MIN_DURATION_MS &&
    (at !== null || autoplay) &&
    pastList;
  const [adaptiveNext] = useSetting(settings.performance.adaptiveNext);
  const adaptive = (gapless || adaptiveNext) && androidTvPlayback() && !external && !group;
  const [stage, setStage] = React.useState<Preparation>('none');
  const { started, waiting, error, rate } = player.state;
  const stable = listWindow && !dismissed && started && !paused && !waiting && !error &&
    (!gapless || (!asking && !player.state.seeking && !player.state.reconnecting));
  React.useEffect(() => {
    if (!adaptive || !stable) {
      setStage('none');
      return;
    }
    let last: Preparation = 'none';
    const update = () => {
      const nextStage = preparation(playhead, durationMs, rate, last, lowPlaybackMemory());
      if (nextStage !== last) setStage(nextStage);
      last = nextStage;
    };
    setStage('none');
    update();
    return playhead.subscribe(update);
  }, [adaptive, stable, playhead, durationMs, rate]);
  const listDue = listWindow && (!adaptive || (stable && stage !== 'none'));
  const openDue = listDue && autoplay && !asksFirst(stillWatching) && pastOpen &&
    (!adaptive || stage === 'open');
  React.useEffect(() => {
    if (listDue && next && !downloaded(next))
      void queryClient.prefetchQuery(infoOptions(next.Id!, undefined, { rankedNext: ranked }));
  }, [listDue, next, queryClient, infoOptions, downloaded, ranked]);
  React.useEffect(() => {
    if (!openDue || !next || downloaded(next)) return;
    let current = true;
    let candidate: ReturnType<typeof prepareEpisode> | undefined;
    if (gapless) void queryClient.prefetchQuery(itemOptions.current(next.Id!));
    let opened: EngineStream | null = null;
    queryClient
      .fetchQuery(infoOptions(next.Id!, undefined, { rankedNext: ranked }))
      .then(async (info) => {
        const target = carryOn(playableSources(info), source, fallbackFirst, ranked);
        if (!current || !target?.Id) return;
        const options = infoOptions(next.Id!, target.Id);
        if (!gapless || !prepare) {
          void queryClient.prefetchQuery(options);
          opened = openFromEngine(client, next.Id!, target);
          return;
        }
        // The named response has the actual route, headers and file selector.
        await queryClient.fetchQuery(options);
        const named = queryClient.getQueryData(options.queryKey);
        const version = playableSources(named).find(v => v.Id === target.Id);
        if (!current || leaving.current || !version || lowPlaybackMemory() ||
            version.IsInfiniteStream || version.aiostreams?.ytId || transcodes(version)) return;
        const stream = openFromEngine(client, next.Id!, version);
        candidate = prepareEpisode(client, next.Id!, version, stream,
          directUrl(client, next.Id!, version), requiredHeaders(version), prepare);
        prepared.current = candidate;
      })
      .catch(() => {});
    return () => {
      current = false;
      opened?.close();
      candidate?.release();
      if (prepared.current === candidate) prepared.current = undefined;
    };
  }, [
    gapless,
    ranked,
    prepare,
    client,
    itemOptions,
    openDue,
    next,
    queryClient,
    infoOptions,
    source,
    fallbackFirst,
    downloaded,
  ]);

  // A player with a playlist of its own gets what plays next once this plays.
  const queueNext = useLatest(player.queueNext);
  const queues = !!player.queueNext && player.state.started;
  const canQueue = queues && autoplay && !asksFirst(stillWatching);
  React.useEffect(() => {
    if (!queues) return;
    if (!canQueue || !next) return void queueNext.current?.(null);
    const local = downloaded(next);
    if (local) {
      queueNext.current?.({
        itemId: next.Id!,
        source: local.source!,
        startMs: resumeMs(next),
        url: local.local!.video,
        playlist: upNext.playlist,
      });
      return;
    }
    let current = true;
    // Whole, as the player is given the version itself rather than its name.
    queryClient
      .fetchQuery(infoOptions(next.Id!, undefined, { full: true }))
      .then(async (info) => {
        const target = carryOn(playableSources(info), source, fallbackFirst, ranked);
        // The player can't read a torrent's address; it plays on through a start.
        if (!current || !target || streamsFromEngine(target)) return;
        const url = await playerUrl(client, next.Id!, target);
        if (!current || !url) return;
        queueNext.current?.({
          itemId: next.Id!,
          source: target,
          startMs: resumeMs(next),
          url,
          headers: requiredHeaders(target),
          playlist: upNext.playlist,
        });
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [
    queues,
    canQueue,
    ranked,
    next,
    queryClient,
    infoOptions,
    source,
    fallbackFirst,
    client,
    queueNext,
    downloaded,
    upNext.playlist,
  ]);

  const [leftMs, setLeftMs] = React.useState(countdown * 1000);
  const counting = shown && autoplay && (!paused || atEnd);
  const fired = React.useRef(false);
  const onFileEnd = () => {
    if (asking || leaving.current || wanted.current) return Promise.resolve(true);
    // Only the timer may automatically advance a gapless episode with a
    // prompt. A short outro must not cut the countdown short.
    if (gapless && at !== null && !dismissed && started) {
      setAtEnd(true);
      return Promise.resolve(true);
    }
    return playOn();
  };
  const dismiss = () => {
    if (atEnd) onBack();
    else setDismissed(true);
  };
  const seconds = Math.max(1, Math.ceil(leftMs / 1000));
  React.useEffect(() => {
    if (!shown) {
      fired.current = false;
      setLeftMs(countdown * 1000);
    }
  }, [shown, countdown]);
  React.useEffect(() => {
    if (!counting) return;
    // Stopping at zero, so that reaching it plays on once.
    const timer = setInterval(
      () => setLeftMs((ms) => Math.max(0, ms - 250)),
      250
    );
    return () => clearInterval(timer);
  }, [counting]);
  React.useEffect(() => {
    if (!counting || leftMs > 0 || fired.current || leaving.current || wanted.current) return;
    fired.current = true;
    void playOn({ pause: !atEnd }).then(ok => {
      if (!ok && mounted.current && atEnd) onBack();
    });
  }, [counting, leftMs, playOn, atEnd, onBack]);

  // While it shows, it stands in for the skip button, and Back from it hides it.
  const card = React.useRef<HTMLDivElement>(null);
  // A remote is on it as it comes up, rather than a press away.
  React.useEffect(() => {
    if (!shown || !tvLayout() || keyboardFocus()) return;
    const play = card.current?.querySelector<HTMLElement>('[data-name=play]');
    if (play) focusOn(play);
  }, [shown]);
  useAction('player.skipSegment', () => void playNext(), shown);
  useAction(
    'player.controls',
    () => {
      const play = card.current?.querySelector<HTMLElement>('[data-name=play]');
      if (keyboardFocus() || !play) return false;
      focusOn(play);
    },
    shown
  );
  useAction(
    'back',
    () => {
      const el = keyboardFocus();
      if (!el || !card.current?.contains(el)) return false;
      dismiss();
    },
    shown
  );
  // The controls fill the screen, so no move would cross between them and the card.
  useAction(
    'nav.up',
    () => {
      const play = card.current?.querySelector<HTMLElement>('[data-name=play]');
      if (!play || !keyboardFocus()?.matches('[data-ui=seek-bar]'))
        return false;
      moveTo(play, 'up');
    },
    shown
  );
  useAction(
    'nav.down',
    () => {
      const bar = document.querySelector<HTMLElement>(
        '[data-ui=player-controls][data-visible] [data-ui=seek-bar]'
      );
      const el = keyboardFocus();
      if (!bar || !el || !card.current?.contains(el)) return false;
      moveTo(bar, 'down');
    },
    shown
  );

  const image = next ? landscapeUrl(client, next, { maxWidth: 320 }) : null;
  const heading = !listed
    ? t`Next episode`
    : playlistName
      ? t`Next in ${playlistName}`
      : t`Up next`;
  const element =
    asking && next ? (
      <StillWatching
        next={next}
        title={listed ? fullTitle(next) : itemSubtitle(next)}
        loading={loading === 'next'}
        onContinue={() => void playNext()}
        onBack={onBack}
      />
    ) : shown && next ? (
      <div
        ref={card}
        data-ui="next-episode-card"
        data-counting={autoplay || undefined}
        data-playlist={listed ? '' : undefined}
        className="fixed bottom-[calc(2rem+env(safe-area-inset-bottom))] end-4 z-20 transition-[bottom] peer-data-[visible]:bottom-24 w-80 max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-white/10 bg-gray-950 shadow-2xl duration-300 animate-in fade-in-0 slide-in-from-right-4 rtl:slide-in-from-left-4"
      >
        {image && (
          <CachedImage
            data-ui="next-episode-image"
            src={image}
            alt=""
            className="aspect-video w-full object-cover [@media(max-height:640px)]:hidden"
          />
        )}
        <div className="space-y-3 p-4">
          <div>
            <p className="truncate text-xs font-semibold uppercase tracking-wider text-[--muted]">
              {heading}
            </p>
            {listed ? (
              <>
                <p className="line-clamp-2 font-semibold">{itemTitle(next)}</p>
                {next.Type === 'Episode' && (
                  <p className="line-clamp-1 text-sm text-gray-300">
                    {itemSubtitle(next)}
                  </p>
                )}
              </>
            ) : (
              <p className="line-clamp-2 font-semibold">{itemSubtitle(next)}</p>
            )}
          </div>
          <div className="flex gap-2">
            <PlayerAction
              primary
              data-ui="next-episode-action"
              data-name="play"
              className="flex-1"
              onClick={() => void playNext()}
            >
              {counting && leftMs > 0 ? t`Play in ${seconds}s` : t`Play now`}
            </PlayerAction>
            <PlayerAction
              data-ui="next-episode-action"
              data-name="hide"
              onClick={dismiss}
            >
              <Trans>Hide</Trans>
            </PlayerAction>
          </div>
        </div>
        {autoplay && (
          <div data-ui="next-episode-countdown" className="h-1 bg-white/10">
            <div
              className="h-full bg-white transition-[width] duration-200 ease-linear"
              style={{
                width: `${Math.max(0, Math.min(100, (leftMs / (countdown * 1000)) * 100))}%`,
              }}
            />
          </div>
        )}
      </div>
    ) : null;

  return {
    element,
    lookupIndicator: loading !== null ? <EpisodeLookupSpinner /> : null,
    asking,
    next,
    previous,
    /** The playlist it plays on through. */
    playlist: upNext.playlist,
    /** Steps through a list rather than a show's episodes. */
    listed,
    autoplay,
    playNext,
    onFileEnd,
    playPrevious,
    playEpisode,
    playEntry,
    loading,
  };
}

/** Only foreground episode lookups need feedback; avoid flashing on a cache hit. */
function EpisodeLookupSpinner() {
  const [visible, setVisible] = React.useState(false);
  React.useEffect(() => {
    const timer = setTimeout(() => setVisible(true), 300);
    return () => clearTimeout(timer);
  }, []);
  if (!visible) return null;
  return <FloatingLoadingSpinner name="episode-lookup-spinner" />;
}

function StillWatching({
  next,
  title: upNext,
  loading,
  onContinue,
  onBack,
}: {
  next: BaseItemDto;
  title: string;
  loading: boolean;
  onContinue: () => void;
  onBack: () => void;
}) {
  const { client } = useSession();
  const image = landscapeUrl(client, next, { maxWidth: 480 });
  useAction('back', onBack);
  return (
    <div
      data-ui="still-watching"
      className="fixed inset-0 z-30 flex items-center justify-center bg-black/80 p-6 duration-300 animate-in fade-in-0"
    >
      <div className="w-full max-w-sm space-y-5 text-center">
        {image && (
          <CachedImage
            data-ui="still-watching-image"
            src={image}
            alt=""
            className="aspect-video w-full rounded-xl object-cover [@media(max-height:640px)]:hidden"
          />
        )}
        <div className="space-y-1">
          <p className="text-2xl font-semibold">
            <Trans>Are you still watching?</Trans>
          </p>
          <p className="line-clamp-2 text-sm text-[--muted]">
            <Trans>Up next: {upNext}</Trans>
          </p>
        </div>
        <div className="flex flex-col justify-center gap-2 sm:flex-row">
          <PlayerAction
            primary
            data-ui="still-watching-action"
            data-name="continue"
            loading={loading}
            autoFocus
            onClick={onContinue}
          >
            <Trans>Continue watching</Trans>
          </PlayerAction>
          <PlayerAction
            data-ui="still-watching-action"
            data-name="back"
            onClick={onBack}
          >
            <Trans>Back</Trans>
          </PlayerAction>
        </div>
      </div>
    </div>
  );
}
