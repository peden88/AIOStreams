import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import React from 'react';
import { flushSync } from 'react-dom';
import {
  BiArrowToTop,
  BiCast,
  BiCalendar,
  BiCheck,
  BiCheckDouble,
  BiDislike,
  BiDownload,
  BiHeart,
  BiInfoCircle,
  BiListPlus,
  BiListUl,
  BiPlay,
  BiPin,
  BiReset,
  BiShuffle,
  BiSkipNext,
  BiSolidHeart,
  BiTv,
} from 'react-icons/bi';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@aiostreams/ui/context-menu';
import {
  offersFavourite,
  useClearResume,
  useSetDropped,
  useSetFavorite,
  useSetPlayed,
  useSetPlayedUpTo,
} from '@/lib/jellyfin/watch-state';
import { useRemoteDevices } from '@/lib/jellyfin/history';
import { useFeature } from '@/lib/jellyfin/server-info';
import { openRemote } from '@/features/remote/remote-sheet';
import { supportsRemoteCommand, QUEUE_REMOTE } from '@/lib/remote/extended';
import { openRandom } from './random-pick';
import { openReleaseOffset } from './release-offset-dialog';
import { useHiddenTitles } from '@/lib/jellyfin/use-hidden-titles';
import { hiddenIdentity, isHiddenTitle } from '@/lib/jellyfin/hidden-titles';
import { useSession } from '@/lib/jellyfin/session';
import { loadReleaseSeries } from '@/lib/jellyfin/use-release-offsets';
import { supportsPinnedShows, pinnedIdentity, isPinnedShow, movePinnedShowFirst } from '@/lib/jellyfin/pinned-shows';
import { usePinnedShows } from '@/lib/jellyfin/use-pinned-shows';
import { currentHost } from '@/lib/hosts';
import {appBridge} from '@/lib/hosts/shell/bridge';
import {settings,useSetting} from '@/lib/settings';
import {pickMultiscreenChannel,selectionScope,useMultiscreenSelection} from '@/features/player/multiscreen-selection';
import {lastVersions} from '@/lib/playback/sources';
import { usePersonalLists, useRecommendationFeedback, useFollowedSeries, useLibraryStatuses } from '@/lib/performance/use-personal-library';
import { libraryTitle, toggleListTitle, setFeedback, MAX_LIST_ITEMS, MAX_FOLLOWED, toggleFollowedSeries, LIBRARY_STATUSES, setLibraryStatus } from '@/lib/performance/personal-library';
import { useQuery } from '@tanstack/react-query';
import { statusLabel } from '@/lib/performance/library-labels';
import { toast } from 'sonner';
import { episodeCode, itemTitle, ticksToMs } from '@/lib/format';
import { href, itemPath, navigate, to } from '@/lib/paths';
import {
  downloadsHost,
  useDownloadOf,
  useEpisodesToDownload,
  useMayDownload,
} from '@/lib/downloads';
import {
  useStraightPlay,
  useVersionPicker,
} from '@/features/versions/version-picker';
import { addressOf } from '@/lib/input/row-navigation';
import { beginRender } from '@/lib/performance/capture';
import { useFocusedTitlePrefetch } from '@/lib/jellyfin/queries';
import { useHeroTarget } from './hero';
import { useCardPreview } from './card-preview';
import { useArtTarget } from '@/lib/artwork/background';
import { openAddToPlaylist } from '@/features/playlists/playlists';
import { playable as canPlay } from '@/lib/playlists';
import { usingKeys } from '@/lib/input';
import type { BaseItemDto } from '@/lib/jellyfin/types';

