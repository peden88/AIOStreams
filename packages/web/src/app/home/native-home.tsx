import React from 'react';
import { useRouter, type AnyRouter } from '@tanstack/react-router';
import { openLiveGuide } from '@/features/live-tv/open-guide';
import { showLiveNavigation } from '@/features/live-tv/guide-policy';
import { Hero, HybridHero } from '@/components/media/hero';
import { NativeTitles } from './personalised-rows';
import { t } from '@lingui/core/macro';
import { useInfiniteQuery } from '@tanstack/react-query';
import { appBridge } from '@/lib/hosts/shell/bridge';
import { arrangeNavigation, parseNavigation } from '@/lib/navigation-items';
import { useHiddenTitles } from '@/lib/jellyfin/use-hidden-titles';
import { isHiddenTitle } from '@/lib/jellyfin/hidden-titles';
import { futurePremiere } from '@/lib/jellyfin/continue-watching';
import { useItem, useSeasons, useEpisodes, useSearch, useLiveTvView } from '@/lib/jellyfin/queries';
import { useSetFavorite, useSetPlayed } from '@/lib/jellyfin/watch-state';
import { useVersionPicker } from '@/features/versions/version-picker';
import { usePinnedShows } from '@/lib/jellyfin/use-pinned-shows';
import { isPinnedShow, episodeReleaseStatus } from '@/lib/jellyfin/pinned-shows';
import { releaseChip, useReleaseChecks } from '@/components/media/release-status-badge';
import { ticksToMs, remainingMs, duration, dayLabel } from '@/lib/format';
import { useSession } from '@/lib/jellyfin/session';
import { libraryTypes, NEWEST, useItemPagesOptions } from '@/lib/jellyfin/queries';
import { useServerInfo } from '@/lib/jellyfin/server-info';
import { useSnapshot } from '@/lib/performance/use-snapshot';
import { settings, useSetting } from '@/lib/settings';
import { libraryLabel, itemTitle, itemSubtitle, progressOf } from '@/lib/format';
import { posterUrl, landscapeUrl, backdropUrl, logoUrl } from '@/lib/artwork/urls';
import { navigate, itemPath, to } from '@/lib/paths';
import type { BaseItemDto } from '@/lib/jellyfin/types';

export type NativeShelf = { id: string; title: string; readyLabel?: string } & (
  {season: BaseItemDto; show: string} | { favourites: true } | { content: React.ReactNode } | { view: BaseItemDto } | { items: readonly BaseItemDto[]; select: (item: BaseItemDto) => void }
);
type Slot = { shelfId?: string; readyLabel?: string; preview?: (item?: BaseItemDto) => void; inspect?: (item: BaseItemDto) => void; request: string; row: number; focused: boolean; leave: () => void };
const limit = 100;

// Non-interactive compositor animation while the native dialog hands back to the WebView.
// A committed route or opened picker ends it immediately; the timeout is only a safety cap.
let finishHandoff: (() => void) | undefined;
function beginHybridHandoff(router: AnyRouter) {
  finishHandoff?.();
  if (document.hidden || !document.body) return;
  const strip = document.createElement('div');
  strip.setAttribute('aria-hidden', 'true');
  Object.assign(strip.style, {position:'fixed',top:'0',left:'0',right:'0',height:'3px',
    overflow:'hidden',pointerEvents:'none',zIndex:'2147483647',background:'rgba(255,255,255,.09)'});
  const bar = document.createElement('div');
  Object.assign(bar.style, {width:'28%',height:'100%',background:'var(--ring, #a396ff)',
    borderRadius:'3px',willChange:'transform'});
  strip.append(bar);
  document.body.append(strip);
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
    bar.animate([{transform:'translateX(-100%)'}, {transform:'translateX(360%)'}],
      {duration:1050,iterations:Infinity,easing:'ease-in-out'});
  let done = false;
  const observer = new MutationObserver(() => {
    if (document.querySelector('[data-ui="dialog"],[aria-modal="true"]')) finish();
  });
  const unsubscribe = router.subscribe('onResolved', () => finish());
  const timeout = window.setTimeout(() => finish(), 3000);
  function finish() {
    if (done) return;
    done = true;
    clearTimeout(timeout);
    observer.disconnect();
    unsubscribe();
    document.removeEventListener('visibilitychange', hidden);
    strip.remove();
    if (finishHandoff === finish) finishHandoff = undefined;
  }
  function hidden() { if (document.hidden) finish(); }
  finishHandoff = finish;
  observer.observe(document.body, {subtree:true,childList:true});
  document.addEventListener('visibilitychange', hidden);
}

