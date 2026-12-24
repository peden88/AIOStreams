import { preparedVersion } from '@/lib/performance/prepared-versions';
import { memoByIdentity, matchIndex } from '@/lib/performance/filter-index';
import { visibleFilters } from '@/lib/performance/tv-policy';
import { useTvOption } from '@/lib/performance/tv-visuals';
import { useAction, useDialogStart } from '@/lib/input';
import { versionCarouselStart, versionCarouselIndex, versionCarouselStep } from '@/lib/performance/version-carousel';
import { supportsVisualPolish } from '@/lib/performance/visual-polish';
import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import React from 'react';
import { toast } from '@/lib/toast';
import {
  BiBarChartAlt2,
  BiChevronLeft,
  BiChevronRight,
  BiCopy,
  BiDotsVerticalRounded,
  BiDownload,
  BiErrorCircle,
  BiInfoCircle,
  BiLink,
  BiLinkExternal,
  BiPlay,
  BiRefresh,
  BiSearch,
} from 'react-icons/bi';
import { Button, IconButton } from '@aiostreams/ui/button';
import { DropdownMenu, DropdownMenuItem } from '@aiostreams/ui/dropdown-menu';
import { useMediaQuery } from '@aiostreams/ui/hooks/media-query';
import { Skeleton } from '@aiostreams/ui/skeleton';
import { TextInput } from '@aiostreams/ui/text-input';
import { Tooltip } from '@aiostreams/ui/tooltip';
import { copyToClipboard } from '@aiostreams/ui/utils/clipboard';
import { useQueryClient } from '@tanstack/react-query';
import { tvLayout } from '@/lib/device';
import { useSession } from '@/lib/jellyfin/session';
import { useFeature } from '@/lib/jellyfin/server-info';
import {
  usePlaybackInfo,
  usePlaybackInfoOptions,
  useRefreshPlaybackInfo,
} from '@/lib/jellyfin/playback-info';
import { directUrl } from '@/lib/playback/stream';
import {
  downloadable,
  useAddDownloads,
  useMayDownload,
  useReplaceVersion,
  type Download,
} from '@/lib/downloads';
import {
  isNotice,
  placedNotices,
  playableSources,
  findVersion,
  lastVersions,
} from '@/lib/playback/sources';
import { usePlay } from '@/features/player/use-play';
import { currentHost } from '@/lib/hosts';
import { focusOn, keyboardFocus, tab } from '@/lib/input';
import { clock } from '@/lib/format';
import { cn } from '@aiostreams/ui/core/styling';
import { backdropUrl, landscapeUrl } from '@/lib/artwork/urls';
import { openLink } from '@/lib/links';
import { itemPath, navigate } from '@/lib/paths';
import { settings, useSetting } from '@/lib/settings';
import type { BaseItemDto, SourceInfo } from '@/lib/jellyfin/types';
import { compileQuery, versionText } from '@/lib/versions';
import { matchBadges } from '@/lib/badges';
import { CachedImage } from '@/components/cached-image';
import { PillRow } from '@/components/pill-row';
import { BadgeChip, useBadges } from './version-badges';
import { useQuickFilters } from './quick-filters';
import { moveClassicVersionFocus, moveVersionCarouselFocus } from './carousel-focus';

export interface Request {
  item: BaseItemDto;
  startMs: number;
  /** From the player: the version playing, which a pick replaces. */
  playing?: string;
  carouselEligible?: boolean;
  replace?: boolean;
  /** A pick downloads `items`, which start with `item`, or replaces `replace`'s version. */
  download?: { items: BaseItemDto[]; replace?: Download };
  /** The playlist a pick plays on through. */
  playlist?: string;
}

const FILTER_FROM = 8;

/** If refreshed results remove the focused pill, keep navigation in this row. */
function restoreFilterFocus(button: HTMLButtonElement | null) {
  if (!button) return;
  return () => {
    if (document.activeElement !== button) return;
    const group = button.closest('[data-ui=versions-quick]');
    queueMicrotask(() => {
      if (button.isConnected || !group?.isConnected || document.activeElement !== document.body) return;
      const all = group.querySelector<HTMLElement>('[data-ui=versions-quick-filter]');
      if (all) focusOn(all);
    });
  };
}