function PlayEntries({ item }: { item: BaseItemDto }) {
  const picker = useVersionPicker();
  const resumeMs = ticksToMs(item.UserData?.PlaybackPositionTicks);
  const straight = useStraightPlay()(item, resumeMs);
  const devices = useRemoteDevices();
  return (
    <>
      <ContextMenuItem
        data-name="play"
        onSelect={() => picker.play(item, { startMs: resumeMs })}
      >
        <BiPlay /> {resumeMs ? t`Resume` : t`Play`}
      </ContextMenuItem>
      <ContextMenuItem
        data-name={straight ? 'choose-version' : 'play-now'}
        onSelect={() => picker.play(item, { startMs: resumeMs, held: true })}
      >
        {straight ? <BiListUl /> : <BiSkipNext />}
        {straight ? t`Choose a version` : t`Play straight away`}
      </ContextMenuItem>
      {!!devices.data?.length && (
        <ContextMenuItem
          data-name="play-on"
          onSelect={() => openRemote({ play: { item, startMs: resumeMs } })}
        >
          <BiCast /> <Trans>Play on another device</Trans>
        </ContextMenuItem>
      )}
      {!!devices.data?.some(d=>d.NowPlayingItem&&supportsRemoteCommand(d.SupportedCommands,QUEUE_REMOTE))&&<ContextMenuItem data-name="queue-on" onSelect={()=>openRemote({queue:{item,soon:true}})}><BiCast/> <Trans>Queue on another device</Trans></ContextMenuItem>}
    </>
  );
}

function DownloadEntry({
  item,
  playable,
}: {
  item: BaseItemDto;
  playable: boolean;
}) {
  const picker = useVersionPicker();
  const episodes = useEpisodesToDownload();
  const download = useDownloadOf(item.Id);
  const mayDownload = useMayDownload();
  if (!downloadsHost() || (!playable && item.Type !== 'Series')) return null;
  if (download)
    return (
      <ContextMenuItem
        data-name="downloads"
        onSelect={() => navigate(to.downloads)}
      >
        <BiDownload /> <Trans>See the download</Trans>
      </ContextMenuItem>
    );
  if (!mayDownload) return null;
  return (
    <ContextMenuItem
      data-name="download"
      onSelect={() =>
        item.Type === 'Series'
          ? void episodes(item.Id!).then(
              (items) => items.length && picker.download(items),
              () => toast.error(t`Could not list the episodes`)
            )
          : picker.download([item])
      }
    >
      <BiDownload />{' '}
      {item.Type === 'Series' ? t`Download the show` : t`Download`}
    </ContextMenuItem>
  );
}

interface PinnedActions {
  pin: BaseItemDto;
  next(): BaseItemDto | undefined;
  play(episode: BaseItemDto, versions?: boolean): void;
}

interface MenuTarget {
  item: BaseItemDto;
  /** Shown on the page the item opens, so it offers no way there. */
  onPage?: boolean;
  /** Opens the item's details, from a card that has them. */
  onDetails?: () => void;
  offerDrop?: boolean;
  /** The actual Next Up series, when a displayed episode is an alias. */
  dropSeriesId?: string;
  pinnedActions?: PinnedActions;
}

interface Point {
  clientX: number;
  clientY: number;
}

const OpenMenu = React.createContext<
  ((target: MenuTarget, at: Point, card?: Element) => void) | null
>(null);

/** Opens the menu from a list that draws its own rows. */
export const useOpenItemMenu = () => React.useContext(OpenMenu);

/** A phone's menu width, as `max-sm:w-60`, and the room kept beside it. */
const PHONE_MENU = 240 + 8;

/** The one menu all cards open, so a page of cards doesn't mount one each. */
const FocusPrefetch = React.createContext<ReturnType<
  typeof useFocusedTitlePrefetch
> | null>(null);