export function NativeHome({ featured, shelves: original, leave }: { featured: BaseItemDto[]; shelves: NativeShelf[]; leave: () => void }) {
  const { client, user } = useSession();
  const router = useRouter();
  const liveServer = !!useLiveTvView().data;
  const handoff = () => { beginHybridHandoff(router); leave(); };
  const [compactPages] = useSetting(settings.performance.compactNativePages);
  const [mode, setMode] = React.useState('home');
  const [details, setDetails] = React.useState<BaseItemDto>();
  const resolved = useItem(details?.Id ?? '', { page:true });
  const title = resolved.data?.Id && resolved.data.Id === details?.Id ? resolved.data : details;
  const show = title?.Type === 'Series' ? title.Id ?? '' : '';
  const seasons = useSeasons(show, !!show);
  const picker = useVersionPicker();
  const [term, setTerm] = React.useState('');
  const [density] = useSetting(settings.interface.homeDensity);
  const [lines] = useSetting(settings.interface.posterLines);
  const [watched] = useSetting(settings.interface.posterWatched);
  const [favourites] = useSetting(settings.interface.posterFavourite);
  const [navigation] = useSetting(settings.interface.tvNavigation);
  const [room,setRoom] = React.useState(0);
  const [railNames] = useSetting(settings.interface.railNames);
  const [rail] = useSetting(settings.interface.railShape);
  const [picked,setPicked] = React.useState<BaseItemDto>();
  const [hero] = useSetting(settings.interface.heroMode);
  const [colors] = useSetting(settings.theme.colors);
  const [live] = useSetting(settings.interface.liveTv);
  const [nav] = useSetting(settings.interface.navigationItems);
  const { hidden } = useHiddenTitles();
  const results = useSearch(term, 'Movie,Series', mode === 'search');
  const menu = JSON.stringify([...arrangeNavigation([
    {id:'home',label:t`Home`},{id:'search',label:t`Search`},{id:'discover',label:t`Discover`},
    {id:'favourites',label:t`Favourites`},...(showLiveNavigation(live, !!appBridge()?.tiviate, liveServer) ? [{id:'live',label:t`Live TV`}] : []),
    {id:'calendar',label:t`Calendar`},{id:'activity',label:t`Activity`},
    {id:'downloads',label:t`Downloads`},
  ], parseNavigation(nav)), {id:'settings',label:t`Settings`}]);
  const library = original.filter(s => s.id.startsWith('personal-list:') || s.id.startsWith('smart:') || s.id==='pinned-shows');
  const catalogues = original.filter(s => 'view' in s);
  const browse: NativeShelf[] = mode === 'search' ? [{ id:'search:'+term, title:t`Search`+' · '+term,
    items:(results.data?.Items ?? []).filter(item => !isHiddenTitle(item, hidden)), select:item=>navigate(itemPath(item)) }]
    : mode === 'discover' && catalogues.length ? catalogues
    : mode === 'favourites' ? [{id:'favourites',title:t`Favourites`,favourites:true},...library] : original;
  const shelves: NativeShelf[] = details && title ? [{
    id:'title:'+details.Id, title:show ? t`Series` : t`Movie`, items:[title],
    select(item) {
      if (show || item.LocationType === 'Virtual') navigate(itemPath(item));
      else picker.play(item, { startMs:ticksToMs(item.UserData?.PlaybackPositionTicks) });
    }
  }, ...(seasons.data?.Items ?? []).filter(season => !!season.Id && show).map(season=>({
      id:'episodes:'+season.Id, title:season.Name || t`Episodes`, season, show
  }))] : browse;
  const follow = mode === 'home' && !details && hero !== 'rotate';
  const rotate = mode === 'home' && !details && hero === 'rotate';
  const [stage, setStage] = React.useState('full');
  const heroRoot = React.useRef<HTMLDivElement>(null);
  const carousel = rotate && featured.some(i=>!!backdropUrl(client,i));
  const [enabled] = useSetting(settings.cache.enabled);
  const [art] = useSetting(settings.cache.categories.artwork);
  const scope = JSON.stringify([client.base, user.Id]);
  const names = JSON.stringify(shelves.map(s => [s.id, s.title, "view" in s ? libraryLabel(s.view) : ""]));
  const [window, setWindow] = React.useState<{ request: string; row: number }>();
  const exit = React.useRef(leave);
  exit.current = leave;
  React.useEffect(() => {
    finishHandoff?.();
    const bridge = appBridge();
    if (!bridge) { exit.current(); return; }
    setPicked(undefined);
    const request = Date.now().toString(36) + Math.random().toString(36).slice(2);
    const timeout = setTimeout(() => exit.current(), 8000);
    const stop = bridge.subscribe(m => {
      if (m.type !== 'native-home-event' || m.request !== request) return;
      if (m.action === 'rail') {
        const nav = document.querySelector<HTMLElement>('[data-ui="tv-rail"]');
        const entries = Array.from(nav?.querySelectorAll<HTMLButtonElement>('button[data-ui="nav-item"]:not(:disabled)') ?? []);
        const current = entries.findIndex(el=>el.dataset.hybridSelected);
        const home = Math.max(0,entries.findIndex(el=>el.dataset.name==='home'));
        const index = current<0 ? home : current;
        for (const el of entries) delete el.dataset.hybridSelected;
        if (m.item==='close' || m.item==='select') {
          nav?.removeAttribute('data-hybrid-open');
          heroRoot.current?.removeAttribute('data-menu-visible');
          entries[index]?.blur();
          if (m.item==='select' && entries[index] && entries[index].dataset.name!=='home') {
            beginHybridHandoff(router);
            bridge.send({type:'hybrid-close',request});
            entries[index].click();
            exit.current();
          }
        } else {
          const next = m.item==='open'?home:Math.min(entries.length-1,Math.max(0,index+(m.item==='down'?1:-1)));
          const el = entries[next];
          if (el) {
            nav?.setAttribute('data-hybrid-open','');
            heroRoot.current?.setAttribute('data-menu-visible','');
            el.dataset.hybridSelected='true';
            el.focus({preventScroll:true});
            el.scrollIntoView({block:'nearest',inline:'nearest'});
          }
        }
        return;
      }
      if (m.action === 'close') {
        if (details) setDetails(undefined);
        else if (mode !== 'home') setMode('home');
        else exit.current();
      }
      if (m.action === 'search') {
        if (!compactPages) { beginHybridHandoff(router); exit.current(); navigate(to.search(m.item)); return; }
        setDetails(undefined); setTerm(m.item); setMode('search'); }
      if (m.action === 'route') {
        setDetails(undefined);
        if (m.item === 'live') { beginHybridHandoff(router); exit.current(); openLiveGuide(liveServer); return; }
        const routes: Record<string,string> = { activity:to.history, calendar:to.calendar(), settings:to.settings(), downloads:to.downloads};
        if (!compactPages) {
          routes.search = to.search();
          routes.discover = to.discover();
          routes.favourites = to.favourites();
        }
        if (routes[m.item]) { beginHybridHandoff(router); exit.current(); navigate(routes[m.item]!); }
        else setMode(m.item);
      }
      if (m.action === 'carousel') setStage(m.item);
      if (m.action === 'quiet') setPicked(undefined);
      if (m.action === 'focus') {
        clearTimeout(timeout);
        setRoom(Number(m.item)||0);
        setWindow({ request, row: m.row });
      }
    });
    // Resolve CSS variables after the active theme and custom CSS are applied.
    const probe = document.createElement('span');
    document.body.append(probe);
    function rgb(variable: string) {
      probe.style.color = 'var(' + variable + ',transparent)';
      const parts = getComputedStyle(probe).color.match(/^rgb\((\d+), (\d+), (\d+)\)$/);
      return parts ? '#' + parts.slice(1).map(v=>Number(v).toString(16).padStart(2,'0')).join('') : undefined;
    }
    const ring = rgb('--ring'), base = rgb('--background');
    probe.remove();
    const [posterWidth, wideWidth, gap] = density === 'compact' ? [144,240,24] :
      density === 'large' ? [224,384,48] : [184,344,40];
    bridge.send({ type: 'native-home-open', standardRail:navigation==='rail', compactPages, follow, carousel, posterWidth, wideWidth, gap, railNames,
      watched, favourites, captions:lines.join(','), labels:JSON.parse(names).map((p:string[])=>p[2] || ''), request, scope, mode, rail, hero, detailLabel:t`More info`, movie:details?.Type === 'Movie', play:t`Play`, versions:t`Versions`, moreLabel:t`More`, watchedLabel:t`Watched`, favouriteLabel:t`Favourite`, accent:ring ?? colors.accent, background:base ?? colors.background, menu:JSON.parse(menu), cache: enabled && art,
      ids: JSON.parse(names).map((pair: string[]) => pair[0]),
      shelves: JSON.parse(names).map((pair: string[]) => pair[1]),
      loading: t`Loading…`, empty: t`No titles`, retry: t`Retry` });
    return () => {
      clearTimeout(timeout);
      heroRoot.current?.removeAttribute('data-menu-visible');
      const selected = document.querySelector<HTMLElement>('[data-hybrid-selected]');
      if (selected) { selected.blur(); delete selected.dataset.hybridSelected; }
      document.querySelector('[data-hybrid-open]')?.removeAttribute('data-hybrid-open');
      stop();
      bridge.send({ type: 'hybrid-close', request });
    };
  }, [names, navigation, compactPages, carousel, scope, enabled, art, menu, mode, rail, hero, colors.accent, colors.background, density, lines, watched, favourites, railNames, router, liveServer]);

  // Keep only the
  // current shelf, its predecessor and two following shelves subscribed.
  React.useLayoutEffect(() => {
    const root = heroRoot.current;
    if (!root) return;
    const align = () => {
      const content = root.querySelector<HTMLElement>('[data-ui="hero-content"]');
      if (!content) return;
      const start = (rail === 'docked' || rail === 'floating') ? 96 : 56;
      const rect = content.getBoundingClientRect();
      const screen = document.documentElement.clientWidth;
      const offset = getComputedStyle(content).direction === 'rtl' ? screen - rect.right : rect.left;
      content.style.paddingInlineStart = Math.max(0, start * screen / 1280 - offset) + 'px';
    };
    align();
    const observer = new ResizeObserver(align);
    observer.observe(root);
    return () => observer.disconnect();
  }, [window, rail, follow, carousel, picked]);
  if (!window) return null;
  return <>
    <div ref={heroRoot} style={{'--native-room':room ? (room/7.2)+'dvh' : undefined} as React.CSSProperties}>
    <style>{`
      [data-menu-visible] [data-ui="hero-content"] { opacity:0!important; }
      [data-menu-visible] [data-ui="hero"] { opacity:.45; }
      [data-ui="tv-rail"][data-hybrid-open] { transform:none!important; }
      /* The Android dialog retains window focus while we navigate the real rail. */
      [data-hybrid-open] > .opacity-0 { opacity:1!important; clip-path:none!important; }
      [data-hybrid-open] > [aria-hidden="true"] { opacity:0!important; }
      [data-hybrid-open] button[data-ui="nav-item"] { width:100%!important; }
      [data-hybrid-open][data-shape="floating"] span.opacity-0 { opacity:1!important; }
      [data-hybrid-open][data-shape="floating"] > div:has(span.opacity-0) { width:14rem!important; }
      [data-hybrid-open] [data-hybrid-selected] { box-shadow:inset 0 0 0 3px var(--ring)!important; color:white!important; }
      [data-hybrid-carousel][data-rows] [data-ui="hero"] { height:var(--native-room,47dvh); }
      [data-hybrid-carousel][data-rows] [data-ui="hero-content"] { padding-bottom:1rem; }
      [data-hybrid-carousel][data-rows] [data-ui="hero-logo"] { max-height:4rem; }
      [data-hybrid-carousel][data-rows] [data-ui="hero-title"] { font-size:2rem; }
    `}</style>
    {follow && <HybridHero item={picked} corner={hero==='corner'}/>}
    {carousel && <div data-hybrid-carousel data-rows={stage === 'rows' ? '' : undefined}
      style={{transform:stage === 'shelves' ? 'translateY(-82dvh)' : undefined}}><Hero items={featured} loading={false}/></div>}
    </div>
    {shelves.map((shelf, row) => {
    if (row < window.row - 1 || row > window.row + 2) return null;
    const inspect = compactPages && !details && ('view' in shelf || 'content' in shelf || 'favourites' in shelf || mode === 'search') ? setDetails : undefined;
    const slot = { shelfId:shelf.id, readyLabel:shelf.readyLabel, preview:follow ? setPicked : undefined, request: window.request, row, focused: row === window.row, leave: handoff, inspect };
    if ('season' in shelf) return <Episodes key={shelf.id} {...slot} show={shelf.show} season={shelf.season} />;
    if ('favourites' in shelf) return <Library {...slot} key={shelf.id} view={{}} favourites />;
    if ('content' in shelf) return <NativeTitles.Provider key={shelf.id} value={(items, loading) =>
      <SendRow {...slot} items={items} loading={loading} select={item => navigate(itemPath(item))} />}>
      {shelf.content}</NativeTitles.Provider>;
    return 'view' in shelf
      ? <Library key={shelf.id} {...slot} view={shelf.view} />
      : <SendRow key={shelf.id} {...slot} items={shelf.items} loading={mode === 'search' && results.isFetching} error={mode === 'search' && results.isError} select={shelf.select} />;
  })}</>;
}

