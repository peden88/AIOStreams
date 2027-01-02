import { useAnimeAirtimes } from '@/lib/jellyfin/use-anime-airtimes';
import { mergeDates, alertKey, type Film } from '@/lib/jellyfin/movie-dates';
import { useMovieDates, releaseLabel } from '@/lib/jellyfin/use-movie-dates';
import { storage } from '@/lib/storage';
import { toast } from '@/lib/toast';
import { usePlayback } from '@/lib/playback/session';
import { HomePrediction, useHomePrediction } from '@/lib/performance/browse-ahead';
import { CompactHome, useTvOption } from '@/lib/performance/tv-visuals';
import { createArtworkGate } from '@/lib/performance/tv-policy';
import { HomeArtwork } from '@/hooks/use-in-view';
import { CompactRow } from '@/components/media/media-row';
import { HomeWideLayout } from '@/components/media/adaptive-row';
import { adaptivePosterLabel, episodeCaptionKind } from '@/lib/performance/adaptive-wide';
import { StableMediaRow } from './stable-media-row';
import { useHomeCollections } from '@/features/movie-collections/page';
import { SmartHomeRows } from './smart-home-rows';
import { PinnedShowsRow } from './pinned-shows-row';
import { supportsPinnedShows } from '@/lib/jellyfin/pinned-shows';
import { useContinueWatching, usePremierePreferences } from '@/lib/jellyfin/use-continue-watching';
import { continueKey, futurePremiere, samePremiereEpisode, premiereCount, type SeriesLookup } from '@/lib/jellyfin/continue-watching';
import { usePageShown } from '@/lib/page-shown';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import React from 'react';
import { BiCalendar, BiHistory, BiTv } from 'react-icons/bi';
import { Button } from '@aiostreams/ui/button';
import { Badge } from '@aiostreams/ui/badge';
import { useMediaQuery } from '@aiostreams/ui/hooks/media-query';
import { cn } from '@aiostreams/ui/core/styling';
import { tvLayout } from '@/lib/device';
import { currentHost } from '@/lib/hosts';
import { useSession } from '@/lib/jellyfin/session';
import {
  HOME_ROW_LIMIT,
  libraryTypes,
  needsGenre,
  NEWEST,
  useLibraryHeads,
  useNextUp,
  useResume,
  useUpcoming,
  useViews,
} from '@/lib/jellyfin/queries';
import { cardImages, landscapeUrls } from '@/lib/artwork/urls';
import {
  scheduledAiringLabel,
  airDay,
  dayLabel,
  libraryLabel,
  duration,
  itemSubtitle,
  itemTitle,
  progressOf,
  remainingMs,
  ticksToMs,
  untilLabel,
} from '@/lib/format';
import { href, itemPath, navigate, to, versionsPath } from '@/lib/paths';
import { settings, useSetting, type FeaturedSource } from '@/lib/settings';
import { shuffled } from '@/lib/shuffle';
import { useFeature, useServerInfo } from '@/lib/jellyfin/server-info';
import { FollowHero, Hero } from '@/components/media/hero';
import { CardPreviewHost } from '@/components/media/card-preview';
import { MediaRow } from '@/components/media/media-row';
import { ItemsRow, ROW_PAGE } from '@/components/media/items-row';
import { ChannelCard } from '@/features/live-tv/channel-card';
import {
  FAVOURITES,
  RECENT,
  useChannelPages,
  useLiveTvShown,
  useNow,
  useSchedules,
} from '@/features/live-tv/live-tv';
import { WideCard } from '@/components/media/cards';
import { ItemMenu } from '@/components/media/item-menu';
import {
  useStraightPlay,
  useVersionPicker,
} from '@/features/versions/version-picker';
import { NoCatalogs } from '@/components/media/no-catalogs';
import { FILL_WINDOW, PAGE_TOP } from '@/components/shell/page';
import type { BaseItemDto } from '@/lib/jellyfin/types';

const HERO_ITEMS = 8;
const HERO_MAX = 10;
const HOUR_MS = 3_600_000;

/** The first movie and series catalogs, or the first library without them. */
function autoSources(views: BaseItemDto[]): FeaturedSource[] {
  const ids = ['movies', 'tvshows']
    .map((kind) => views.find((v) => v.CollectionType === kind)?.Id)
    .filter((id): id is string => !!id);
  const fallback = views[0]?.Id;
  return (ids.length ? ids : fallback ? [fallback] : []).map(
    (id) => `view:${id}`
  );
}

