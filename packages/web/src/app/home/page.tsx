import { PinnedShowsRow } from './pinned-shows-row';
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
import { landscapeUrls } from '@/lib/artwork/urls';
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
import { MediaRow } from '@/components/media/media-row';
import { ItemsRow, ROW_PAGE } from '@/components/media/items-row';
import { ChannelCard } from '@/features/live-tv/channel-card';
import {
  FAVOURITES,
  RECENT,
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
import { currentHost } from '@/lib/hosts';
import { useContinueWatching, usePremierePreferences } from '@/lib/jellyfin/use-continue-watching';
import { continueKey, futurePremiere, samePremiereEpisode, premiereCount, type SeriesLookup } from '@/lib/jellyfin/continue-watching';
import { usePageShown } from '@/lib/page-shown';
import { focusOn } from '@/lib/input';
import { navigationRowChanged, remember } from '@/lib/input/focus';
import { findHomeWatchCard, rowOrderChanged } from '@/lib/input/row-navigation';

const HERO_ITEMS = 8;
const HERO_MAX = 10;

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
  const { placement, options: premiereOptions } = usePremierePreferences();
  const { items: continueItems, loading: continueLoading, premiereIds, premiereItems,
    premieresLoading, selectedPremieres, nextItems, nextLoading, series, dropSeriesIds } =
    useContinueWatching(resume, nextUp, mergeNextUp, placement, premiereOptions);
  const warmTargets = React.useMemo(() => mergeRows(resume.data?.Items, nextUp.data?.Items), [resume.data, nextUp.data]);
  useWatchedTitleWarmup(warmTargets);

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
  const canFollow = pointer || !!currentHost().tv;
  const follow = heroMode !== 'rotate' && canFollow;

  const rows = (
    <>
      <EpisodeRow
        id="resume"
        title={t`Continue watching`}
        items={continueItems}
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
          items={nextItems}
          loading={nextLoading}
          dropSeriesIds={dropSeriesIds}
        />
      )}
      {supportsPinnedShows(currentHost().name) && <PinnedShowsRow />}
      {placement === 'row' && (
        <EpisodeRow
          id="premieres"
          title={t`Premieres`}
          items={premiereItems}
          loading={premieresLoading}
          premiereIds={premiereIds}
          dropSeriesIds={dropSeriesIds}
        />
      )}
      <LiveRow />
      <UpcomingRow premieres={selectedPremieres} series={series} />
      {noCatalogs ? (
        <div className="flex flex-1 flex-col justify-center">
          <NoCatalogs />
        </div>
      ) : (
        onHome.map((view, i) => (
          <LibraryRow key={view.Id} view={view} first={i === 0} />
        ))
      )}
    </>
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

/** React may blur an element when its keyed DOM node is moved. Capture the
 * active card before the DOM commit, and restore only that row's focus if it
 * moved. Never steal focus from another row, a dialog or a hidden page. */
class ContinueMediaRow extends React.Component<
  React.ComponentProps<typeof MediaRow> & { shown: boolean }
> {
  private row = React.createRef<HTMLElement>();

  getSnapshotBeforeUpdate() {
    const active = document.activeElement;
    if (!this.props.shown || !this.props.stableCards || !this.row.current?.contains(active)) return null;
    const address = active?.getAttribute('data-href');
    const index = active?.closest('[data-row-index]')?.getAttribute('data-row-index');
    return address && index !== null && index !== undefined ? { address, index } : null;
  }

  componentDidUpdate(
    previous: Readonly<React.ComponentProps<typeof MediaRow> & { shown: boolean }>,
    _state: Readonly<unknown>,
    snapshot: { address: string; index: string } | null
  ) {
    const row = this.row.current;
    // A hidden Home page may reorder while the player is open. Reset the
    // reversal shortcut even if there is no active card to restore yet.
    if (row && this.props.stableCards) {
      const keys = (children: React.ReactNode) => React.Children.toArray(children)
        .map((child, index) => React.isValidElement(child) ? child.key ?? index : index);
      if (rowOrderChanged(keys(previous.children), keys(this.props.children)))
        navigationRowChanged(row);
    }
    if (!snapshot || !this.props.shown || row?.closest('[inert]')) return;
    // A played premiere can move into Continue Watching in the same commit.
    const local = row && Array.from(row.querySelectorAll<HTMLElement>('[data-href]'))
      .find((el) => el.getAttribute('data-href') === snapshot.address);
    const target = local || findHomeWatchCard(snapshot.address);
    const active = document.activeElement;
    if (!target || (active !== document.body && active !== target && active !== null)) return;
    const index = target.closest('[data-row-index]')?.getAttribute('data-row-index');
    if (local && index === snapshot.index && active === target) return;
    if (!target.getClientRects().length) return;
    // NativeRow's focus handler normally reveals the card. A moved, still
    // focused element does not send another focusin, so reveal it explicitly.
    target.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
    focusOn(target);
    remember(target);
  }

  render() {
    const { shown: _shown, ...props } = this.props;
    return <MediaRow {...props} rowRef={this.row} />;
  }
}

