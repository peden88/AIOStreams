import React from 'react';
import { t } from '@lingui/core/macro';
import { useQuery } from '@tanstack/react-query';
import { useSession } from '@/lib/jellyfin/session';
import { useKey, useSimilar } from '@/lib/jellyfin/queries';
import { useOwnHistory } from '@/lib/jellyfin/history';
import { useHiddenTitles } from '@/lib/jellyfin/use-hidden-titles';
import { usePinnedShows } from '@/lib/jellyfin/use-pinned-shows';
import { usePersonalLists, useListItems, useRecommendationFeedback, useExcludedGenres, useLibraryStatuses, useFollowedSeries } from '@/lib/performance/use-personal-library';
import { genreExcluded,type PersonalList } from '@/lib/performance/personal-library';
import { useNear } from '@/hooks/use-in-view';
import { usePageShown } from '@/lib/page-shown';
import { useSmartRows } from '@/lib/performance/use-smart-rows';
import { smartRowItems, diverseRecommendationSeeds, recommendationItems, SMART_SAMPLE_LIMIT, type SmartRow } from '@/lib/performance/personalisation';
import { settings, useSetting } from '@/lib/settings';
import { cardImages, cardShape, animatedPosterOf } from '@/lib/artwork/urls';
import { itemSubtitle, progressOf } from '@/lib/format';
import { href, itemPath } from '@/lib/paths';
import type { BaseItemDto, BaseItemDtoQueryResult } from '@/lib/jellyfin/types';
import { MediaRow } from '@/components/media/media-row';
import { PosterCard } from '@/components/media/cards';
import { ItemMenu } from '@/components/media/item-menu';
import { CardPreviewHost } from '@/components/media/card-preview';

export const NativeTitles = React.createContext<null | ((items: BaseItemDto[], loading: boolean, select?: (item: BaseItemDto) => void) => React.ReactNode)>(null);

function TitleRow({id, title, items, loading, waiting, rowRef}: {
  id: string; title: string; items: BaseItemDto[]; loading: boolean; waiting?: boolean;
  rowRef: React.Ref<HTMLElement>;
}) {
  const {client} = useSession();
  const native = React.useContext(NativeTitles);
  if (native) return <>{native(items, loading)}</>;
  const landscape = items.length > 0 && items.filter(item => cardShape(item) === 'landscape').length > items.length / 2;
  return <CardPreviewHost>
    <MediaRow id={id} rowRef={rowRef} title={title} shape={landscape ? "wide" : "poster"} stableCards loading={loading} waiting={waiting}>
      {items.map(item => <ItemMenu key={item.Id} item={item}>
        <PosterCard href={href(itemPath(item))} shape={landscape ? 'landscape' : cardShape(item)}
          image={width => cardImages(client,item,landscape ? 'landscape' : cardShape(item),{maxWidth:width})}
          animated={animatedPosterOf(item)} title={item.Name ?? ''} subtitle={itemSubtitle(item)}
          itemType={item.Type} pinItem={item} watched={item.UserData?.Played} favourite={item.UserData?.IsFavorite}
          unwatched={item.UserData?.UnplayedItemCount ?? undefined} progress={progressOf(item)} />
      </ItemMenu>)}
    </MediaRow>
  </CardPreviewHost>;
}

function SmartShelf({row}: {row: SmartRow}) {
  const {client,user} = useSession();
  const {hidden} = useHiddenTitles();
  const {pins} = usePinnedShows();
  const shown = usePageShown();
  const [ref, visible] = useNear<HTMLElement>('400px', false);
  const near = !!React.useContext(NativeTitles) || visible;
  const pinned = row.source === 'pinned';
  const favourite = row.source === 'favourites';
  const [lists] = usePersonalLists();
  const [statuses] = useLibraryStatuses();
  const [following] = useFollowedSeries();
  const local = row.source === 'followed' || row.source.startsWith('list:') || row.source.startsWith('status:');
  const localTitles = row.source === 'followed' ? following : row.source.startsWith('status:')
    ? statuses.filter(s => s.status === row.source.slice(7))
    : lists.find(l => l.id === row.source.slice(5))?.items ?? [];
  const localResult = useListItems(local ? localTitles.slice(0,SMART_SAMPLE_LIMIT) : [], near && shown && local);
  const parent = favourite || pinned || local ? undefined : row.source.slice(row.source.indexOf(':') + 1);
  // One small result set per shelf. Rows with the same source share the same cache.
  const query = useQuery({
    queryKey: [...useKey(), 'smart-row-source', row.source],
    enabled: near && shown && !pinned && !local,
    staleTime: 5 * 60_000,
    meta: { cache: 'home' },
    queryFn: ({signal}) => client.get<BaseItemDtoQueryResult>('/Items', {
      userId:user.Id, ParentId:parent, Recursive:true, IncludeItemTypes:'Movie,Series',
      Filters:favourite ? 'IsFavorite' : undefined, Fields:'ProviderIds,DateCreated,SortName',
      Limit:SMART_SAMPLE_LIMIT,
    }, signal),
  });
  // Pinned metadata is retrieved in one bounded batch, not a schedule lookup per title.
  const ids = pins.flatMap(p => p.Id ? [p.Id] : []).slice(0, SMART_SAMPLE_LIMIT).sort();
  const pinDetails = useQuery({
    queryKey: [...useKey(), 'smart-row-pins', ids],
    enabled: near && shown && pinned && ids.length > 0,
    staleTime: 5 * 60_000,
    meta: {cache:'home'},
    queryFn: ({signal}) => client.get<BaseItemDtoQueryResult>('/Items', {
      userId:user.Id, Ids:ids.join(','), IncludeItemTypes:'Series', Fields:'ProviderIds,DateCreated,SortName', Limit:ids.length,
    }, signal),
  });
  const details = new Map((pinDetails.data?.Items ?? []).map(i => [i.Id,i]));
  const source = local ? localResult.items : pinned ? pins.slice(0,SMART_SAMPLE_LIMIT).map(p => details.get(p.Id) ?? p)
    : (query.data?.Items ?? []).slice(0,SMART_SAMPLE_LIMIT).filter(item => !favourite || item.UserData?.IsFavorite === true);
  const items = smartRowItems(source,row,hidden,Date.now());
  const loading = !near || (local ? localTitles.length > 0 && localResult.isLoading : pinned ? ids.length > 0 && pinDetails.isLoading : query.isLoading);
  return <TitleRow id={'smart:' + row.id} title={row.name} items={items} loading={loading} waiting={!near} rowRef={ref}/>;
}

