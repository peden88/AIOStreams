import React from 'react';
import { t } from '@lingui/core/macro';
import { BiCheck, BiSolidHeart, BiPin } from 'react-icons/bi';
import { Skeleton } from '@aiostreams/ui/skeleton';
import { Anchor } from '@/components/anchor';
import { Artwork, ProgressBar } from './cards';
import { ItemMenu } from './item-menu';
import { NearCell } from './near-cell';
import { cardImages } from '@/lib/artwork/urls';
import { href, itemPath } from '@/lib/paths';
import { itemSubtitle, progressOf } from '@/lib/format';
import { usePinnedShows } from '@/lib/jellyfin/use-pinned-shows';
import { isPinnedShow } from '@/lib/jellyfin/pinned-shows';
import { settings, useSetting } from '@/lib/settings';
import type { BaseItemDto } from '@/lib/jellyfin/types';
import type { JellyfinClient } from '@/lib/jellyfin/client';

export function LibraryList({items,client,loading}: {items:BaseItemDto[]; client:JellyfinClient; loading?:boolean}) {
  const height = React.useRef(0);
  const {pins} = usePinnedShows();
  const [showPinned] = useSetting(settings.interface.posterPinned);
  const [showWatched] = useSetting(settings.interface.posterWatched);
  const [showFavourite] = useSetting(settings.interface.posterFavourite);
  const [showProgress] = useSetting(settings.interface.posterProgress);
  const [showUnwatched] = useSetting(settings.interface.posterUnwatched);
  return <div data-ui="library-list" data-nav-group className="space-y-2">
    {loading && Array.from({length:6},(_,i)=><Skeleton key={i} className="h-24 w-full rounded-xl"/>)}
    {items.map((item,i)=>{
      const progress = progressOf(item);
      const unwatched = item.UserData?.UnplayedItemCount;
      return <NearCell key={item.Id} first={i < 12} height={height} estimate="h-24">
        <ItemMenu item={item}>
          <Anchor href={href(itemPath(item))} data-ui="library-list-item" data-focus="own"
            className="flex h-24 items-center gap-3 rounded-xl border border-white/5 bg-white/5 p-2 text-start hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white">
            <div className="relative h-full w-14 shrink-0 overflow-hidden rounded-md bg-gray-900">
              <Artwork src={width=>cardImages(client,item,'poster',{maxWidth:width})} alt=""/>
              {showProgress && progress != null && progress > 0 && <ProgressBar percent={progress}/>}
            </div>
            <div className="min-w-0 flex-1">
              <p className="line-clamp-2 break-words text-sm font-semibold" title={item.Name ?? ''}>{item.Name}</p>
              <p className="truncate text-xs text-[--muted]">{itemSubtitle(item)}</p>
              {!!item.Genres?.length && <p className="truncate text-xs text-[--muted]">{item.Genres.slice(0,3).join(' · ')}</p>}
            </div>
            <div className="flex shrink-0 items-center gap-2 text-sm tabular-nums">
              {typeof item.CommunityRating === 'number' && <span title={t`Rating`}>{item.CommunityRating.toFixed(1)}</span>}
              {showPinned && isPinnedShow(item,pins) && <BiPin title={t`Pinned show`} className="text-green-400"/>}
              {showFavourite && item.UserData?.IsFavorite && <BiSolidHeart title={t`Favourite`} className="text-rose-400"/>}
              {showWatched && item.UserData?.Played && <BiCheck title={t`Watched`} className="text-xl text-green-400"/>}
              {showUnwatched && !item.UserData?.Played && !!unwatched && <span data-ui="unwatched-count">{unwatched}</span>}
            </div>
          </Anchor>
        </ItemMenu>
      </NearCell>;
    })}
  </div>;
}
