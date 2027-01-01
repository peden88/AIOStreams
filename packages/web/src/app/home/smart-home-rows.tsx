import React from 'react';
import { t } from '@lingui/core/macro';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@aiostreams/ui/button';
import { cardImages, cardShape, animatedPosterOf, landscapeUrls } from '@/lib/artwork/urls';
import { PosterCard, WideCard } from '@/components/media/cards';
import { ItemMenu } from '@/components/media/item-menu';
import { useNear } from '@/hooks/use-in-view';
import { useSession } from '@/lib/jellyfin/session';
import { usePageShown } from '@/lib/page-shown';
import { usePlayback } from '@/lib/playback/session';
import { useNow } from '@/features/live-tv/live-tv';
import { useCalendar, useGenres, useKey, needsGenre, defaultGenre } from '@/lib/jellyfin/queries';
import type { BaseItemDto, BaseItemDtoQueryResult } from '@/lib/jellyfin/types';
import { usePinnedSchedules } from '@/lib/jellyfin/use-pinned-shows';
import { useReleaseOffsets } from '@/lib/jellyfin/use-release-offsets';
import { pinnedStatus } from '@/lib/jellyfin/pinned-shows';
import { hiddenProfileKey } from '@/lib/jellyfin/hidden-titles';
import { storage } from '@/lib/storage';
import { href, itemPath, navigate, to } from '@/lib/paths';
import { progressOf, itemSubtitle, itemTitle, dayLabel } from '@/lib/format';
import { useSmartRows, useSmartLibrary } from '@/lib/performance/use-smart-rows';
import { smartRowItems, smartDateRange, SMART_SAMPLE_LIMIT, SMART_SAMPLE_PAGES, type SmartRow } from '@/lib/performance/personalisation';
import { appSyncAvailable } from '@/lib/settings/app-sync';
import { StableMediaRow } from './stable-media-row';
import { smartRequestGate } from '@/lib/performance/smart-request-gate';

const request = smartRequestGate();

export function SmartHomeRows({ placement, views }: { placement: SmartRow['placement']; views: BaseItemDto[] }) {
  return appSyncAvailable() ? <InstalledRows placement={placement} views={views} /> : null;
}

function InstalledRows({ placement, views }: { placement: SmartRow['placement']; views: BaseItemDto[] }) {
  const { rows } = useSmartRows();
  const shown = usePageShown();
  const playing = usePlayback();
  const key = useKey();
  const query = useQueryClient();
  const active = shown && !playing;
  React.useEffect(() => {
    if (!active) void query.cancelQueries({ queryKey: [...key, 'smart-home'] });
  }, [active, query, key]);
  return <>{rows.filter(row => row.enabled && row.placement === placement).map(row =>
    <SmartHomeRow key={row.id} row={row} views={views} active={active} shown={shown} />)}</>;
}