export function ItemMenuHost({ children }: { children: React.ReactNode }) {
  const prefetch = useFocusedTitlePrefetch();
  const [target, setTarget] = React.useState<MenuTarget | null>(null);
  const trigger = React.useRef<HTMLSpanElement>(null);
  const owner = React.useRef<Element>(undefined);
  // The card keeps its spoilers shown while focus is in its menu.
  const own = React.useCallback((card?: Element) => {
    owner.current?.removeAttribute('data-menu-open');
    owner.current = card;
    card?.setAttribute('data-menu-open', '');
  }, []);
  const open = React.useCallback(
    (next: MenuTarget, at: Point, card?: Element) => {
      flushSync(() => setTarget(next));
      own(card);
      // The menu opens beside the point and never slides, so a phone's point leaves it room.
      const clientX =
        innerWidth < 640
          ? Math.min(at.clientX, innerWidth - PHONE_MENU)
          : at.clientX;
      // The trigger places the menu where it was right clicked.
      trigger.current?.dispatchEvent(
        new MouseEvent('contextmenu', {
          bubbles: true,
          cancelable: true,
          clientX,
          clientY: at.clientY,
        })
      );
    },
    [own]
  );
  return (
    <OpenMenu.Provider value={open}>
      <FocusPrefetch.Provider value={prefetch}>
        {children}
      </FocusPrefetch.Provider>
      {/* Not modal: a modal menu turns the whole page's pointer events off and
          on, restyling every element as it opens and closes. */}
      <ContextMenu modal={false} onOpenChange={(on) => on || own()}>
        <ContextMenuTrigger ref={trigger} className="hidden" />
        {target && <ItemMenuContent {...target} />}
      </ContextMenu>
    </OpenMenu.Provider>
  );
}

let pressTimer = 0;

/** Right click, or a long press on touch, for what a card's item offers. */
export function ItemMenu({
  children,
  ...target
}: MenuTarget & { children: React.ReactNode }) {
  const heroTarget = useHeroTarget(target.item);
  const preview = useCardPreview(target.item);
  const art = useArtTarget(target.item);
  const open = React.useContext(OpenMenu);
  const prefetch = React.useContext(FocusPrefetch);
  const watched = {
    onClickCapture: (e: React.MouseEvent<HTMLElement>) => {
      if (target.onPage || !(e.target instanceof Element) || e.defaultPrevented ||
          e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const link = e.target.closest('a[href], a[data-href]');
      if (!link || !target.item.Id || addressOf(link) !== href(itemPath(target.item))) return;
      beginRender('title');
      if (target.item.Type === 'Series' || target.item.Type === 'Episode') beginRender('episodes');
      prefetch?.open(target.item);
    },
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
      heroTarget?.onPointerMove(e);
      preview?.onPointerMove(e);
      art?.onPointerMove(e);
    },
    onPointerLeave: () => {
      heroTarget?.onPointerLeave();
      preview?.onPointerLeave();
      art?.onPointerLeave();
    },
    onFocus: (e: React.FocusEvent<HTMLElement>) => {
      heroTarget?.onFocus();
      preview?.onFocus(e);
      art?.onFocus(e);
      if (!target.onPage) prefetch?.focus(target.item, e.currentTarget);
    },
    onBlur: (e: React.FocusEvent<HTMLElement>) => {
      if (!e.currentTarget.contains(e.relatedTarget))
        prefetch?.cancel(e.currentTarget);
      preview?.onBlur();
      art?.onBlur();
    },
  };
  if (!open) return <div {...watched}>{children}</div>;
  const endPress = (e: React.PointerEvent) => {
    if (e.pointerType !== 'mouse') window.clearTimeout(pressTimer);
  };
  return (
    <div
      {...watched}
      style={{ WebkitTouchCallout: 'none' }}
      onContextMenu={(e) => {
        window.clearTimeout(pressTimer);
        e.preventDefault();
        open(target, e, e.currentTarget);
      }}
      // Some touch browsers never send a long press as a right click.
      onPointerDown={(e) => {
        if (e.pointerType === 'mouse') return;
        window.clearTimeout(pressTimer);
        const card = e.currentTarget;
        const at = { clientX: e.clientX, clientY: e.clientY };
        pressTimer = window.setTimeout(
          () => card.isConnected && open(target, at, card),
          700
        );
      }}
      onPointerMove={(e) => {
        watched.onPointerMove(e);
        endPress(e);
      }}
      onPointerUp={endPress}
      onPointerCancel={endPress}
    >
      {children}
    </div>
  );
}