function interleave(lists: BaseItemDto[][], max: number): BaseItemDto[] {
  const seen = new Set<string>();
  const out: BaseItemDto[] = [];
  const longest = Math.max(0, ...lists.map((l) => l.length));
  for (let i = 0; i < longest && out.length < max; i++) {
    for (const list of lists) {
      const item = list[i];
      if (!item?.Id || seen.has(item.Id) || out.length >= max) continue;
      seen.add(item.Id);
      out.push(item);
    }
  }
  return out;
}

export function HomePage() {
  const collections = useHomeCollections();
  const resume = useResume();
  const nextUp = useNextUp();
  const views = useViews();
  const [featured] = useSetting(settings.interface.featured);
  const [mergeNextUp] = useSetting(settings.interface.mergeNextUp);
  const { placement, options } = usePremierePreferences();
  const { items: continueItems, loading: continueLoading, premiereIds, premiereItems,
    premieresLoading, selectedPremieres, nextItems, nextLoading, series, dropSeriesIds } =
    useContinueWatching(resume, nextUp, mergeNextUp, placement, options);

  const continueCandidates = collections.replacing
    ? continueItems.filter(item => item.Id !== collections.replacing)
    : continueItems;
  const visibleContinue = continueCandidates.slice(0, HOME_ROW_LIMIT - (collections.resume ? 1 : 0));
  const shownPremieres = placement === 'continue'
    ? selectedPremieres.filter(item => visibleContinue.includes(item))
    : selectedPremieres;

  const all = views.data?.Items ?? [];
  const noCatalogs = views.isSuccess && !all.length;
  const genreRequired = useFeature('genreRequired');
  const onHome = genreRequired ? all.filter((v) => !needsGenre(v)) : all;
  // A removed catalog is skipped, and a list left without any is automatic.
  const live =
    featured === 'auto' || !views.data
      ? featured
      : featured.filter(
          (s) => !s.startsWith('view:') || all.some((v) => `view:${v.Id}` === s)
        );
  const sources =
    live === 'auto' || (!live.length && featured.length)
      ? autoSources(onHome)
      : live;
  const viewIds = sources
    .filter((s) => s.startsWith('view:'))
    .map((s) => s.slice(5));
  const heroViews = viewIds.flatMap((id) => all.find((v) => v.Id === id) ?? []);
  const heads = useLibraryHeads(heroViews, HERO_ITEMS);
  const headOf = new Map(heroViews.map((view, i) => [view.Id, heads[i]]));
  const [hour] = React.useState(() => Math.floor(Date.now() / HOUR_MS));
  const heroItems = shuffled(
    interleave(
      sources.map((s) =>
        s === 'resume'
          ? continueItems.slice(0, HERO_ITEMS)
          : s === 'next-up'
            ? (nextUp.data?.Items ?? []).slice(0, HERO_ITEMS)
            : (headOf.get(s.slice(5))?.data?.Items ?? [])
      ),
      HERO_MAX
    ),
    hour,
    (item) => item.Id ?? ''
  );
  const heroLoading =
    views.isLoading ||
    (sources.includes('resume') && continueLoading) ||
    (sources.includes('next-up') && nextUp.isLoading) ||
    heads.some((h) => h.isLoading);
  // Following needs a pointer or remote to rest on cards and room for rows under the hero.
  const [heroMode] = useSetting(settings.interface.heroMode);
  const pointer = useMediaQuery(
    '(min-width: 1024px) and (hover: hover) and (pointer: fine)'
  );
  const canFollow = pointer || tvLayout();
  const follow = heroMode !== 'rotate' && canFollow;

  const compact = React.useContext(CompactHome);
  const [wideLayout] = useSetting(settings.interface.wideHomeLayout);
  const [wideDelay] = useSetting(settings.interface.wideHomeDelay);
  const wide = React.useMemo(() => ({ mode: currentHost().name === 'android-app' && tvLayout() ? wideLayout : 'landscape' as const, delay: wideDelay }), [wideLayout, wideDelay]);
  const overlay = useTvOption(settings.performance.wideOverlay);
  const pace = useTvOption(settings.performance.paceArtwork);
  const pageShown = usePageShown();
  const prediction = useHomePrediction(pageShown);
  const batches = useTvOption(settings.performance.artworkBatches);
  const gate = React.useMemo(() => createArtworkGate(batches), [batches]);
  React.useEffect(() => () => gate.reset(), [gate, pace, pageShown]);
  const homeProps = {
    'data-wide-overlay': overlay || undefined,
    onFocusCapture: pace ? (event: React.FocusEvent<HTMLDivElement>) =>
      gate.moved(performance.now(), event.target.closest('[data-ui=media-row]'),
        event.target.closest('[data-ui=media-row-item]')) : undefined,
  };
  const rows = (
    <HomeArtwork.Provider value={pace ? (pageShown ? gate : false) : null}>
      <HomePrediction.Provider value={prediction}>
      <CompactRow.Provider value={compact}>
      <HomeWideLayout.Provider value={wide}>
      <EpisodeRow
        id="resume"
        title={t`Continue watching`}
        leading={collections.resume}
        items={visibleContinue}
        loading={continueLoading}
        premiereIds={placement === 'continue' ? premiereIds : undefined}
        dropSeriesIds={dropSeriesIds}
        action={
          <Button
            size="sm"
            intent="gray-subtle"
            className="rounded-full"
            leftIcon={<BiHistory />}
            onClick={() => navigate(to.history)}
          >
            <Trans>Activity</Trans>
          </Button>
        }
      />
      {!mergeNextUp && (
        <EpisodeRow
          id="next-up"
          title={t`Next up`}
          items={nextItems.slice(0, HOME_ROW_LIMIT)}
          loading={nextLoading}
          dropSeriesIds={dropSeriesIds}
        />
      )}
      {supportsPinnedShows(currentHost().name) && <PinnedShowsRow />}
      {placement === 'row' && <EpisodeRow id="premieres" title={t`Premieres`}
        items={premiereItems} loading={premieresLoading} premiereIds={premiereIds} dropSeriesIds={dropSeriesIds} />}
      {collections.row}
      <LiveRow />
      <UpcomingRow premieres={shownPremieres} series={series} />
      <SmartHomeRows placement="before" views={all} />
      {noCatalogs ? (
        <div className="flex flex-1 flex-col justify-center">
          <NoCatalogs />
        </div>
      ) : (
        onHome.map((view, i) => (
          <LibraryRow key={view.Id} view={view} first={i === 0} />
        ))
      )}
      <SmartHomeRows placement="after" views={all} />
    </HomeWideLayout.Provider>
    </CompactRow.Provider>
    </HomePrediction.Provider>
    </HomeArtwork.Provider>
  );

  // Without catalogs the pinned hero would stand empty over the message.
  if (follow && !noCatalogs)
    return (
      <FollowHero
        items={heroItems.length ? heroItems : continueItems}
        loading={heroLoading}
        corner={heroMode === 'corner'}
      >
        <div
          data-ui="home-rows"
          {...homeProps}
          data-nav-start
          className="space-y-10 px-4 pb-16 pt-8 lg:ps-0 lg:pe-10"
        >
          {rows}
        </div>
      </FollowHero>
    );
  return (
    <div className={cn('pb-16', noCatalogs && ['flex flex-col', FILL_WINDOW])}>
      <Hero items={heroItems} loading={heroLoading} />
      <div
        data-ui="home-rows"
        {...homeProps}
        data-nav-start
        className={cn(
          heroItems.length || heroLoading
            ? 'relative z-[1] space-y-10 px-4 pt-2 lg:ps-0 lg:pe-10'
            : ['relative z-[1] space-y-10 px-4 lg:ps-0 lg:pe-10', PAGE_TOP],
          noCatalogs && 'flex flex-1 flex-col'
        )}
      >
        {/* A card rested on grows into a preview, as the hero doesn't follow it. */}
        <CardPreviewHost>{rows}</CardPreviewHost>
      </div>
    </div>
  );
}