function Library({ view, favourites, ...slot }: Slot & { view: BaseItemDto; favourites?: boolean }) {
  const { stock } = useServerInfo();
  const [enabled] = useSetting(settings.cache.enabled);
  const [home] = useSetting(settings.cache.categories.home);
  const [snapshots] = useSetting(settings.performance.snapshots);
  const [size] = useSetting(settings.performance.snapshotCount);
  const count = !favourites && enabled && home && snapshots ? size : 0;
  const options = useItemPagesOptions(view.Id ?? "", {
    ...(favourites ? {filter:"favorite" as const, types:"Movie,Series"} : {types:libraryTypes(view)}), recursive: true, pageSize: 20, snapshotCount: count || undefined,
    ...(stock && { sortBy: NEWEST, descending: true }),
  });
  const snap = useSnapshot(options.queryKey, count, slot.focused, true);
  const pages = useInfiniteQuery({
    ...options, enabled: !count || snap.ready,
    staleTime: count ? snap.ttl : options.staleTime,
  });
  const items = React.useMemo(() => pages.data?.pages.flatMap(p => p.Items ?? []) ?? [], [pages.data]);
  const more = () => {
    if (pages.isFetching) return;
    if (!pages.data) void pages.refetch();
    else if (items.length >= limit) { slot.leave(); navigate(favourites ? to.favourites() : to.discover(view.Id!)); }
    else if (pages.hasNextPage) void pages.fetchNextPage({ cancelRefetch: false });
  };
  React.useEffect(() => {
    if (pages.hasNextPage && !pages.isFetching && !pages.isError && !items.length)
      void pages.fetchNextPage({ cancelRefetch: false });
  }, [pages.hasNextPage, pages.isFetching, pages.isError, pages.fetchNextPage, items.length]);
  return <SendRow {...slot} items={items} select={item => navigate(itemPath(item))}
    loading={pages.isFetching || (!pages.data && !pages.isError)} error={pages.isError}
    more={more} hasMore={!!pages.hasNextPage || items.length > limit} />;
}