/** The menu is shared by all cards; only a packaged app mounts this entry. */
function PinShowEntry({ item }: { item: BaseItemDto }) {
  const { pins, setPinned } = usePinnedShows();
  const { client, user } = useSession();
  const series = pinnedIdentity(item)!;
  const parent = useQuery({
    queryKey: ['jf', client.base, user.Id, 'release-parent', series.Id],
    enabled: item.Type === 'Episode',
    staleTime: 5 * 60_000,
    retry: false,
    queryFn: async ({ signal }) => await loadReleaseSeries(client, user.Id!, series.Id!, signal) ?? null,
  });
  const target = item.Type === 'Episode' ? parent.data ?? item : item;
  const pinned = isPinnedShow(target, pins);
  return (
    <ContextMenuItem data-name="pin-show" disabled={item.Type === 'Episode' && !pinned && parent.isLoading}
      onSelect={() => setPinned(target, !pinned)}>
      <BiPin /> {pinned ? t`Unpin show` : t`Pin show`}
    </ContextMenuItem>
  );
}

/** Pinned row entries act on the displayed next episode, never the entire show.
 * Revalidate the episode ID before an action if metadata updated while open. */
function PinnedRowEntries({ actions }: { actions: PinnedActions }) {
  const { pins, update } = usePinnedShows();
  const markWatched = useSetPlayed();
  const episode = actions.next();
  const at = pins.findIndex(pin => pin.Id === actions.pin.Id);
  const act = (run: (current: BaseItemDto) => void) => {
    const current = actions.next();
    if (!current?.Id || current.Id !== episode?.Id) {
      toast.info(t`The next episode has changed. Open the menu again.`);
      return;
    }
    run(current);
  };
  const code = episodeCode(episode?.ParentIndexNumber, episode?.IndexNumber);
  return <>
    {!!episode?.Id && <>
      <ContextMenuItem data-name="pinned-play" onSelect={() => act(current => actions.play(current))}>
        <BiPlay /> {ticksToMs(episode.UserData?.PlaybackPositionTicks) > 0 ? t`Resume episode` : t`Play next episode`}
      </ContextMenuItem>
      <ContextMenuItem data-name="pinned-version" onSelect={() => act(current => actions.play(current, true))}>
        <BiListUl /> <Trans>Choose stream</Trans>
      </ContextMenuItem>
      <ContextMenuItem data-name="pinned-mark-watched" onSelect={() => act(current => markWatched.mutate({ itemId: current.Id!, played: true }))}>
        <BiCheck /> {code ? t`Mark ${code} watched` : t`Mark next episode watched`}
      </ContextMenuItem>
    </>}
    {at > 0 && <ContextMenuItem data-name="pinned-move-first" onSelect={() => update(current => movePinnedShowFirst(current, actions.pin))}>
      <BiArrowToTop /> <Trans>Move to front of pin order</Trans>
    </ContextMenuItem>}
  </>;
}