function SmartHomeRow({ row, views, active, shown }: {row: SmartRow; views: BaseItemDto[]; active: boolean; shown: boolean}) {
  const [ref, near] = useNear<HTMLElement>('250px');
  const { client, user } = useSession();
  const key = useKey();
  const enabled = active && near;
  const now = useNow(60_000, enabled);
  const { lists, followed, statuses } = useSmartLibrary();
  const pinned = row.source === 'pinned';
  const calendar = row.source === 'calendar';
  const viewId = row.source.startsWith('view:') ? row.source.slice(5) : undefined;
  const view = views.find(v => v.Id === viewId);
  const parentId = viewId ?? (row.source.startsWith('collection:') ? row.source.slice(11) : undefined);
  const favourites = row.source === 'favourites';
  const required = !!view && needsGenre(view);
  const genres = useGenres(enabled && required ? viewId! : '');
  const genreId = required
    ? (genres.data?.Items?.find(item => row.genre && item.Name?.toLowerCase() === row.genre.toLowerCase()) ??
      defaultGenre(genres.data?.Items, true))?.Id : undefined;

  const ids = React.useMemo(() => row.source === 'followed' ? followed.map(x => x.Id) :
    row.source.startsWith('status:') ? statuses.filter(x => x.status === row.source.slice(7)).map(x => x.Id) :
    row.source.startsWith('list:') ? lists.find(x => x.id === row.source.slice(5))?.items.map(x => x.Id) ?? [] : [],
  [row.source, followed, statuses, lists]);
  const isIdSource = row.source === 'followed' || row.source.startsWith('status:') || row.source.startsWith('list:');
  const hasSource = favourites || (!!parentId && (!viewId || !!view)) || ids.length > 0;
  const types = row.kind === 'all' ? 'Movie,Series' : row.kind;
  const sortBy = ({ release: 'PremiereDate', soonest: 'PremiereDate', added: 'DateCreated', rating: 'CommunityRating', name: 'SortName' } as Record<string,string>)[row.sort];
  // Every request is scoped to the user, never resolves stream versions, and is
  // shared by rows with the same source/filter. No scan of every catalog.
  const data = useQuery({
    queryKey: [...key, 'smart-home', parentId, favourites, ids, types, genreId, sortBy, row.sort === 'soonest' || row.sort === 'name'],
    enabled: enabled && !calendar && !pinned && hasSource && (!required || !!genreId),
    staleTime: 5 * 60_000,
    refetchInterval: enabled ? 5 * 60_000 : false,
    refetchIntervalInBackground: false,
    gcTime: 10 * 60_000,
    retry: 1,
    queryFn: ({ signal }) => request(signal, async () => {
      const out: BaseItemDto[] = [];
      const seen = new Set<string>();
      for (let page = 0; page < SMART_SAMPLE_PAGES; page++) {
        if (signal.aborted) throw signal.reason;
        const chunk = ids.slice(page * SMART_SAMPLE_LIMIT, (page + 1) * SMART_SAMPLE_LIMIT);
        if (isIdSource && !chunk.length) break;
        const result = await client.get<BaseItemDtoQueryResult>('/Items', {
          userId: user.Id, ParentId: parentId, Ids: isIdSource ? chunk.join(',') : undefined,
          IncludeItemTypes: types, Recursive: true, GenreIds: genreId,
          Fields: 'Genres,Tags,ProviderIds', Filters: favourites ? 'IsFavorite' : undefined,
          SortBy: sortBy, SortOrder: sortBy ? (row.sort === 'soonest' || row.sort === 'name' ? 'Ascending' : 'Descending') : undefined,
          StartIndex: isIdSource ? 0 : page * SMART_SAMPLE_LIMIT, Limit: SMART_SAMPLE_LIMIT,
          EnableTotalRecordCount: true,
        }, signal);
        const items = result.Items ?? [];
        const fresh = items.filter(i => i.Id && !seen.has(i.Id) && !!seen.add(i.Id));
        out.push(...fresh);
        if (!isIdSource && (!fresh.length || items.length < SMART_SAMPLE_LIMIT ||
            (result.TotalRecordCount != null && (page + 1) * SMART_SAMPLE_LIMIT >= result.TotalRecordCount))) break;
      }
      return out;
    }),
  });

  const pinData = usePinnedSchedules(enabled && pinned);
  const { offsets } = useReleaseOffsets();
  // Share existing raw schedules; unverified/virtual episodes never count as ready.
  const pinItems = React.useMemo(() => {
    if (!pinned) return {items: [] as BaseItemDto[], ready: new Map<string, number>()};
    const schedules = new Map(pinData.schedules?.map(s => [s.offset.series.Id, s]));
    const ready = new Map<string, number>();
    const items = pinData.pins.map(pin => {
      const schedule = schedules.get(pin.Id);
      const status = pinnedStatus(schedule, offsets, now);
      if (pin.Id && status.kind === 'ready') ready.set(pin.Id, status.readyCount ?? 1);
      return schedule?.series ? {...schedule.series, Id: pin.Id} : pin;
    });
    return { items, ready };
  }, [pinned, pinData.pins, pinData.schedules, offsets, now]);

  const range = smartDateRange(row.window, now) ?? smartDateRange('today', now)!;
  // Stable day boundaries avoid changing the query key every minute; local
  // rules subsequently enforce the exact current instant.
  const from = new Date(range[0]); from.setHours(0,0,0,0);
  const until = new Date(range[1] - 1); until.setHours(23,59,59,999);
  const airing = useCalendar(from, until, enabled && calendar, 5 * 60_000);
  const hidden = storage.get<BaseItemDto[]>(hiddenProfileKey(client.base, user.Id!)) ?? [];
  const items = near ? smartRowItems(calendar ? airing.data?.Items ?? [] : pinned ? pinItems.items : data.data ?? [],
    row, Array.isArray(hidden) ? hidden : [], now, pinItems.ready) : [];
  const error = calendar ? airing.isError : !pinned && data.isError;
  const loading = !near || (calendar ? airing.isLoading : pinned ? pinData.loading && !pinData.schedules :
    data.isLoading || (required && genres.isLoading));
  const wide = calendar || pinned || row.kind === 'Episode';

  if (error && !items.length && near) return <div className="space-y-2">
    <h2 className="font-semibold">{row.name}</h2>
    <Button size="sm" intent="gray-subtle" onClick={() => void (calendar ? airing.refetch() : data.refetch())}>{t`Retry smart row`}</Button>
  </div>;
  return <StableMediaRow id={`smart:${row.id}`} shown={shown} stableCards rowRef={ref}
    title={row.name} shape={wide ? 'wide' : 'poster'} loading={loading} waiting={!near}
    action={<Button size="sm" intent="gray-subtle" onClick={() => navigate(to.settings('browsing'))}>{t`Manage rows`}</Button>}>
    {items.map(item => {
      const ready = pinItems.ready.get(item.Id!) ?? 0;
      return <ItemMenu key={item.Id} item={item} upcomingPremiere={calendar && (item.LocationType === 'Virtual' || Date.parse(item.PremiereDate ?? '') > now)}>
        {wide ? <WideCard href={href(itemPath(item))} portraitImage={width => cardImages(client,item,'poster',{maxWidth:width})} image={width => landscapeUrls(client,item,{maxWidth:width})}
          title={itemTitle(item)} subtitle={itemSubtitle(item)} progress={progressOf(item)}
          unavailable={calendar && (item.LocationType === 'Virtual' || Date.parse(item.PremiereDate ?? '') > now)}
          meta={pinned ? (ready ? t`${ready} ready` : undefined) : item.PremiereDate ? dayLabel(item.PremiereDate) : undefined} />
        : <PosterCard href={href(itemPath(item))} shape={cardShape(item)}
          image={width => cardImages(client, item, cardShape(item), {maxWidth: width})}
          animated={animatedPosterOf(item)} title={itemTitle(item)} subtitle={itemSubtitle(item)}
          itemType={item.Type} watched={item.UserData?.Played} favourite={item.UserData?.IsFavorite}
          unwatched={item.UserData?.UnplayedItemCount ?? undefined} progress={progressOf(item)} />}
      </ItemMenu>;
    })}
  </StableMediaRow>;
}