function Episodes({ show, season, ...slot }: Slot & {show: string; season: BaseItemDto}) {
  const query = useEpisodes(show, season.Id ?? undefined);
  const picker = useVersionPicker();
  const { hidden } = useHiddenTitles();
  return <SendRow {...slot} episodeShelf items={(query.data?.Items ?? []).filter(item => !isHiddenTitle(item,hidden))}
    loading={query.isLoading} error={query.isError} more={() => { void query.refetch(); }}
    select={item => {
      if (item.LocationType === 'Virtual' || futurePremiere(item,Date.now())) navigate(itemPath(item));
      else picker.open(item,{startMs:ticksToMs(item.UserData?.PlaybackPositionTicks)});
    }} />;
}

function SendRow({ shelfId, readyLabel, episodeShelf, preview, inspect, request, row, items, select, leave, loading, error, more, hasMore }: Slot & {
  items: readonly BaseItemDto[]; select: (item: BaseItemDto) => void;
  episodeShelf?: boolean; loading?: boolean; error?: boolean; more?: () => void; hasMore?: boolean;
}) {
  const { client } = useSession();
  const picker = useVersionPicker();
  const played = useSetPlayed();
  const favourite = useSetFavorite();
  const {pins} = usePinnedShows();
  const [showPin] = useSetting(settings.interface.posterPinned);
  const [showCount] = useSetting(settings.interface.posterUnwatched);
  const {app,checks} = useReleaseChecks();
  const cards = React.useMemo(() => items.filter(item => !!item.Id).slice(0, limit).map(item => {
    const extra = item as BaseItemDto & { nativeDetail?: string; nativeBadge?: string; nativeProgress?: number; nativeGreen?: boolean; nativePlay?: boolean };
    const premiere = shelfId==='premieres' || (shelfId==='resume' && futurePremiere(item,Date.now()));
    const chip = premiere ? releaseChip(episodeReleaseStatus(item,Date.now()),{app,checks}) : undefined;
    const left = remainingMs(item);
    const count = (item.UserData as {UnplayedItemCount?:number}|undefined)?.UnplayedItemCount;
    return {
    id: item.Id, title: ((episodeShelf && itemSubtitle(item)) || itemTitle(item) || item.Name || '—').slice(0, 160),
    detail: extra.nativeDetail ?? (episodeShelf || itemSubtitle(item) === String(item.ProductionYear) ? '' : (itemSubtitle(item) || '').slice(0, 160)), overview: (item.Overview || '').slice(0, 500),
    progress: Math.round(extra.nativeProgress ?? progressOf(item) ?? 0),
    backdrop: backdropUrl(client, item, { maxWidth: 1280 }) || landscapeUrl(client, item, { maxWidth: 1280 }) || '',
    logo: logoUrl(client, item, { maxWidth: 384 }) || '',
    played:!!item.UserData?.Played, favourite:!!item.UserData?.IsFavorite,
    genres:(item.Genres ?? []).slice(0,3).join('     '),
    meta: [item.ProductionYear, item.OfficialRating, item.CommunityRating ? '★ ' + item.CommunityRating.toFixed(1) : ''].filter(Boolean).join('   ·   '),
    wide: landscapeUrl(client, item, { maxWidth: 320 }),
    year: item.ProductionYear,
    badge: extra.nativeBadge ?? chip?.text,
    green: extra.nativeGreen ?? chip?.green, playable:extra.nativePlay,
    pinned:showPin && shelfId!=='pinned-shows' && isPinnedShow(item,pins),
    behind:showCount && !item.UserData?.Played && count && count>0 ? count : undefined,
    corner:premiere && item.PremiereDate ? dayLabel(item.PremiereDate) :
      shelfId==='resume' && left>0 && progressOf(item) ? duration(left)+' left' : undefined,
    poster: posterUrl(client, item, { maxWidth: 184 }) || landscapeUrl(client, item, { maxWidth: 184 }) || '',
  };}), [items, client, episodeShelf, pins, showPin, showCount, shelfId, app, checks]);
  React.useEffect(() => {
    appBridge()?.send({ type: 'native-home-row', request, row, readyLabel, rows: cards,
      loading: !!loading, error: !!error, more: !!hasMore });
  }, [request, row, readyLabel, cards, loading, error, hasMore]);
  React.useEffect(() => appBridge()?.subscribe(m => {
    if (m.type !== 'native-home-event' || m.request !== request || m.row !== row) return;
    if (m.action === 'preview') { preview?.(items.find(i=>i.Id===m.item)); return; }
    if (m.action === 'more') more?.();
    if (m.action === 'played' || m.action === 'favourite') {
      const target = items.find(i => i.Id === m.item && (i.Type === 'Movie' || i.Type === 'Series'));
      if (!target?.Id || document.hidden || played.isPending || favourite.isPending) return;
      if (m.action === 'played') played.mutate({itemId:target.Id,played:!target.UserData?.Played});
      else favourite.mutate({itemId:target.Id,favorite:!target.UserData?.IsFavorite});
      return;
    }
    if (m.action !== 'select' && m.action !== 'options' && m.action !== 'full') return;
    const item = items.find(candidate => candidate.Id === m.item);
    if (inspect && item && !document.hidden && m.action === 'select' &&
        (item.Type === 'Movie' || item.Type === 'Series')) {
      inspect(item);
      return;
    }
    leave();
    if (!item || document.hidden) return;
    if (m.action === 'full') { navigate(itemPath(item)); return; }
    if (m.action === 'options') {
      if (item.Type === 'Movie' && item.LocationType !== 'Virtual')
        picker.open(item, { startMs: ticksToMs(item.UserData?.PlaybackPositionTicks) });
      else navigate(itemPath(item));
      return;
    }
    select(item);
  }));
  return null;
}
