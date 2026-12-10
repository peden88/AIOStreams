import { currentHost } from '@/lib/hosts';
import { PersonalLibrary } from './personal-library';
import { supportsVisualPolish } from '@/lib/performance/visual-polish';
import { hideWatchedTitles } from '@/lib/performance/v412';
import { settings, useSetting } from '@/lib/settings';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import React from 'react';
import { BiShuffle } from 'react-icons/bi';
import { Button } from '@aiostreams/ui/button';
import { Skeleton } from '@aiostreams/ui/skeleton';
import { LuffyError } from '@aiostreams/ui/shared/luffy-error';
import { useSession } from '@/lib/jellyfin/session';
import { useItemPages } from '@/lib/jellyfin/queries';
import {
  FAVOURITES,
  useChannelPages,
  useLiveTvShown,
  useNow,
  useSchedules,
} from '@/features/live-tv/live-tv';
import { useInView } from '@/hooks/use-in-view';
import { useSearchParam } from '@/hooks/use-search-param';
import { PageBody, PageHeader } from '@/components/shell/page';
import { PillTabs } from '@/components/pill-tabs';
import { MixedGrid } from '@/components/media/mixed-grid';
import { CardGrid } from '@/components/media/media-row';
import { ChannelCard } from '@/features/live-tv/channel-card';
import { BATCH } from '@/features/live-tv/channel-list';
import { openRandom } from '@/components/media/random-pick';
import {
  SORTS,
  SortPicker,
  useSortParam,
  type SortKey,
} from '@/components/media/sort-picker';

const KINDS = [
  {
    value: 'Movie,Series',
    get label() {
      return t`All`;
    },
  },
  {
    value: 'Movie',
    get label() {
      return t`Movies`;
    },
  },
  {
    value: 'Series',
    get label() {
      return t`Shows`;
    },
  },
];

/* eslint-disable-next-line lingui/no-unlocalized-strings -- Jellyfin's item type */
const CHANNELS = 'TvChannel';

const FAVOURITE_SORTS: SortKey[] = ['added', 'name', 'released', 'rating'];

export function FavouritesPage({ kind }: { kind?: string }) {
  const { client } = useSession();
  const app = supportsVisualPolish(currentHost().name);
  const [library,setLibrary] = React.useState(false);
  const live = useLiveTvShown();
  const kinds = live
    ? [...KINDS, { value: CHANNELS, label: t`Channels` }]
    : KINDS;
  const types = kinds.find((k) => k.value === kind)?.value ?? KINDS[0].value;
  const channels = types === CHANNELS;
  const [, setKind] = useSearchParam('kind');
  const [sort, setSort] = useSortParam(FAVOURITE_SORTS, 'added');
  const [hideWatched] = useSetting(settings.interface.hideWatchedLibrary);
  const filtered = supportsVisualPolish(currentHost().name) && hideWatched;
  const pages = useItemPages('', {
    filter: 'favorite',
    types,
    recursive: true,
    enabled: !channels && !library,
    sortBy: SORTS[sort.key],
    descending: sort.descending,
  });
  const items = pages.data?.pages.flatMap((p) => p.Items ?? []) ?? [];
  const visible = hideWatchedTitles(items, filtered);
  const sentinel = useInView<HTMLDivElement>(
    () => {
      if (pages.hasNextPage && !pages.isFetchingNextPage)
        void pages.fetchNextPage();
    },
    '800px',
    [pages.data?.pages.length, items.length, types, filtered]
  );

  return (
    <PageBody>
      <div className="space-y-6">
        <PageHeader
          title={app ? t`My Library` : t`Favourites`}
          actions={
            !channels && !library && (
              <>
                <SortPicker
                  keys={FAVOURITE_SORTS}
                  value={sort}
                  onChange={setSort}
                />
                {!!items.length && !filtered && (
                  <Button
                    data-ui="random-pick"
                    size="sm"
                    intent="gray-subtle"
                    className="rounded-full"
                    leftIcon={<BiShuffle />}
                    onClick={() => openRandom({ kind: 'favourite', types })}
                  >
                    <Trans>Random pick</Trans>
                  </Button>
                )}
              </>
            )
          }
        />
        {app && <div className="flex flex-wrap gap-2">
          <Button size="sm" intent={!library?'white':'gray-outline'} onClick={()=>setLibrary(false)}><Trans>Favourites</Trans></Button>
          <Button size="sm" intent={library?'white':'gray-outline'} onClick={()=>setLibrary(true)}><Trans>Personal library</Trans></Button>
        </div>}
        {library && app ? <PersonalLibrary favourites={items}/> : <>
        <PillTabs
          name="kind"
          options={kinds}
          value={types}
          onChange={(next) =>
            setKind(next === KINDS[0].value ? undefined : next)
          }
        />
        {channels ? (
          <FavouriteChannels />
        ) : pages.isError ? (
          <LuffyError title={t`Could not load your favourites`} />
        ) : (
          <>
            <div data-nav-start>
              <MixedGrid
                items={visible}
                client={client}
                loading={pages.isLoading}
              />
            </div>
            {!pages.isLoading && !pages.hasNextPage && !visible.length && (
              <p className="text-[--muted]">
                {filtered ? t`No unwatched favourites.` : t`Nothing marked as a favourite yet.`}
              </p>
            )}
          </>
        )}
        {pages.isFetchingNextPage && (
          <Skeleton className="h-40 w-full rounded-xl" />
        )}
        <div ref={sentinel} />
        </>}
      </div>
    </PageBody>
  );
}

function FavouriteChannels() {
  const pages = useChannelPages(FAVOURITES);
  const channels = React.useMemo(
    () => pages.data?.pages.flatMap((p) => p.Items ?? []) ?? [],
    [pages.data]
  );
  const batches = React.useMemo(() => {
    const ids = channels.map((c) => c.Id!);
    return Array.from({ length: Math.ceil(ids.length / BATCH) }, (_, i) =>
      ids.slice(i * BATCH, (i + 1) * BATCH)
    );
  }, [channels]);
  const schedules = useSchedules(batches);
  const now = useNow();
  const sentinel = useInView<HTMLDivElement>(
    () => {
      if (pages.hasNextPage && !pages.isFetchingNextPage)
        void pages.fetchNextPage();
    },
    '800px',
    [channels.length]
  );
  if (pages.isError)
    return <LuffyError title={t`Could not load your favourites`} />;
  return (
    <>
      <div data-nav-start>
        <CardGrid shape="wide">
          {channels.map((channel) => (
            <ChannelCard
              key={channel.Id}
              channel={channel}
              programmes={schedules.get(channel.Id!)}
              now={now}
            />
          ))}
        </CardGrid>
      </div>
      {!pages.isLoading && !channels.length && (
        <p className="text-[--muted]">
          <Trans>No favourite channels yet.</Trans>
        </p>
      )}
      <div ref={sentinel} />
    </>
  );
}