/**
 * Resume points and next episodes play from the row, or list their versions
 * on their own page, which stays behind.
 */
function EpisodeRow({
  leading,
  id,
  title,
  items,
  loading,
  dropSeriesIds,
  action,
  premiereIds,
}: {
  id: string;
  leading?: React.ReactNode;
  premiereIds?: ReadonlySet<string | undefined | null>;
  action?: React.ReactNode;
  title: string;
  items: BaseItemDto[] | null | undefined;
  loading: boolean;
  dropSeriesIds: ReadonlyMap<string, string>;
}) {
  const { client } = useSession();
  const picker = useVersionPicker();
  const straight = useStraightPlay();
  const [continueAction] = useSetting(settings.interface.continueAction);
  const [premiereAction] = useSetting(settings.interface.premiereAction);
  const shown = usePageShown();
  const airtimes = useAnimeAirtimes(items ?? []);
  const stable = id === 'resume' || id === 'premieres';
  const now = useNow(30_000, shown && !!premiereIds?.size);
  return (
    <StableMediaRow
      shown={shown}
      stableCards={stable}
      id={id}
      title={title}
      shape="wide"
      loading={loading}
      action={action}
    >
      {leading}
      {items?.map((item) => {
        const progress = progressOf(item);
        const left = progress ? duration(remainingMs(item)) : '';
        const identity = stable ? continueKey(item) : item.Id;
        const premiere = premiereIds?.has(item.Id);
        const captionKind = episodeCaptionKind(id, !!premiere);
        const airing = scheduledAiringLabel(airtimes.get(item.Id!)) ?? (premiere && item.PremiereDate ? dayLabel(item.PremiereDate) : undefined);
        const count = premiere ? premiereCount(item) : 0;
        const unaired = !!premiere && (futurePremiere(item, now) || item.LocationType === 'Virtual');
        const cardAction = premiere && premiereAction !== 'auto' ? premiereAction : continueAction;
        return (
          <ItemMenu key={identity} item={item} cardContext={id === 'resume' || id === 'next-up' ? 'continue' : 'standard'} offerDrop={!!item.Id && dropSeriesIds.get(item.Id) === item.SeriesId && !!item.SeriesId} upcomingPremiere={unaired}>
            <WideCard
              focusAddress={stable ? `continue:${identity}` : undefined}
              adaptiveCaption={captionKind ? { kind: captionKind, posterLabel: adaptivePosterLabel(captionKind, left ? t`${left} left` : undefined, airing) } : undefined}
              unavailable={unaired}
              onClick={() => {
                const startMs = ticksToMs(item.UserData?.PlaybackPositionTicks);
                if (premiere && (futurePremiere(item, Date.now()) || item.LocationType === 'Virtual')) navigate(itemPath(item));
                else if (stable && cardAction === 'details') navigate(itemPath(item));
                else if (stable && cardAction === 'versions') picker.open(item, { startMs });
                else if (stable && cardAction === 'resume') picker.play(item, { startMs, forceStraight: true });
                else if (straight(item, startMs)) picker.play(item, { startMs });
                else navigate(versionsPath(item));
              }}
              badge={premiere ? (
                <Badge size="sm" intent="gray-solid">
                  {unaired ? <Trans>Upcoming premiere</Trans> : count > 1 ? <Trans>Episodes 1–{count} available</Trans> : (item.ParentIndexNumber ?? 1) > 1 ? <Trans>Season premiere</Trans> : <Trans>Premiere</Trans>}
                </Badge>
              ) : undefined}
              portraitImage={(width) => cardImages(client, item, 'poster', { maxWidth: width })}
              image={(width) =>
                landscapeUrls(client, item, { maxWidth: width })
              }
              title={itemTitle(item)}
              subtitle={itemSubtitle(item)}
              meta={
                scheduledAiringLabel(airtimes.get(item.Id!)) ??
                (premiere && item.PremiereDate ? dayLabel(item.PremiereDate) : left ? t`${left} left` : undefined)
              }
              progress={progress}
            />
          </ItemMenu>
        );
      })}
    </StableMediaRow>
  );
}