/** Opens with no field focused, so a phone's keyboard stays down. */
export function focusSelf(e: Event) {
  e.preventDefault();
  (e.target as HTMLElement).focus();
}

/** Versions drawn at a time; more come as the list nears its end. */
const PAGE = 40;

export function Versions({
  request,
  onDone,
  onExternal,
  compact,
  carousel = false,
  onToggleCarousel,
}: {
  request: Request;
  onDone: () => void;
  onExternal: () => void;
  /** In a narrow sheet, however wide the screen. */
  compact: boolean;
  carousel?: boolean;
  onToggleCarousel?: () => void;
}) {
  const { client } = useSession();
  const { item } = request;
  const purpose = request.download ? 'download' : undefined;
  const [preloaded] = useSetting(settings.playback.preloadVersions);
  const [showLastVersion] = useSetting(settings.controls.showLastVersion);
  const info = usePlaybackInfo(
    item.Id!,
    request.playing
      ? { kept: true }
      : { listing: true, preloaded: preloaded && !purpose, purpose }
  );
  const refresh = useRefreshPlaybackInfo(item.Id!, purpose);
  const refreshing = info.isFetching || refresh.isPending;
  const canRefresh = useFeature('refreshVersions');
  const play = usePlay();
  const queryClient = useQueryClient();
  const infoOptions = usePlaybackInfoOptions();
  const addDownloads = useAddDownloads();
  const mayDownload = useMayDownload();
  const replaceVersion = useReplaceVersion();
  const download = request.download;
  const [startMs, setStartMs] = React.useState(request.startMs);
  const [filter, setFilter] = React.useState('');
  const quickFilters = useQuickFilters();
  const [quickName, setQuickName] = React.useState<string | null>(null);
  const badges = useBadges();
  const sources = React.useMemo(
    () =>
      playableSources(info.data).filter((s) => !download || downloadable(s)),
    [info.data, download]
  );
  const last = showLastVersion && supportsVisualPolish(currentHost().name) && !download && item.Id
    ? findVersion(sources, lastVersions.get(item.Id)) : undefined;
  const indexed = useTvOption(settings.performance.filterIndex);
  const prepared = useTvOption(settings.performance.prepareMenus) && !!request.playing;
  const describe = React.useMemo(() => !indexed ? versionText :
    prepared ? preparedVersion : memoByIdentity(versionText), [indexed, prepared]);
  const texts = React.useMemo(
    () => new Map(sources.map((s) => [s, describe(s)])),
    [sources, describe]
  );
  const hideEmpty = useTvOption(settings.performance.hideEmptyFilters);
  const lazyBadges = useTvOption(settings.performance.lazyVersionBadges);
  const badgesFor = React.useMemo(() => {
    const cache = new Map<SourceInfo, ReturnType<typeof matchBadges>>();
    const read = (source: SourceInfo) => {
      const known = cache.get(source);
      if (known) return known;
      const result = matchBadges(texts.get(source)!, badges);
      cache.set(source, result);
      return result;
    };
    if (!lazyBadges) sources.forEach(read);
    return read;
  }, [sources, texts, badges, lazyBadges]);
  const compiled = React.useMemo(() => quickFilters.map(q => ({
    ...q, test: compileQuery(q.query, q.fields),
  })), [quickFilters]);
  const counted = React.useMemo(() => compiled.map(q => ({
    ...q, ...matchIndex(sources, q.test, texts, indexed),
  })), [compiled, sources, texts, indexed]);
  const quick = React.useMemo(() => visibleFilters(counted, hideEmpty), [counted, hideEmpty]);
  const chosen = quick.find((q) => q.name === quickName);
  React.useEffect(() => {
    if (hideEmpty && !refreshing && quickName !== null && !chosen) setQuickName(null);
  }, [hideEmpty, refreshing, quickName, chosen]);
  const typed = React.useMemo(() => compileQuery(filter), [filter]);
  const filtered = !!filter.trim() || !!chosen;
  const notices = React.useMemo(
    () => placedNotices(info.data, sources),
    [info.data, sources]
  );
  const shown = React.useMemo(() => {
    const candidates = chosen?.matches ?? sources;
    if (indexed && !filter.trim()) return candidates;
    return candidates.filter(s => {
      const text = texts.get(s)!;
      return (indexed || !chosen || !!chosen.test?.(text)) && !!typed?.(text);
    });
  }, [sources, texts, chosen, typed, indexed, filter]);
  const pageKey = `${quickName ?? ''}|${filter}`;
  const [paged, setPaged] = React.useState({ key: pageKey, limit: PAGE });
  const limit = paged.key === pageKey ? paged.limit : PAGE;
  const partial = !carousel && limit < shown.length;
  const page = shown.slice(0, limit);
  const [cursor, setCursor] = React.useState<{ key: string; id: SourceInfo['Id']; index: number; start: number }>();
  const remembered = cursor?.key === pageKey ? cursor : undefined;
  const index = versionCarouselIndex(shown, remembered?.id, request.playing, remembered?.index);
  const windowStart = versionCarouselStart(shown.length, index, remembered?.start);
  const position = index + 1;
  const total = shown.length;
  const carouselCards = carousel && total > 0;
  const rows = carouselCards ? shown.slice(windowStart, windowStart + 2) : filtered
    ? page
    : [
        ...(notices.get(null) ?? []),
        ...page.flatMap((s) => [s, ...(notices.get(s) ?? [])]),
      ];
  const more = React.useRef<HTMLDivElement>(null);
  const art =
    backdropUrl(client, item, { maxWidth: 896 }) ??
    landscapeUrl(client, item, { maxWidth: 896 });
  // The art ends where the list starts, however tall the header above it grows.
  const listRef = React.useRef<HTMLDivElement>(null);
  const [artHeight, setArtHeight] = React.useState<number>();
  const pending = React.useRef<{ key: string; index: number; id: SourceInfo['Id'] } | null>(null);
  const selectIndex = (next: number) => {
    const source = shown[next];
    if (!source) return;
    const start = versionCarouselStart(total, next, windowStart);
    setCursor(previous => previous?.key === pageKey && previous.index === next && previous.id === source.Id && previous.start === start
      ? previous : { key: pageKey, id: source.Id, index: next, start });
  };
  const moveToIndex = (next: number) => {
    const source = shown[next];
    if (!source) return;
    const target = listRef.current?.querySelector<HTMLElement>(`[data-carousel-index="${next}"]`);
    if (target) { focusOn(target); return; }
    pending.current = { key: pageKey, index: next, id: source.Id };
    selectIndex(next);
  };
  React.useLayoutEffect(() => {
    const target = pending.current;
    if (!target) return;
    pending.current = null;
    if (!carousel || target.key !== pageKey || shown[target.index]?.Id !== target.id) return;
    const button = listRef.current?.querySelector<HTMLElement>(`[data-carousel-index="${target.index}"]`);
    if (button) focusOn(button);
  });
  useDialogStart(listRef, carouselCards);
  const step = (sign: number) => {
    const list = listRef.current;
    const active = document.activeElement;
    if (!list || !(active instanceof HTMLElement) || !list.contains(active) || !active.hasAttribute('data-carousel-index')) return false;
    const at = Number(active.dataset.carouselIndex);
    const direction = getComputedStyle(list).direction === 'rtl' ? -sign : sign;
    const next = versionCarouselStep(total, at, direction);
    if (next !== at) moveToIndex(next);
    return true;
  };
  const moveFocus = (direction: Parameters<typeof moveVersionCarouselFocus>[2]) =>
    (carousel ? moveVersionCarouselFocus : moveClassicVersionFocus)(listRef.current, document.activeElement, direction, focusOn);
  const pickerNav = carousel || tvLayout();
  useAction('nav.up', () => moveFocus('up'), pickerNav);
  useAction('nav.down', () => moveFocus('down'), pickerNav);
  useAction('nav.left', () => moveFocus('left') || (carouselCards && step(-1)), pickerNav);
  useAction('nav.right', () => moveFocus('right') || (carouselCards && step(1)), pickerNav);
  React.useLayoutEffect(() => {
    const list = listRef.current;
    if (!list?.parentElement) return;
    const update = () => setArtHeight(list.offsetTop);
    const observer = new ResizeObserver(update);
    for (const el of Array.from(list.parentElement.children)) {
      if (el === list) break;
      observer.observe(el);
    }
    update();
    return () => observer.disconnect();
  }, []);
  // Keys start on the actions above while the versions load, then once on the
  // first version, so a filter changing what shows leaves them where they are.
  const firstShown = shown[0]?.Id;
  const placed = React.useRef(false);
  React.useEffect(() => {
    if (carousel || !firstShown || placed.current) return;
    // After the dialog puts focus on its first button.
    const timer = setTimeout(() => {
      placed.current = true;
      const list = listRef.current;
      const at = keyboardFocus();
      const first = list?.querySelector<HTMLElement>('[data-ui=version-play]');
      if (!firstShown || !list || !first || !at || list.contains(at)) return;
      if (list.closest('[role=dialog]')?.contains(at)) focusOn(first);
    });
    return () => clearTimeout(timer);
  }, [firstShown, carousel]);
  React.useEffect(() => {
    const list = listRef.current;
    const end = more.current;
    if (!partial || !list || !end) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[entries.length - 1].isIntersecting)
          setPaged({ key: pageKey, limit: limit + PAGE });
      },
      // eslint-disable-next-line lingui/no-unlocalized-strings -- a root margin
      { root: list, rootMargin: '0px 0px 150% 0px' }
    );
    observer.observe(end);
    return () => observer.disconnect();
  }, [partial, limit, pageKey]);

  const start = (source: SourceInfo) => {
    if (download) {
      onDone();
      if (download.replace) replaceVersion(download.replace, source);
      else void addDownloads(download.items, source);
      return;
    }
    // The player's cached answer may predate this list and lack the version.
    queryClient.removeQueries({
      queryKey: infoOptions(item.Id!, source.Id ?? undefined).queryKey,
      exact: true,
    });
    onDone();
    play(item, {
      source,
      startMs,
      replace: !!request.playing || !!request.replace,
      playlist: request.playlist,
      onExternal,
    }).catch((e: Error) => toast.error(e.message));
  };
  const retry = () =>
    refresh.mutate(undefined, {
      onError: (e) => toast.error(e.message),
    });

  const found = sources.length;
  const count = info.data
    ? plural(found, { one: '# version', other: '# versions' })
    : '';
  const filterHint = info.data
    ? plural(found, {
        one: 'Filter # version',
        other: 'Filter # versions',
      })
    : t`Filter versions`;
  const others = download ? download.items.length - 1 : 0;
  const phoneLandscape = useMediaQuery(
    '(max-height: 500px) and (pointer: coarse)'
  );
  const filtering =
    sources.length >= FILTER_FROM && !tvLayout() && !phoneLandscape;
  const loadError = info.error?.message ?? '';
  const searchAgain = canRefresh && (
    <Tooltip
      trigger={
        <IconButton
          data-ui="versions-action"
          data-name="search-again"
          size="sm"
          intent="gray-subtle"
          className="rounded-full"
          icon={<BiRefresh className={cn(refreshing && 'animate-spin')} />}
          aria-label={t`Search again`}
          disabled={refreshing}
          onClick={retry}
        />
      }
    >
      <Trans>Search again</Trans>
    </Tooltip>
  );
  const downloadHint = download && (
    <p data-ui="versions-download-hint" className="text-sm text-gray-300">
      {download.items.length > 1
        ? plural(others, {
            one: 'Pick the version to download. The other episode gets the same release where it has it.',
            other:
              'Pick the version to download. The other # episodes get the same release where they have it.',
          })
        : t`Pick the version to download.`}
    </p>
  );
  // Keep All as a stable focus target when the last matching pill goes away.
  const quickRow = !!counted.length && !!sources.length && (
    <PillRow
      data-ui="versions-quick"
      data-nav-group
      aria-label={t`Quick filters`}
      selected={chosen ? quick.indexOf(chosen) + 1 : 0}
    >
      <Button
        data-ui="versions-quick-filter"
        size="sm"
        intent={chosen ? 'gray-subtle' : 'white'}
        className="rounded-full"
        {...tab(!chosen, () => setQuickName(null), 0)}
        onClick={() => setQuickName(null)}
      >
        <Trans>All</Trans>
      </Button>
      {quick.map((q) => (
        <Button
          key={q.name}
          ref={hideEmpty ? restoreFilterFocus : undefined}
          data-ui="versions-quick-filter"
          size="sm"
          intent={chosen === q ? 'white' : 'gray-subtle'}
          className="rounded-full"
          {...tab(chosen === q, () => setQuickName(q.name), 0)}
          data-count={q.count}
          data-empty={!q.count || undefined}
          disabled={!q.count && chosen !== q}
          onClick={() => setQuickName(q.name)}
        >
          {q.name}
          <span className="ms-1.5 opacity-60">{q.count}</span>
        </Button>
      ))}
    </PillRow>
  );
  const resumeAt = clock(request.startMs);
  // A version switched to while playing carries on where it was.
  const resumeToggle = request.startMs > 0 && !request.playing && (
    <div
      data-ui="versions-start"
      className="grid grid-cols-2 gap-1 rounded-full bg-black/40 p-1"
    >
      <Button
        size="sm"
        intent={startMs ? 'white' : 'gray-basic'}
        className="rounded-full"
        onClick={() => setStartMs(request.startMs)}
      >
        <Trans>Resume from {resumeAt}</Trans>
      </Button>
      <Button
        size="sm"
        intent={startMs ? 'gray-basic' : 'white'}
        className="rounded-full"
        onClick={() => setStartMs(0)}
      >
        <Trans>From the start</Trans>
      </Button>
    </div>
  );

  return (
    <>
      {art && !compact && (
        <div
          aria-hidden
          data-ui="versions-banner"
          className="pointer-events-none absolute inset-x-0 top-0 overflow-hidden"
          style={{ height: artHeight }}
        >
          <CachedImage
            src={art}
            alt=""
            className="absolute inset-x-0 top-0 aspect-video min-h-full w-full object-cover opacity-25 [mask-image:linear-gradient(to_bottom,black_30%,transparent)]"
          />
        </div>
      )}
      {compact ? (
        <div
          data-ui="versions-header"
          className={cn("flex-none space-y-2 px-3 pb-2", carousel ? "pt-1.5" : "pt-[calc(0.5rem+env(safe-area-inset-top))]")}
        >
          <div data-version-carousel-toolbar={carousel || undefined} className="flex items-center gap-2 pe-9">
            {filtering ? (
              <div className="min-w-0 flex-1">
                <TextInput
                  data-ui="versions-filter"
                  value={filter}
                  onValueChange={setFilter}
                  placeholder={filterHint}
                  leftIcon={<BiSearch />}
                  className="rounded-full"
                />
              </div>
            ) : (
              <p
                data-ui="versions-count"
                className="me-auto text-sm text-[--muted]"
              >
                {count}
              </p>
            )}
            {carousel && total > 0 && (
              <>
                <span data-ui="version-carousel-position" className="shrink-0 text-xs tabular-nums text-white/75">{t`${position} of ${total}`}</span>
                <IconButton data-ui="version-carousel-previous" size="sm" intent="gray-subtle" aria-label={t`Previous`} icon={<BiChevronLeft className="rtl:-scale-x-100" />} disabled={index <= 0} onClick={() => moveToIndex(versionCarouselStep(total, index, -1))} />
                <IconButton data-ui="version-carousel-next" size="sm" intent="gray-subtle" aria-label={t`Next`} icon={<BiChevronRight className="rtl:-scale-x-100" />} disabled={index >= total - 1} onClick={() => moveToIndex(versionCarouselStep(total, index, 1))} />
              </>
            )}
            {onToggleCarousel && <Button data-ui="version-carousel-toggle" size="sm" intent="gray-subtle" className="shrink-0 rounded-full" onClick={onToggleCarousel}>{carousel ? t`Classic version picker` : t`Horizontal version carousel`}</Button>}
            {searchAgain}
          </div>
          {quickRow}
          {downloadHint}
          {resumeToggle}
        </div>
      ) : (
        <div
          data-ui="versions-header"
          className="relative z-[1] space-y-3 px-4 pb-3 sm:px-5"
        >
          <div className="flex flex-wrap items-center gap-2">
            <p
              data-ui="versions-count"
              className="me-auto text-sm text-[--muted]"
            >
              {count}
            </p>
            <Button
              data-ui="versions-action"
              data-name="details"
              size="sm"
              intent="gray-subtle"
              className="rounded-full"
              leftIcon={<BiInfoCircle />}
              onClick={() => {
                onDone();
                navigate(itemPath(item));
              }}
            >
              <Trans>Details</Trans>
            </Button>
            {searchAgain}
          </div>
          {downloadHint}
          {resumeToggle}
          {filtering && (
            <TextInput
              data-ui="versions-filter"
              value={filter}
              onValueChange={setFilter}
              placeholder={t`Filter versions`}
              leftIcon={<BiSearch />}
              className="rounded-full"
            />
          )}
          {quickRow}
        </div>
      )}

      <div
        ref={listRef}
        data-ui="versions-list"
        aria-busy={info.isLoading || undefined}
        data-version-carousel-list={carousel || undefined}
        data-nav-group
        data-nav-resume={carousel || undefined}
        className={cn(
          'relative z-[1] min-h-0 flex-1 border-t border-white/5 px-3',
          carousel && (carouselCards || info.isLoading)
            ? 'grid grid-cols-2 grid-rows-1 gap-2 overflow-hidden pb-2 pt-1.5'
            : 'space-y-2 overflow-y-auto pb-5 pt-3 max-md:pb-[calc(1.25rem+env(safe-area-inset-bottom))]',
          !compact && 'sm:px-5',
          info.isLoading && 'overflow-hidden'
        )}
      >
        {/* A phone's picker fills the screen, so it takes more to fill it. */}
        {info.isLoading &&
          Array.from({ length: carousel ? 2 : 10 }, (_, i) => (
            <Skeleton
              key={i}
              className={cn('w-full rounded-xl', carousel ? 'h-full' : 'h-24', i >= 4 && 'md:hidden')}
            />
          ))}
        {info.isError && !info.data && (
          <div className="space-y-3 rounded-xl border border-red-500/20 bg-red-950/20 p-3">
            <p className="select-text text-sm text-red-300 [overflow-wrap:anywhere]">
              <Trans>Could not load the versions: {loadError}</Trans>
            </p>
            <Button
              size="sm"
              intent="gray-outline"
              className="rounded-full"
              loading={refreshing}
              onClick={retry}
            >
              <Trans>Try again</Trans>
            </Button>
          </div>
        )}
        {info.data && !sources.length && (
          <p className="py-6 text-center text-sm text-[--muted]">
            <Trans>No versions were found.</Trans>
          </p>
        )}
        {!!sources.length && !shown.length && (
          <p className="py-6 text-center text-sm text-[--muted]">
            {typed ? (
              <Trans>No versions match.</Trans>
            ) : (
              <Trans>That pattern is not a valid regular expression.</Trans>
            )}
          </p>
        )}

        {rows.map((source, rowIndex) => {
          if (isNotice(source))
            return <Notice key={source.Id} notice={source} />;
          const matched = badgesFor(source);
          const carouselIndex = carouselCards ? windowStart + rowIndex : undefined;
          const link = directUrl(client, item.Id!, source);
          const actions = [
            ...(!download && mayDownload && downloadable(source)
              ? [
                  {
                    name: 'download',
                    label: t`Download`,
                    icon: <BiDownload />,
                    run: () => {
                      onDone();
                      void addDownloads([item], source);
                    },
                  },
                ]
              : []),
            // A TV has nowhere to paste it.
            ...(currentHost().tv
              ? []
              : [
                  {
                    name: 'copy-link',
                    label: t`Copy stream link`,
                    icon: <BiCopy />,
                    run: () =>
                      copyToClipboard(link, {
                        onSuccess: () => toast.success(t`Stream link copied`),
                        onError: () => toast.error(t`Could not copy the link`),
                      }),
                  },
                ]),
          ];
          return (
            <div
              key={source.Id}
              data-ui="version"
              data-playing={source.Id === request.playing || undefined}
              data-last-played={source === last || undefined}
              data-cached={source.aiostreams?.cached || undefined}
              className={cn("group/version relative flex min-w-0 items-start rounded-xl border border-white/5 bg-white/[0.03] transition-colors hover:border-white/10 hover:bg-white/[0.06]",
                carouselCards ? "h-full min-h-0 overflow-hidden bg-black/50" : "[contain-intrinsic-size:auto_7rem] [content-visibility:auto]",
                carouselCards && source.Id === request.playing && "border-green-500/80 ring-1 ring-inset ring-green-500/80")}
            >
              <button
                type="button"
                data-ui="version-play"
                data-carousel-index={carouselIndex}
                data-nav-start={carouselCards && carouselIndex === index || undefined}
                onFocus={carouselIndex === undefined ? undefined : () => selectIndex(carouselIndex)}
                // Inside the card's border, where an outline would ring it twice.
                data-focus="own"
                onClick={() => start(source)}
                className={cn("flex min-w-0 flex-1 items-start gap-3 rounded-xl p-3 text-start focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[--ring]", carouselCards && "h-full min-h-0 overflow-y-auto [scrollbar-width:thin] focus-visible:ring-white [[data-tv]_&]:focus-visible:ring-[3px]")}
              >
                <span
                  data-ui="version-play-icon"
                  className={cn(
                    'hidden size-9 flex-none items-center justify-center rounded-full bg-white/10 text-white transition-colors group-hover/version:bg-white group-hover/version:text-black',
                    !compact && 'sm:flex'
                  )}
                >
                  {download ? (
                    <BiDownload className="text-xl" />
                  ) : (
                    <BiPlay className="text-xl" />
                  )}
                </span>
                <span className="min-w-0 flex-1 space-y-1">
                  <span
                    data-ui="version-name"
                    className={cn(
                      'block whitespace-pre-line text-sm font-medium [overflow-wrap:anywhere]',
                      !compact && 'sm:text-base'
                    )}
                  >
                    {/* Float the menu clearance and status inside the name's
                        first line, so neither adds a separate formatter row. */}
                    {!!actions.length && (
                      <span
                        aria-hidden
                        className={cn(
                          'float-right rtl:float-left ms-2 h-6 w-8',
                          !compact && 'sm:hidden'
                        )}
                      />
                    )}
                    {source.Id === request.playing && (
                      <span
                        data-ui="version-playing"
                        className={cn(
                          'float-right rtl:float-left ms-2 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold leading-none',
                          carouselCards ? 'bg-green-600 text-white' : 'bg-white text-black'
                        )}
                      >
                        <Trans>Playing</Trans>
                      </span>
                    )}
                    {source === last && source.Id !== request.playing && (
                      <span
                        data-ui="version-last-played"
                        className="float-right rtl:float-left ms-2 whitespace-nowrap rounded-full bg-green-500/20 px-2 py-0.5 text-xs font-semibold leading-none text-green-300"
                      >
                        <Trans>Last played</Trans>
                      </span>
                    )}
                    {source.aiostreams?.name || source.Name}
                  </span>
                  {source.aiostreams?.description && (
                    <span
                      data-ui="version-description"
                      className={cn(
                        'block whitespace-pre-line text-xs text-gray-300 [overflow-wrap:anywhere]',
                        !compact && 'sm:text-sm'
                      )}
                    >
                      {source.aiostreams.description}
                    </span>
                  )}
                  {!!matched.length && (
                    <span
                      data-ui="version-badges"
                      className="flex flex-wrap gap-1 pt-1"
                    >
                      {matched.map((badge) => (
                        <BadgeChip
                          key={badge.image ?? badge.label}
                          badge={badge}
                        />
                      ))}
                    </span>
                  )}
                </span>
              </button>
              {!!actions.length && (
                <div
                  className={cn(
                    'absolute end-1.5 top-1.5',
                    !compact && 'sm:hidden'
                  )}
                >
                  <DropdownMenu
                    data-ui="version-menu"
                    align="end"
                    trigger={
                      <IconButton
                        size="sm"
                        intent="gray-basic"
                        className="rounded-full"
                        icon={<BiDotsVerticalRounded />}
                        aria-label={t`More`}
                      />
                    }
                  >
                    {actions.map((a) => (
                      <DropdownMenuItem
                        key={a.label}
                        data-name={a.name}
                        onClick={a.run}
                      >
                        {a.icon}
                        {a.label}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenu>
                </div>
              )}
              {!!actions.length && (
                <div
                  className={cn(
                    'hidden flex-none gap-1 p-2',
                    !compact && 'sm:flex'
                  )}
                >
                  {actions.map((a) => (
                    <Tooltip
                      key={a.label}
                      trigger={
                        <IconButton
                          data-ui="version-action"
                          data-name={a.name}
                          size="sm"
                          intent="gray-basic"
                          className="rounded-full"
                          icon={a.icon}
                          aria-label={a.label}
                          onClick={a.run}
                        />
                      }
                    >
                      {a.label}
                    </Tooltip>
                  ))}
                </div>
              )}
            </div>
          );
        })}

        {partial && <div ref={more} aria-hidden className="h-px" />}
      </div>
    </>
  );
}

const NOTICE_ICONS: Record<string, React.ReactNode> = {
  error: <BiErrorCircle />,
  statistic: <BiBarChartAlt2 />,
  external: <BiLink />,
};

/** An addon message, pipeline error or statistic: text, and a link at most. */
function Notice({ notice }: { notice: SourceInfo }) {
  // Other servers send the text in the name, the first line being its title.
  const [head = '', ...rest] = (notice.Name ?? '').split('\n');
  const { name, description, type, externalUrl } = notice.aiostreams ?? {
    name: head,
    description: rest.join('\n'),
    type: 'info',
  };
  const error = type === 'error';
  return (
    <div
      data-ui="version-notice"
      data-type={type}
      className={cn(
        'flex items-start rounded-xl border',
        error
          ? 'border-red-500/20 bg-red-950/20'
          : 'border-dashed border-white/10'
      )}
    >
      <div
        tabIndex={0}
        data-ui="version-notice-text"
        data-focus="own"
        className="flex min-w-0 flex-1 items-start gap-3 rounded-xl p-3 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[--ring]"
      >
        <span
          className={cn(
            'mt-0.5 flex-none text-lg',
            error ? 'text-red-300' : 'text-[--muted]'
          )}
        >
          {NOTICE_ICONS[type] ?? <BiInfoCircle />}
        </span>
        <div className="min-w-0 flex-1 select-text space-y-1 whitespace-pre-line text-sm [overflow-wrap:anywhere]">
          {name.trim() && (
            <p className={cn('font-medium', error && 'text-red-300')}>
              {name.trim()}
            </p>
          )}
          {description.trim() && (
            <p className="text-[--muted]">{description.trim()}</p>
          )}
        </div>
      </div>
      {externalUrl && (
        <div className="flex-none p-2">
          <Tooltip
            trigger={
              <IconButton
                size="sm"
                intent="gray-basic"
                className="rounded-full"
                icon={<BiLinkExternal />}
                aria-label={t`Open link`}
                onClick={() => openLink(externalUrl)}
              />
            }
          >
            <Trans>Open link</Trans>
          </Tooltip>
        </div>
      )}
    </div>
  );
}