function ItemMenuContent({ item, onPage, onDetails, offerDrop, dropSeriesId, pinnedActions }: MenuTarget) {
  const { hidden, setHidden } = useHiddenTitles();
  const { client, user } = useSession();
  const isHidden = isHiddenTitle(item, hidden);
  const seriesMenu = currentHost().name === 'android-app' && currentHost().tv && item.Type === 'Series';
  const dropTarget = dropSeriesId ?? (seriesMenu ? item.Id : offerDrop ? item.SeriesId : undefined);
  const dropped = seriesMenu && item.Id === dropTarget && item.UserData?.Likes === false;
  const setPlayed = useSetPlayed();
  const setPlayedUpTo = useSetPlayedUpTo();
  const clearResume = useClearResume();
  const setFavorite = useSetFavorite();
  const setDropped = useSetDropped();
  const canDrop = useFeature('dropped');
  const playable = canPlay(item);
  // A channel keeps no watch state, and has no page or download of its own.
  const channel = item.Type === 'TvChannel';
  const [multiscreen]=useSetting(settings.experimental.multiscreen);
  const selection=useMultiscreenSelection();
  const scope=selectionScope(client.base,user.Id!);
  const first=selection?.scope===scope&&!selection.second&&selection.expires>Date.now()?selection.first:undefined;
  const canSelect=channel&&multiscreen&&currentHost().tv&&appBridge()?.platform==='android'&&/^#?\/live(?:[?]|$)/.test(window.location.hash);
  const played = !!item.UserData?.Played;
  const favorite = !!item.UserData?.IsFavorite;
  const resumeMs = ticksToMs(item.UserData?.PlaybackPositionTicks);

  return (
    <ContextMenuContent
      data-ui="item-menu"
      className="max-sm:w-60"
      // Radix starts on the first entry only for keys it sees, and the input
      // layer takes a remote's held Enter and a gamepad's buttons first.
      onFocus={(e) => {
        const menu = e.currentTarget;
        if (e.target !== menu || !usingKeys()) return;
        if (menu.contains(e.relatedTarget as Node | null)) return;
        menu
          .querySelector<HTMLElement>('[role=menuitem]:not([data-disabled])')
          ?.focus({ preventScroll: true });
      }}
    >
      <ContextMenuLabel className="line-clamp-1">
        {onPage ? item.Name : itemTitle(item)}
      </ContextMenuLabel>
      {pinnedActions && supportsPinnedShows(currentHost().name) && <PinnedRowEntries actions={pinnedActions} />}
      {playable && <PlayEntries item={item} />}
      {canSelect&&<ContextMenuItem data-name="multiscreen-select" onSelect={()=>{const pair=pickMultiscreenChannel(scope,item);if(pair?.second&&pair.first.Id)navigate(to.play(pair.first.Id,lastVersions.get(pair.first.Id)?.id??'',0));}}><BiTv/> {first?.Id===item.Id?t`Remove first multiscreen channel`:t`Add to multiscreen`}</ContextMenuItem>}
      {playable && !channel && (
        <ContextMenuItem
          data-name="add-to-playlist"
          onSelect={() => openAddToPlaylist([item])}
        >
          <BiListPlus /> <Trans>Add to playlist</Trans>
        </ContextMenuItem>
      )}
      {onDetails && (
        <ContextMenuItem data-name="details" onSelect={onDetails}>
          <BiInfoCircle /> <Trans>Details</Trans>
        </ContextMenuItem>
      )}
      {item.Type === 'Series' && (
        <ContextMenuItem
          data-name="random-episode"
          onSelect={() => openRandom({ kind: 'episode', series: item })}
        >
          <BiShuffle /> <Trans>Random episode</Trans>
        </ContextMenuItem>
      )}
      {(item.Type === 'Series' && item.Id || item.Type === 'Episode' && item.SeriesId) && (
        <ContextMenuItem data-name="release-offset" onSelect={() => openReleaseOffset(item)}>
          <BiCalendar /> <Trans>Release offset</Trans>
        </ContextMenuItem>
      )}
      {supportsPinnedShows(currentHost().name) && pinnedIdentity(item) && <PinShowEntry item={item} />}
      {supportsPinnedShows(currentHost().name) && hiddenIdentity(item) && <PersonalLibraryEntries item={item}/>}
      {hiddenIdentity(item) && (
        <ContextMenuItem data-name="hide-title" onSelect={() => {
          if (item.Type === 'Episode' && item.SeriesId) {
            void loadReleaseSeries(client, user.Id!, item.SeriesId)
              .then(series => setHidden(series ?? item, !isHidden), () => setHidden(item, !isHidden));
          } else setHidden(item, !isHidden);
        }}>
          <BiDislike /> {isHidden ? t`Unhide title` : t`Not interested / hide title`}
        </ContextMenuItem>
      )}
      <DownloadEntry item={item} playable={playable && !channel} />
      {!onPage && !channel && (
        <ContextMenuItem
          data-name="open"
          onSelect={() => {
            const next = pinnedActions?.next();
            navigate(itemPath(next?.SeriesId ? next : item));
          }}
        >
          {item.Type === 'Episode' ? (
            <>
              <BiTv /> <Trans>Go to show</Trans>
            </>
          ) : (
            <>
              <BiInfoCircle /> {pinnedActions ? t`Open show details` : t`Open`}
            </>
          )}
        </ContextMenuItem>
      )}
      {item.Type !== 'BoxSet' && !channel && (
        <>
          {(playable || !onPage) && <ContextMenuSeparator />}
          <ContextMenuItem
            data-name="watched"
            onSelect={() =>
              setPlayed.mutate({ itemId: item.Id!, played: !played })
            }
          >
            <BiCheck /> {pinnedActions ? (played ? t`Mark entire show unwatched` : t`Mark entire show watched`) : (played ? t`Mark unwatched` : t`Mark watched`)}
          </ContextMenuItem>
          {item.Type === 'Episode' && item.SeriesId && (
            <ContextMenuItem
              data-name="watched-up-to"
              onSelect={() => setPlayedUpTo.mutate(item)}
            >
              <BiCheckDouble /> <Trans>Mark watched up to here</Trans>
            </ContextMenuItem>
          )}
          {resumeMs > 0 && (
            <ContextMenuItem
              data-name="remove-resume"
              onSelect={() => clearResume.mutate(item.Id!)}
            >
              <BiReset /> <Trans>Remove from continue watching</Trans>
            </ContextMenuItem>
          )}
          {canDrop && dropTarget && (
            <ContextMenuItem
              data-name="drop"
              onSelect={() =>
                setDropped.mutate({ itemId: dropTarget, dropped: !dropped })
              }
            >
              <BiDislike /> {dropped ? t`Undrop show` : t`Drop show`}
            </ContextMenuItem>
          )}
        </>
      )}
      {offersFavourite(item.Type, favorite) && (
        <ContextMenuItem
          data-name="favourite"
          onSelect={() =>
            setFavorite.mutate({ itemId: item.Id!, favorite: !favorite })
          }
        >
          {favorite ? <BiSolidHeart /> : <BiHeart />}
          {favorite ? t`Remove favourite` : t`Add favourite`}
        </ContextMenuItem>
      )}
    </ContextMenuContent>
  );
}