/**
 * Episodes of shows in progress airing soon, grouped by day. They open their
 * show, having nothing to play yet.
 */
function UpcomingRow({ premieres, series }: { premieres: BaseItemDto[]; series: SeriesLookup }) {
  const { client } = useSession();
  const upcoming = useUpcoming();
  const shown = usePageShown();
  const playing = usePlayback();
  const [rows] = useSetting(settings.interface.movieDatesRows);
  const [alerts] = useSetting(settings.interface.movieDatesAlerts);
  const source = upcoming.data?.Items ?? [];
  const airtimes = useAnimeAirtimes(source, series);
  const { active, table, policy, favourites, profile } = useMovieDates(source);
  const now = useNow(60_000, shown && active);
  const today = new Date(now);
  today.setHours(0,0,0,0);
  const start = new Date(today);
  start.setDate(start.getDate() - 29);
  const future = mergeDates([], favourites, table, policy, now + 1, Infinity);
  const recent = mergeDates([], favourites, table, policy, start.getTime(), now).reverse();
  const items: Film[] = active && table.size > 0
    ? mergeDates(source, rows ? [] : favourites, table, policy, now + 1, Infinity)
      .filter(item => !rows || !future.some(f => f.Id === item.Id))
    : source;
  const visibleUpcoming = items
    .filter(item => !premieres.some(premiere => samePremiereEpisode(item, premiere, series)))
    .slice(0, HOME_ROW_LIMIT);
  React.useEffect(() => {
    if (!active || !alerts || !shown || playing || document.hidden) return;
    const key = 'tmdb:alerts:' + profile;
    const previous = storage.get<string[]>(key);
    const seen = new Set(Array.isArray(previous) ? previous : []);
    const fresh = recent.filter(item => item.PremiereDate &&
      airDay(item.PremiereDate).getTime() === today.getTime() && !seen.has(alertKey(item)));
    if (!fresh.length) return;
    fresh.forEach(item => seen.add(alertKey(item)));
    storage.set(key, Array.from(seen).slice(-250));
    toast(t`Favourite movies released today`, {
      description: fresh.map(item => itemTitle(item) + ' · ' + releaseLabel(item.releaseKind!)).join(', '),
    });
  }, [active, alerts, shown, playing, recent, profile, today]);
  const cards = (films: Film[], upcomingFilm: boolean) => films.map(item => (
    <ItemMenu key={item.Id} item={item} upcomingPremiere={upcomingFilm && !!item.releaseKind}>
      <WideCard href={href(itemPath(item))} unavailable={upcomingFilm}
        portraitImage={(width) => cardImages(client, item, 'poster', { maxWidth: width })}
        image={(width) => landscapeUrls(client, item, { maxWidth: width })}
        title={itemTitle(item)} subtitle={itemSubtitle(item)}
        badge={item.PremiereDate ? (
          <Badge size="sm" intent="gray-solid">
            {item.releaseKind && releaseLabel(item.releaseKind) + ' · '}{scheduledAiringLabel(airtimes.get(item.Id!)) ?? dayLabel(item.PremiereDate)}
          </Badge>
        ) : undefined}
        meta={item.PremiereDate ? untilLabel(item.PremiereDate) : undefined} />
    </ItemMenu>
  ));
  return <>
    <MediaRow id="upcoming" title={t`Upcoming`} shape="wide" loading={upcoming.isLoading}
      action={
        <Button size="sm" intent="gray-subtle" className="rounded-full"
          leftIcon={<BiCalendar />} onClick={() => navigate(to.calendar())}>
          <Trans>Calendar</Trans>
        </Button>
      }>
      {cards(visibleUpcoming, true)}
    </MediaRow>
    {rows && future.length > 0 && <MediaRow id="movie-dates-next" title={t`Upcoming favourite movies`} shape="wide" loading={false}>
      {cards(future.slice(0,24), true)}
    </MediaRow>}
    {rows && recent.length > 0 && <MediaRow id="movie-dates-recent" title={t`Recently released favourites`} shape="wide" loading={false}>
      {cards(recent.slice(0,24), false)}
    </MediaRow>}
  </>;
}