export function SmartHomeRows({placement}: {placement: SmartRow['placement']}) {
  const {rows} = useSmartRows();
  return <>{rows.filter(row => row.enabled && row.placement === placement).map(row => <SmartShelf key={row.id} row={row}/>)}</>;
}

export function RecommendationsRow({known}: {known: BaseItemDto[]}) {
  const [enabled] = useSetting(settings.interface.personalRecommendations);
  return enabled ? <RecommendationShelf known={known}/> : null;
}
function RecommendationShelf({known}: {known: BaseItemDto[]}) {
  const {hidden} = useHiddenTitles();
  const [ref, visible] = useNear<HTMLElement>('400px', false);
  const near = !!React.useContext(NativeTitles) || visible;
  const shown = usePageShown();
  const active = near && shown;
  const history = useOwnHistory(active);
  // The own-history fallback can return an unfiltered catalog on some servers.
  // Require explicit watched state and a real play date before using an entry.
  const watched = (history.data?.pages.slice(0,4).flatMap(page => page.items) ?? []).slice(0,200)
    .filter(entry => entry.played && (entry.lastPlayedAt ?? 0) > 0)
    .map(entry => entry.item);
  const [feedback] = useRecommendationFeedback();
  const [excludedGenres] = useExcludedGenres();
  const less = feedback.filter(f=>f.direction==='less');
  const more = feedback.filter(f=>f.direction==='more').slice().reverse();
  const [statuses] = useLibraryStatuses();
  const excluded = [...hidden,...less,...statuses.filter(s=>s.status==='dropped')];
  const seeds = diverseRecommendationSeeds(more,watched,excluded);
  const first = useSimilar(seeds[0]?.Id ?? '',active && !!seeds[0]?.Id,true);
  const second = useSimilar(seeds[1]?.Id ?? '',active && !!seeds[1]?.Id,true);
  const items = recommendationItems([first.data?.Items ?? [],second.data?.Items ?? []].map(rows=>rows.filter(i=>!genreExcluded(i,excludedGenres))),
    [...known,...watched,...statuses.filter(s=>s.status==='completed'||s.status==='watching')],excluded,Date.now());
  const loading = !near || history.isLoading || (!!seeds[0] && first.isLoading) || (!!seeds[1] && second.isLoading);
  return <TitleRow id="personal-recommendations" title={t`Recommended for you`} items={items} loading={loading} waiting={!near} rowRef={ref}/>;
}

function PersonalShelf({list}:{list:PersonalList}){
  const [ref, visible] = useNear<HTMLElement>('400px', false);
  const near = !!React.useContext(NativeTitles) || visible;
  const shown=usePageShown();
  const {hidden}=useHiddenTitles();
  const result=useListItems(list.items,near&&shown);
  const items=smartRowItems(result.items,{id:list.id,name:list.name,source:'favourites',filter:'all',sort:'source',limit:50,enabled:true,placement:'after'},hidden,Date.now());
  return <TitleRow id={'personal-list:'+list.id} title={list.name} items={items}
    loading={!near||(list.items.length>0&&result.isLoading)} waiting={!near} rowRef={ref}/>;
}
export function PersonalHomeRows(){
  const [lists]=usePersonalLists();
  return <>{lists.filter(l=>l.home&&l.items.length>0).map(list=><PersonalShelf key={list.id} list={list}/>)}</>;
}

export function useExtraShelves(known: BaseItemDto[]) {
  const { rows } = useSmartRows();
  const [lists] = usePersonalLists();
  const [recommend] = useSetting(settings.interface.personalRecommendations);
  const smart = (placement: SmartRow['placement']) => rows.filter(row => row.enabled && row.placement === placement)
    .map(row => ({id:'smart:'+row.id, title:row.name, content:<SmartShelf row={row}/>}));
  const after = smart('after');
  for (const list of lists.filter(l=>l.home && l.items.length))
    after.push({id:'personal-list:'+list.id, title:list.name, content:<PersonalShelf list={list}/>});
  if (recommend) after.push({id:'personal-recommendations', title:t`Recommended for you`, content:<RecommendationShelf known={known}/>});
  return { before: smart('before'), after };
}