function PersonalLibraryEntries({item}:{item:BaseItemDto}){
  const [lists,update]=usePersonalLists();
  const [feedback,changeFeedback]=useRecommendationFeedback();
  const [followed,changeFollowed]=useFollowedSeries();
  const [statuses,changeStatus]=useLibraryStatuses();
  const title=libraryTitle(hiddenIdentity(item));
  if(!title)return null;
  const direction=feedback.find(f=>f.Id===title.Id)?.direction;
  const following=followed.some(f=>f.Id===title.Id);
  const status=statuses.find(s=>s.Id===title.Id)?.status;
  return <>
    {title.Type==='Series'&&<ContextMenuItem data-name="follow-releases" disabled={!following&&followed.length>=MAX_FOLLOWED} onSelect={()=>changeFollowed(old=>toggleFollowedSeries(old,title))}><BiCalendar/> {following?t`Unfollow releases`:t`Follow releases`}</ContextMenuItem>}
    <ContextMenuLabel><Trans>Watch status</Trans></ContextMenuLabel>
    {LIBRARY_STATUSES.map(s=><ContextMenuItem key={s} onSelect={()=>changeStatus(old=>setLibraryStatus(old,title,status===s?undefined:s))}>{status===s&&<BiCheck/>}{statusLabel(s)}</ContextMenuItem>)}
    {lists.length>0&&<ContextMenuLabel><Trans>Personal lists</Trans></ContextMenuLabel>}
    {lists.map(list=>{
      const added=list.items.some(t=>t.Id===title.Id);
      const name=list.name;
      return <ContextMenuItem key={list.id} disabled={!added&&list.items.length>=MAX_LIST_ITEMS}
        onSelect={()=>update(old=>toggleListTitle(old,list.id,title))}>
        {added?<BiCheck/>:<BiListPlus/>} {added?t`Remove from ${name}`:t`Add to ${name}`}
      </ContextMenuItem>;
    })}
    <ContextMenuItem onSelect={()=>changeFeedback(old=>setFeedback(old,title,direction==='more'?undefined:'more'))}>
      {direction==='more'?<BiCheck/>:<BiHeart/>} <Trans>More like this</Trans>
    </ContextMenuItem>
    <ContextMenuItem onSelect={()=>changeFeedback(old=>setFeedback(old,title,direction==='less'?undefined:'less'))}>
      {direction==='less'?<BiCheck/>:<BiDislike/>} <Trans>Less like this</Trans>
    </ContextMenuItem>
  </>;
}
