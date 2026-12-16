import { openLiveGuide } from '@/features/live-tv/open-guide';
import { NativeTitles, useExtraShelves, SmartHomeRows, RecommendationsRow, PersonalHomeRows } from './personalised-rows';
import { useNativePins, PinnedShowsRow } from './pinned-shows-row';
import { supportsPinnedShows } from '@/lib/jellyfin/pinned-shows';
import { useHiddenTitles } from '@/lib/jellyfin/use-hidden-titles';
import { isHiddenTitle } from '@/lib/jellyfin/hidden-titles';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import React from 'react';
import { BiCalendar, BiHistory, BiTv } from 'react-icons/bi';
import { Button } from '@aiostreams/ui/button';
import { Badge } from '@aiostreams/ui/badge';
import { useMediaQuery } from '@aiostreams/ui/hooks/media-query';
import { cn } from '@aiostreams/ui/core/styling';
import { useSession } from '@/lib/jellyfin/session';
import {
  libraryTypes,
  needsGenre,
  mergeRows,
  NEWEST,
  useLibraryHeads,
  useNextUp,
  useResume,
  useUpcoming,
  useViews,
  useWatchedTitleWarmup,
} from '@/lib/jellyfin/queries';
import { landscapeUrls, posterUrl } from '@/lib/artwork/urls';
import {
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
import { useFeature, useServerInfo } from '@/lib/jellyfin/server-info';
import { FollowHero, Hero } from '@/components/media/hero';
import { CardPreviewHost } from '@/components/media/card-preview';
import { MediaRow, HomeRowDensity } from '@/components/media/media-row';
import { homeDensityForHost } from '@/lib/performance/visual-polish';
import { ItemsRow, ROW_PAGE } from '@/components/media/items-row';
import { ChannelCard } from '@/features/live-tv/channel-card';
import {
  FAVOURITES,
  RECENT,
  airedShare,
  airingAt,
  useChannelPages,
  useLiveTvShown,
  setLineup,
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
import { usePlayback } from '@/lib/playback/session';
import { NativeHome, type NativeShelf } from './native-home';
import { HybridBrowse } from '@/components/media/hybrid-browse';
import { appBridge } from '@/lib/hosts/shell/bridge';
import { currentHost } from '@/lib/hosts';
import { useContinueWatching, usePremierePreferences } from '@/lib/jellyfin/use-continue-watching';
import { continueKey, futurePremiere, samePremiereEpisode, premiereCount } from '@/lib/jellyfin/continue-watching';
import { usePageShown } from '@/lib/page-shown';
import { isReachable } from '@/lib/jellyfin/connection';
import { monitorHome } from '@/lib/performance/home-idle';
import { background as snapshotQueue } from '@/lib/performance';
import { getLimits as snapshotLimits } from '@/lib/performance/resources';
import { noteHomeFrame } from '@/lib/performance/startup-metrics';
import { watchNativeOverlays } from './native-overlays';
import { nativeHomeEligible, canResumeNativeHome } from '@/lib/performance/hybrid-policy';
import { StableMediaRow } from './stable-media-row';
import { homeRowsForHost, supportsHomeRows, visiblePremierePlacement, type HomeRow } from '@/lib/home-rows';
import { episodeReleaseStatus } from '@/lib/jellyfin/pinned-shows';
import { ReleaseStatusBadge } from '@/components/media/release-status-badge';

const HERO_ITEMS = 8;
const HERO_MAX = 10;
const EMPTY_ITEMS: BaseItemDto[] = [];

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
  const { hidden } = useHiddenTitles();
  const resume = useResume();
  const nextUp = useNextUp();
  const views = useViews();
  const [featured] = useSetting(settings.interface.featured);
  const [mergeNextUp] = useSetting(settings.interface.mergeNextUp);
  const [storedHomeRows] = useSetting(settings.interface.homeRows);
  const homePrefs = homeRowsForHost(currentHost().name, storedHomeRows);
  const [storedDensity] = useSetting(settings.interface.homeDensity);
  const density = homeDensityForHost(currentHost().name, storedDensity);
  const rowSpacing = density === 'compact' ? 'space-y-6' : density === 'large' ? 'space-y-12' : 'space-y-10';
  const { placement: selectedPlacement, options: premiereOptions } = usePremierePreferences();
  const placement = visiblePremierePlacement(selectedPlacement, homePrefs);
  const { items: continueItems, loading: continueLoading, premiereIds, premiereItems,
    premieresLoading, selectedPremieres, nextItems, nextLoading, series, dropSeriesIds } =
    useContinueWatching(resume, nextUp, mergeNextUp, placement, premiereOptions);
  const warmTargets = React.useMemo(() => mergeRows(resume.data?.Items, nextUp.data?.Items), [resume.data, nextUp.data]);
  useWatchedTitleWarmup(warmTargets);

  const all = views.data?.Items ?? EMPTY_ITEMS;
  const noCatalogs = views.isSuccess && !all.length;
  const genreRequired = useFeature('genreRequired');
  const onHome = React.useMemo(() => genreRequired ? all.filter(v => !needsGenre(v)) : all, [all, genreRequired]);
  // A removed catalog is skipped, and a list left without any is automatic.
  const sources = React.useMemo(() => {
    const live = featured === 'auto' || !views.data ? featured :
      featured.filter(s => !s.startsWith('view:') || all.some(v => `view:${v.Id}` === s));
    return live === 'auto' || (!live.length && featured.length) ? autoSources(onHome) : live;
  }, [featured, views.data, all, onHome]);
  const heroViews = React.useMemo(() => sources.filter(s => s.startsWith('view:'))
    .flatMap(s => all.find(v => v.Id === s.slice(5)) ?? []), [sources, all]);
  const heads = useLibraryHeads(heroViews, HERO_ITEMS);
  const headOf = new Map(heroViews.map((view, i) => [view.Id, heads[i]]));
  const heroItems = interleave(
    sources.map((s) =>
      s === 'resume'
        ? continueItems.slice(0, HERO_ITEMS)
        : s === 'next-up'
          ? (nextUp.data?.Items ?? []).slice(0, HERO_ITEMS)
          : (headOf.get(s.slice(5))?.data?.Items ?? [])
    ),
    HERO_MAX
  ).filter(item => !isHiddenTitle(item, hidden));
  const waitingForHero =
    views.isLoading ||
    (sources.includes('resume') && continueLoading) ||
    (sources.includes('next-up') && nextUp.isLoading) ||
    heads.some((h) => h.isLoading);
  // Following needs a pointer or remote to rest on cards and room for rows under the hero.
  const [heroMode] = useSetting(settings.interface.heroMode);
  const pointer = useMediaQuery(
    '(min-width: 1024px) and (hover: hover) and (pointer: fine)'
  );
  const canFollow = pointer || !!currentHost().tv;
  const follow = heroMode !== 'rotate' && canFollow;
  const tv = currentHost().name === 'android-app' && !!currentHost().tv;
  // A ready cached candidate is useful while other sources still load.
  const heroLoading = waitingForHero && (!tv || !(heroItems.length || (follow && continueItems.length)));
  const visible = usePageShown();
  const [guideOpen, setGuideOpen] = React.useState(false);
  const [pauseTasks] = useSetting(settings.performance.pauseHomeTasks);
  const [snapshots] = useSetting(settings.performance.snapshots);
  const [rest] = useSetting(settings.performance.snapshotRest);
  const [cacheOn] = useSetting(settings.cache.enabled);
  const [homeOn] = useSetting(settings.cache.categories.home);
  React.useEffect(() => {
    if (!tv || !visible || guideOpen || !snapshots || !cacheOn || !homeOn) return;
    return monitorHome(rest, () => !document.hidden && navigator.onLine && isReachable() &&
      !document.documentElement.classList.contains('playing') &&
      snapshotLimits().concurrency > 0, () => snapshotQueue.refresh(),pauseTasks);
  }, [tv,visible,guideOpen,snapshots,cacheOn,homeOn,rest,pauseTasks]);
  const dataReady = views.isSuccess && !heroLoading && (noCatalogs || heroItems.length > 0 || continueItems.length > 0 || !waitingForHero);
  React.useEffect(() => {
    if (!tv || !visible) return;
    const frame = requestAnimationFrame(now => noteHomeFrame(dataReady, now));
    return () => cancelAnimationFrame(frame);
  }, [tv, visible, dataReady]);

  const [nativeDefault] = useSetting(settings.performance.nativeHome);
  const playback = usePlayback();
  const [handoff, setHandoff] = React.useState(false);
  const [nativeFailed, setNativeFailed] = React.useState(false);
  // A native shelf is a focus destination. Resolve optional feeds before
  // allocating their slots so an empty row cannot swallow OK or a hold.
  const liveEnabled = !!useLiveTvShown(true) && !homePrefs.hidden.includes('live');
  const liveRow = useHomeChannels(liveEnabled);
  const upcoming = useUpcoming(!homePrefs.hidden.includes('upcoming') && !noCatalogs);
  const upcomingItems = React.useMemo(() => upcoming.data?.Items?.filter(item =>
    !selectedPremieres.some(premiere => samePremiereEpisode(item, premiere, series))) ?? EMPTY_ITEMS,
    [upcoming.data, selectedPremieres, series]);
  React.useEffect(() => appBridge()?.subscribe(message => {
    if (message.type === 'tiviate-state') setGuideOpen(message.open);
    if (message.type === 'app-resumed') { setGuideOpen(false); setNativeFailed(false); }
  }), []);
  React.useEffect(() => { setNativeFailed(false); }, [visible, nativeDefault]);
  React.useEffect(() => {
    if (!handoff) return;
    if (!visible || playback) { setHandoff(false); return; }
    if (guideOpen) return;
    // Do not reopen over a picker, a context menu, or a paused WebView.
    return watchNativeOverlays(true, open => {
      if (canResumeNativeHome(guideOpen, document.hidden, open)) setHandoff(false);
    }, 350);
  }, [handoff,visible,playback,guideOpen]);
  const supported = nativeHomeEligible(tv, !!appBridge()?.version.includes('-nightly.hybrid.'), !!playback, nativeFailed);
  const selectResume = useEpisodeSelection(true, placement === 'continue' ? premiereIds : undefined);
  const selectNext = useEpisodeSelection(false);
  const selectPremiere = useEpisodeSelection(true, premiereIds);
  const pins = useNativePins(!!supported && visible && !!nativeDefault && !homePrefs.hidden.includes('pinned-shows'));
  const extras = useExtraShelves(warmTargets);
  if (supported && visible && nativeDefault && views.isSuccess) {
    const shelves: NativeShelf[] = [...extras.before];
    for (const id of homePrefs.order) {
      if (homePrefs.hidden.includes(id)) continue;
      if (id === 'pinned-shows' && pins.items.length) shelves.push(pins);
      if (id === 'resume' && continueItems.length)
        shelves.push({ id, title: t`Continue watching`, items: continueItems, select: selectResume, dropSeriesIds });
      if (id === 'next-up' && !mergeNextUp && nextItems?.length)
        shelves.push({ id, title: t`Next up`, items: nextItems, select: selectNext, dropSeriesIds });
      if (id === 'premieres' && placement === 'row' && premiereItems?.length)
        shelves.push({ id, title: t`Premieres`, items: premiereItems, select: selectPremiere, dropSeriesIds });
      if (id === 'live' && liveEnabled && liveRow.channels.length) shelves.push({ id, title: t`Live TV`, content: <LiveRow {...liveRow} /> });
      if (id === 'upcoming' && !noCatalogs && upcomingItems.some(item => item.Id)) shelves.push({ id, title: t`Upcoming`, content: <UpcomingRow items={upcomingItems} loading={upcoming.isLoading} /> });
    }
    shelves.push(...extras.after);
    for (const view of onHome) {
      if (view.Id) shelves.push({ id: 'view:' + view.Id, title: view.Name ?? '', view });
    }
    if (handoff || guideOpen) return null;
    if (shelves.length) return <NativeHome featured={heroItems} shelves={shelves} leave={() => setHandoff(true)} unavailable={() => setNativeFailed(true)} />;
  }

  const builtInRows: Record<HomeRow, React.ReactNode> = {
    resume: (
      <EpisodeRow
        id="resume"
        title={t`Continue watching`}
        items={continueItems}
        loading={continueLoading}
        premiereIds={placement === 'continue' ? premiereIds : undefined}
        dropSeriesIds={dropSeriesIds}
        action={
          <div className="flex items-center gap-2">
          <Button
            size="sm"
            intent="gray-subtle"
            className="rounded-full"
            leftIcon={<BiHistory />}
            onClick={() => navigate(to.history)}
          >
            <Trans>Activity</Trans>
          </Button>
          </div>
        }
      />
    ),
    'next-up': !mergeNextUp && (
      <EpisodeRow
        id="next-up"
        title={t`Next up`}
        items={nextItems}
        loading={nextLoading}
        dropSeriesIds={dropSeriesIds}
      />
    ),
    'pinned-shows': supportsPinnedShows(currentHost().name) && <PinnedShowsRow />,
    premieres: placement === 'row' && (
      <EpisodeRow
        id="premieres"
        title={t`Premieres`}
        items={premiereItems}
        loading={premieresLoading}
        premiereIds={premiereIds}
        dropSeriesIds={dropSeriesIds}
      />
    ),
    live: liveEnabled ? <LiveRow {...liveRow} /> : null,
    upcoming: <UpcomingRow items={upcomingItems} loading={upcoming.isLoading} />,
  };
  const rows = (
    <HomeRowDensity.Provider value={density}>
      {supportsHomeRows(currentHost().name) && <SmartHomeRows placement="before" />}
      {homePrefs.order.filter(id => !homePrefs.hidden.includes(id)).map(id => (
        <React.Fragment key={id}>{builtInRows[id]}</React.Fragment>
      ))}
      {supportsHomeRows(currentHost().name) && <>
        <SmartHomeRows placement="after" />
        <PersonalHomeRows />
        <RecommendationsRow known={warmTargets} />
      </>}
      {noCatalogs ? (
        <div className="flex flex-1 flex-col justify-center">
          <NoCatalogs />
        </div>
      ) : (
        onHome.map((view, i) => (
          <LibraryRow key={view.Id} view={view} first={i === 0} />
        ))
      )}
    </HomeRowDensity.Provider>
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
          data-density={density === 'standard' ? undefined : density}
          className={cn(rowSpacing, 'px-4 pb-16 pt-8 lg:ps-0 lg:pe-10')}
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
        data-density={density === 'standard' ? undefined : density}
        className={cn(
          rowSpacing,
          heroItems.length || heroLoading
            ? 'relative z-[1] px-4 pt-2 lg:ps-0 lg:pe-10'
            : ['relative z-[1] px-4 lg:ps-0 lg:pe-10', PAGE_TOP],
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
function useEpisodeSelection(stable: boolean, premiereIds?: ReadonlySet<string | null | undefined>) {
  const picker = useVersionPicker();
  const straight = useStraightPlay();
  const [continueAction] = useSetting(settings.interface.continueAction);
  const [premiereAction] = useSetting(settings.interface.premiereAction);
  function select(item: BaseItemDto) {
    const premiere = premiereIds?.has(item.Id);
    const cardAction = premiere && premiereAction !== 'auto' ? premiereAction : continueAction;
    const startMs = ticksToMs(item.UserData?.PlaybackPositionTicks);
    if (premiere && (futurePremiere(item, Date.now()) || item.LocationType === 'Virtual')) navigate(itemPath(item));
    else if (stable && cardAction === 'details') navigate(itemPath(item));
    else if (stable && cardAction === 'versions') picker.open(item, { startMs });
    else if (stable && cardAction === 'resume') picker.play(item, { startMs, forceStraight: true });
    else if (straight(item, startMs)) picker.play(item, { startMs });
    else navigate(versionsPath(item));
  }
  return select;
}

function EpisodeRow({
  id,
  title,
  items,
  loading,
  dropSeriesIds,
  action,
  premiereIds,
}: {
  id: string;
  premiereIds?: ReadonlySet<string | undefined | null>;
  action?: React.ReactNode;
  title: string;
  items: BaseItemDto[] | null | undefined;
  loading: boolean;
  dropSeriesIds: ReadonlyMap<string, string>;
}) {
  const { client } = useSession();
  const shown = usePageShown();
  const stable = id === 'resume' || id === 'premieres';
  const now = useNow(30_000, shown && !!premiereIds?.size);
  const app = supportsHomeRows(currentHost().name);
  const [nativeBrowse] = useSetting(settings.performance.hybridBrowse);
  const shell = appBridge();
  const hybrid = id === 'resume' && nativeBrowse && shown && shell?.tv &&
    shell.platform === 'android' && shell.version.includes('-nightly.hybrid.');
  const select = useEpisodeSelection(stable, premiereIds);
  return (
    <StableMediaRow
      shown={shown}
      stableCards={stable}
      id={id}
      title={title}
      shape="wide"
      loading={loading}
      action={hybrid && items?.length ? (
        <div className="flex items-center gap-2">
          <HybridBrowse items={items} title={title} select={select} />
          {action}
        </div>
      ) : action}
    >
      {items?.map((item) => {
        const left = remainingMs(item);
        const identity = stable ? continueKey(item) : item.Id;
        const premiere = premiereIds?.has(item.Id);
        const count = premiere ? premiereCount(item) : 0;
        const unaired = !!premiere && (futurePremiere(item, now) || item.LocationType === 'Virtual');
        const release = app && premiere ? episodeReleaseStatus(item, now) : undefined;
        return (
          <ItemMenu key={identity} item={item} dropSeriesId={item.Id ? dropSeriesIds.get(item.Id) : undefined}>
            <WideCard
              focusAddress={stable ? `continue:${identity}` : undefined}
              unavailable={unaired}
              onClick={() => select(item)}
              badge={premiere ? (
                <Badge size="sm" intent="gray-solid">
                  {unaired ? <Trans>Upcoming premiere</Trans> : count > 1 ? <Trans>Episodes 1–{count} available</Trans> : (item.ParentIndexNumber ?? 1) > 1 ? <Trans>Season premiere</Trans> : <Trans>Premiere</Trans>}
                </Badge>
              ) : undefined}
              endBadge={release ? <ReleaseStatusBadge status={release} /> : undefined}
              image={(width) =>
                landscapeUrls(client, item, { maxWidth: width })
              }
              title={itemTitle(item)}
              subtitle={itemSubtitle(item)}
              meta={
                premiere && item.PremiereDate ? dayLabel(item.PremiereDate) : left && progressOf(item) ? `${duration(left)} left` : undefined
              }
              progress={progressOf(item)}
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
function UpcomingRow({ items, loading }: { items: BaseItemDto[]; loading: boolean }) {
  const { client } = useSession();
  const app = supportsHomeRows(currentHost().name);
  const shown = usePageShown();
  const now = useNow(30_000, app && shown && !!items.length);
  const native = React.useContext(NativeTitles);
  if (native) return <>{native(items, loading)}</>;
  return (
    <MediaRow
      id="upcoming"
      title={t`Upcoming`}
      shape="wide"
      loading={loading}
      action={
        <Button
          size="sm"
          intent="gray-subtle"
          className="rounded-full"
          leftIcon={<BiCalendar />}
          onClick={() => navigate(to.calendar())}
        >
          <Trans>Calendar</Trans>
        </Button>
      }
    >
      {items?.map((item) => {
        // Upcoming remains a link to the title, even when a cached result has
        // reached release time. The badge reflects the metadata, not a stream check.
        const release = app && item.PremiereDate ? episodeReleaseStatus(item, now) : undefined;
        return (
          <ItemMenu key={item.Id} item={item}>
            <WideCard
              href={href(itemPath(item))}
              unavailable
              image={(width) => landscapeUrls(client, item, { maxWidth: width })}
              title={itemTitle(item)}
              subtitle={itemSubtitle(item)}
              badgeSide={release ? 'end' : undefined}
              badge={release ? <ReleaseStatusBadge status={release} /> :
                item.PremiereDate ? (
                  <Badge size="sm" intent="gray-solid">
                    {dayLabel(item.PremiereDate)}
                  </Badge>
                ) : undefined
              }
              meta={item.PremiereDate ? (release ? dayLabel(item.PremiereDate) : untilLabel(item.PremiereDate)) : undefined}
            />
          </ItemMenu>
        );
      })}
    </MediaRow>
  );
}

/** Favourite channels, then those played here lately, with what is on. */
function useHomeChannels(enabled: boolean) {
  const favourites = useChannelPages(FAVOURITES, {
    pageSize: ROW_PAGE,
    enabled,
  });
  const recent = useChannelPages(RECENT, { enabled });
  const channels = React.useMemo(() => {
    const seen = new Set<string>();
    return [favourites.data, recent.data]
      .flatMap((data) => data?.pages.flatMap((p) => p.Items ?? []) ?? [])
      .filter((c) => !!c.Id && !seen.has(c.Id!) && !!seen.add(c.Id!))
      .slice(0, ROW_PAGE);
  }, [favourites.data, recent.data]);
  return { channels, loading: favourites.isLoading || recent.isLoading };
}

function LiveRow({ channels, loading }: ReturnType<typeof useHomeChannels>) {
  const native = React.useContext(NativeTitles);
  const { client } = useSession();
  const picker = useVersionPicker();
  const visible = usePageShown() && channels.length > 0;
  const schedules = useSchedules([channels.map((c) => c.Id!)], { enabled: visible });
  const now = useNow(30_000, visible);
  if (native) return <>{native(channels.map(channel => {
    const programme = (schedules.get(channel.Id!) && airingAt(schedules.get(channel.Id!)!, now)) ??
      (channel.CurrentProgram && airingAt([channel.CurrentProgram], now));
    return { ...channel, nativeDetail: programme?.Name ?? '', nativeBadge: String(channel.ChannelNumber ?? ''),
      nativeProgress: programme ? airedShare(programme, now) * 100 : 0,
      nativeWide: programme ? posterUrl(client, programme, {maxWidth: 480}) : posterUrl(client, channel, {maxWidth: 240}) };
  }), loading, channel => { const original = channels.find(item => item.Id === channel.Id); if (original) { setLineup(channels); picker.play(original); } })}</>;
  return (
    <MediaRow
      id="live"
      title={t`Live TV`}
      shape="wide"
      loading={loading}
      action={
        <Button
          size="sm"
          intent="gray-subtle"
          className="rounded-full"
          leftIcon={<BiTv />}
          onClick={() => openLiveGuide(true)}
        >
          <Trans>All channels</Trans>
        </Button>
      }
    >
      {channels.map((channel) => (
        <ChannelCard
          key={channel.Id}
          channel={channel}
          onPlay={() => setLineup(channels)}
          programmes={schedules.get(channel.Id!)}
          now={now}
        />
      ))}
    </MediaRow>
  );
}

const LibraryRow = React.memo(function LibraryRow({ view, first }: { view: BaseItemDto; first: boolean }) {
  const { stock } = useServerInfo();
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
    />
  );
});
