import { episodeCode } from '@/lib/format';
import { useSession } from '@/lib/jellyfin/session';
import { currentHost } from '@/lib/hosts';
import { useQuery } from '@tanstack/react-query';
import { BiArrowToTop, BiCalendar, BiPin } from 'react-icons/bi';
import { openReleaseOffset } from './release-offset-dialog';
import { supportsPinnedShows, pinnedIdentity, isPinnedShow, movePinnedShowFirst } from '@/lib/jellyfin/pinned-shows';
import { usePinnedShows } from '@/lib/jellyfin/use-pinned-shows';
import { loadReleaseSeries } from '@/lib/jellyfin/use-release-offsets';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import React from 'react';
import { flushSync } from 'react-dom';
import {
  BiCast,
  BiCheck,
  BiCheckDouble,
  BiDislike,
  BiDownload,
  BiHeart,
  BiInfoCircle,
  BiListPlus,
  BiListUl,
  BiPlay,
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
import { openRandom } from './random-pick';
import { haptic } from '@/lib/hosts';
import { toast } from '@/lib/toast';
import { itemTitle, ticksToMs } from '@/lib/format';
import { itemPath, navigate, to } from '@/lib/paths';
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
import { HomePrediction } from '@/lib/performance/browse-ahead';
import { useTvOption } from '@/lib/performance/tv-visuals';
import { settings } from '@/lib/settings';
import { titleMenuContext, orderTitleMenu, type TitleMenuContext } from './item-menu-order';
import { useHeroTarget } from './hero';
import { useCardPreview } from './card-preview';
import { useArtTarget } from '@/lib/artwork/background';
import { openAddToPlaylist } from '@/features/playlists/playlists';
import { playable as canPlay } from '@/lib/playlists';
import { usingKeys } from '@/lib/input';
import type { BaseItemDto } from '@/lib/jellyfin/types';

type MenuEntry = { id: string; node: React.ReactElement };
type RenderEntries = (entries: MenuEntry[]) => React.ReactNode;
const entry = (id: string, node: React.ReactElement): MenuEntry => ({ id, node });

function PlayEntries({ item, render }: { item: BaseItemDto; render: RenderEntries }) {
  const picker = useVersionPicker();
  const resumeMs = ticksToMs(item.UserData?.PlaybackPositionTicks);
  const straight = useStraightPlay()(item, resumeMs);
  const devices = useRemoteDevices();
  const alternate = straight ? 'choose-version' : 'play-now';
  return render([
    entry('play', (
      <ContextMenuItem
        data-name="play"
        onSelect={() => picker.play(item, { startMs: resumeMs })}
      >
        <BiPlay /> {resumeMs ? t`Resume` : t`Play`}
      </ContextMenuItem>
    )),
    entry(alternate, (
      <ContextMenuItem
        data-name={alternate}
        onSelect={() => picker.play(item, { startMs: resumeMs, held: true })}
      >
        {straight ? <BiListUl /> : <BiSkipNext />}
        {straight ? t`Choose a version` : t`Play straight away`}
      </ContextMenuItem>
    )),
    ...(devices.data?.length ? [entry('play-on', (
      <ContextMenuItem data-name="play-on"
        onSelect={() => openRemote({ play: { item, startMs: resumeMs } })}>
        <BiCast /> <Trans>Play on another device</Trans>
      </ContextMenuItem>
    ))] : []),
  ]);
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
  upcomingPremiere?: boolean;
  pinnedActions?: PinnedActions;
  /** Only card callers opt into the TV ordering policy; row context is explicit. */
  cardContext?: 'standard' | 'continue';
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
export function ItemMenuHost({ children }: { children: React.ReactNode }) {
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
      {children}
      {/* Not modal: a modal menu turns the whole page's pointer events off and
          on, restyling every element as it opens and closes. */}
      <ContextMenu
        modal={false}
        onOpenChange={(on) => (on ? haptic('impact') : own())}
      >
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
  cardContext = 'standard',
  ...target
}: MenuTarget & { children: React.ReactNode }) {
  const prediction = React.useContext(HomePrediction);
  const heroTarget = useHeroTarget(target.item);
  const preview = useCardPreview(target.item);
  const art = useArtTarget(target.item);
  const open = React.useContext(OpenMenu);
  const watched = {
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
      prediction?.focus(target.item, e.currentTarget);
      heroTarget?.onFocus();
      preview?.onFocus(e);
      art?.onFocus(e);
    },
    onBlur: (e: React.FocusEvent<HTMLElement>) => {
      prediction?.leave();
      preview?.onBlur(e);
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
        open({ ...target, cardContext }, e, e.currentTarget);
      }}
      // Some touch browsers never send a long press as a right click.
      onPointerDown={(e) => {
        if (e.pointerType === 'mouse') return;
        window.clearTimeout(pressTimer);
        const card = e.currentTarget;
        const at = { clientX: e.clientX, clientY: e.clientY };
        pressTimer = window.setTimeout(
          () => card.isConnected && open({ ...target, cardContext }, at, card),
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
function PinnedRowEntries({ actions, render }: { actions: PinnedActions; render: RenderEntries }) {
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
  return render([
    ...(episode?.Id ? [
      entry('pinned-play', (
        <ContextMenuItem data-name="pinned-play" onSelect={() => act(current => actions.play(current))}>
          <BiPlay /> {ticksToMs(episode.UserData?.PlaybackPositionTicks) > 0 ? t`Resume episode` : t`Play next episode`}
        </ContextMenuItem>
      )),
      entry('pinned-version', (
        <ContextMenuItem data-name="pinned-version" onSelect={() => act(current => actions.play(current, true))}>
          <BiListUl /> <Trans>Choose stream</Trans>
        </ContextMenuItem>
      )),
      entry('pinned-mark-watched', (
        <ContextMenuItem data-name="pinned-mark-watched" onSelect={() => act(current => markWatched.mutate({ itemId: current.Id!, played: true }))}>
          <BiCheck /> {code ? t`Mark ${code} watched` : t`Mark next episode watched`}
        </ContextMenuItem>
      )),
    ] : []),
    ...(at > 0 ? [entry('pinned-move-first', (
      <ContextMenuItem data-name="pinned-move-first" onSelect={() => update(current => movePinnedShowFirst(current, actions.pin))}>
        <BiArrowToTop /> <Trans>Move to front of pin order</Trans>
      </ContextMenuItem>
    ))] : []),
  ]);
}

function ItemMenuContent({ item, onPage, onDetails, offerDrop, pinnedActions, upcomingPremiere, cardContext }: MenuTarget) {
  const setPlayed = useSetPlayed();
  const setPlayedUpTo = useSetPlayedUpTo();
  const clearResume = useClearResume();
  const setFavorite = useSetFavorite();
  const setDropped = useSetDropped();
  const canDrop = useFeature('dropped');
  const playable = !upcomingPremiere && canPlay(item);
  // A channel keeps no watch state, and has no page or download of its own.
  const channel = item.Type === 'TvChannel';
  const played = !!item.UserData?.Played;
  const favorite = !!item.UserData?.IsFavorite;
  const resumeMs = ticksToMs(item.UserData?.PlaybackPositionTicks);

  const prioritise = useTvOption(settings.performance.prioritiseTitleMenu);
  const context: TitleMenuContext = titleMenuContext({
    enabled: prioritise, cardContext, onPage, itemType: item.Type,
    pinned: !!pinnedActions, resumeMs,
  });

  // Existing dynamic groups still mount only when applicable, inside the portal.
  const render = (playEntries: MenuEntry[], pinnedEntries: MenuEntry[]) => {
    const entries: MenuEntry[] = [...playEntries];
    if (playable && !channel) entries.push(entry('add-to-playlist', (
      <ContextMenuItem data-name="add-to-playlist"
        onSelect={() => openAddToPlaylist([item])}>
        <BiListPlus /> <Trans>Add to playlist</Trans>
      </ContextMenuItem>
    )));
    if (onDetails) entries.push(entry('details', (
      <ContextMenuItem data-name="details" onSelect={onDetails}>
        <BiInfoCircle /> <Trans>Details</Trans>
      </ContextMenuItem>
    )));
    if (item.Type === 'Series') entries.push(entry('random-episode', (
      <ContextMenuItem data-name="random-episode"
        onSelect={() => openRandom({ kind: 'episode', series: item })}>
        <BiShuffle /> <Trans>Random episode</Trans>
      </ContextMenuItem>
    )));
    if (item.Type === 'Series' && item.Id || item.Type === 'Episode' && item.SeriesId)
      entries.push(entry('release-offset', (
        <ContextMenuItem data-name="release-offset" onSelect={() => openReleaseOffset(item)}>
          <BiCalendar /> <Trans>Release offset</Trans>
        </ContextMenuItem>
      )));
    if (supportsPinnedShows(currentHost().name) && pinnedIdentity(item))
      entries.push(entry('pin-show', <PinShowEntry item={item} />));
    entries.push(...pinnedEntries);
    entries.push(entry('download-entry', <DownloadEntry item={item} playable={playable && !channel} />));
    if (!onPage && !channel) entries.push(entry('open', (
      <ContextMenuItem data-name="open" onSelect={() => navigate(itemPath(item))}>
        {item.Type === 'Episode' ? (
          <><BiTv /> <Trans>Go to show</Trans></>
        ) : (
          <><BiInfoCircle /> <Trans>Open</Trans></>
        )}
      </ContextMenuItem>
    )));
    if (item.Type !== 'BoxSet' && !channel) {
      if (playable || !onPage) entries.push(entry('separator', <ContextMenuSeparator />));
      entries.push(entry('watched', (
        <ContextMenuItem data-name="watched"
          onSelect={() => setPlayed.mutate({ itemId: item.Id!, played: !played })}>
          <BiCheck /> {played ? t`Mark unwatched` : t`Mark watched`}
        </ContextMenuItem>
      )));
      if (item.Type === 'Episode' && item.SeriesId) entries.push(entry('watched-up-to', (
        <ContextMenuItem data-name="watched-up-to" onSelect={() => setPlayedUpTo.mutate(item)}>
          <BiCheckDouble /> <Trans>Mark watched up to here</Trans>
        </ContextMenuItem>
      )));
      if (resumeMs > 0) entries.push(entry('remove-resume', (
        <ContextMenuItem data-name="remove-resume" onSelect={() => clearResume.mutate(item.Id!)}>
          <BiReset /> <Trans>Remove from continue watching</Trans>
        </ContextMenuItem>
      )));
      if (offerDrop && canDrop && item.SeriesId) entries.push(entry('drop', (
        <ContextMenuItem data-name="drop"
          onSelect={() => setDropped.mutate({ itemId: item.SeriesId!, dropped: true })}>
          <BiDislike /> <Trans>Drop show</Trans>
        </ContextMenuItem>
      )));
    }
    if (offersFavourite(item.Type, favorite)) entries.push(entry('favourite', (
      <ContextMenuItem data-name="favourite"
        onSelect={() => setFavorite.mutate({ itemId: item.Id!, favorite: !favorite })}>
        {favorite ? <BiSolidHeart /> : <BiHeart />}
        {favorite ? t`Remove favourite` : t`Add favourite`}
      </ContextMenuItem>
    )));
    const ordered = orderTitleMenu(entries, context, entry('separator', <ContextMenuSeparator />));
    return ordered.map(({ id, node }) => <React.Fragment key={id}>{node}</React.Fragment>);
  };

  const withPinned: RenderEntries = playEntries => pinnedActions ? (
    <PinnedRowEntries actions={pinnedActions} render={pinnedEntries => render(playEntries, pinnedEntries)} />
  ) : render(playEntries, []);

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

      {playable ? (
        <PlayEntries item={item} render={withPinned} />
      ) : withPinned([])}
    </ContextMenuContent>
  );
}