/** Favourite channels, then those played here lately, with what is on. */
function LiveRow() {
  const enabled = useLiveTvShown(true);
  const shown = usePageShown();
  const suspend = useTvOption(settings.performance.playbackPriority);
  const active = !suspend || shown;
  const favourites = useChannelPages(FAVOURITES, {
    pageSize: ROW_PAGE,
    enabled: enabled && active,
  });
  const recent = useChannelPages(RECENT, { enabled: enabled && active });
  const channels = React.useMemo(() => {
    const seen = new Set<string>();
    return [favourites.data, recent.data]
      .flatMap((data) => data?.pages.flatMap((p) => p.Items ?? []) ?? [])
      .filter((c) => !seen.has(c.Id!) && !!seen.add(c.Id!))
      .slice(0, ROW_PAGE);
  }, [favourites.data, recent.data]);
  const schedules = useSchedules([channels.map((c) => c.Id!)], { enabled: active });
  const now = useNow(30_000, active);
  if (!enabled) return null;
  return (
    <MediaRow
      id="live"
      title={t`Live TV`}
      shape="wide"
      loading={favourites.isLoading || recent.isLoading}
      action={
        <Button
          size="sm"
          intent="gray-subtle"
          className="rounded-full"
          leftIcon={<BiTv />}
          onClick={() => navigate(to.live())}
        >
          <Trans>All channels</Trans>
        </Button>
      }
    >
      {channels.map((channel) => (
        <ChannelCard
          key={channel.Id}
          channel={channel}
          programmes={schedules.get(channel.Id!)}
          now={now}
        />
      ))}
    </MediaRow>
  );
}

function LibraryRow({ view, first }: { view: BaseItemDto; first: boolean }) {
  const { stock } = useServerInfo();
  const [length] = useSetting(settings.interface.rowLength);
  return (
    <ItemsRow
      id={`view:${view.Id}`}
      parentId={view.Id!}
      query={{
        types: libraryTypes(view),
        recursive: true,
        // A catalog's order is its own; a server's own files show newest first.
        ...(stock && { sortBy: NEWEST, descending: true }),
      }}
      title={view.Name ?? ''}
      label={libraryLabel(view)}
      link={to.discover(view.Id!)}
      first={first}
      limit={length === 'all' ? undefined : length}
    />
  );
}