/**
 * Resume points and next episodes play from the row, or list their versions
 * on their own page, which stays behind.
 */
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
  const picker = useVersionPicker();
  const straight = useStraightPlay();
  const [continueAction] = useSetting(settings.interface.continueAction);
  const [premiereAction] = useSetting(settings.interface.premiereAction);
  const shown = usePageShown();
  const stable = id === 'resume' || id === 'premieres';
  const now = useNow(30_000, shown && !!premiereIds?.size);
  return (
    <ContinueMediaRow
      shown={shown}
      stableCards={stable}
      id={id}
      title={title}
      shape="wide"
      loading={loading}
      action={action}
    >
      {items?.map((item) => {
        const left = remainingMs(item);
        const identity = stable ? continueKey(item) : item.Id;
        const premiere = premiereIds?.has(item.Id);
        const count = premiere ? premiereCount(item) : 0;
        const unaired = !!premiere && (futurePremiere(item, now) || item.LocationType === 'Virtual');
        const cardAction = premiere && premiereAction !== 'auto' ? premiereAction : continueAction;
        return (
          <ItemMenu key={identity} item={item} dropSeriesId={item.Id ? dropSeriesIds.get(item.Id) : undefined}>
            <WideCard
              focusAddress={stable ? `continue:${identity}` : undefined}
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
    </ContinueMediaRow>
  );
}

/**
 * Episodes of shows in progress airing soon, grouped by day. They open their
 * show, having nothing to play yet.
 */
function UpcomingRow({ premieres, series }: { premieres: BaseItemDto[]; series: SeriesLookup }) {
  const { client } = useSession();
  const upcoming = useUpcoming();
  const items = upcoming.data?.Items?.filter(item =>
    !premieres.some(premiere => samePremiereEpisode(item, premiere, series)));
  return (
    <MediaRow
      id="upcoming"
      title={t`Upcoming`}
      shape="wide"
      loading={upcoming.isLoading}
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
      {items?.map((item) => (
        <ItemMenu key={item.Id} item={item}>
          <WideCard
            href={href(itemPath(item))}
            unavailable
            image={(width) => landscapeUrls(client, item, { maxWidth: width })}
            title={itemTitle(item)}
            subtitle={itemSubtitle(item)}
            badge={
              item.PremiereDate ? (
                <Badge size="sm" intent="gray-solid">
                  {dayLabel(item.PremiereDate)}
                </Badge>
              ) : undefined
            }
            meta={item.PremiereDate ? untilLabel(item.PremiereDate) : undefined}
          />
        </ItemMenu>
      ))}
    </MediaRow>
  );
}

/** Favourite channels, then those played here lately, with what is on. */
function LiveRow() {
  const enabled = useLiveTvShown(true);
  const favourites = useChannelPages(FAVOURITES, {
    pageSize: ROW_PAGE,
    enabled,
  });
  const recent = useChannelPages(RECENT, { enabled });
  const channels = React.useMemo(() => {
    const seen = new Set<string>();
    return [favourites.data, recent.data]
      .flatMap((data) => data?.pages.flatMap((p) => p.Items ?? []) ?? [])
      .filter((c) => !seen.has(c.Id!) && !!seen.add(c.Id!))
      .slice(0, ROW_PAGE);
  }, [favourites.data, recent.data]);
  const schedules = useSchedules([channels.map((c) => c.Id!)]);
  const now = useNow();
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
          onPlay={() => setLineup(channels)}
          programmes={schedules.get(channel.Id!)}
          now={now}
        />
      ))}
    </MediaRow>
  );
}

function LibraryRow({ view, first }: { view: BaseItemDto; first: boolean }) {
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
}
