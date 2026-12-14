import React from 'react';
import { t } from '@lingui/core/macro';
import { Button } from '@aiostreams/ui/button';
import { BiChevronRight } from 'react-icons/bi';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { useSession } from '@/lib/jellyfin/session';
import {
  useItemPagesOptions,
  usePredictiveTitles,
  type ItemPagesOptions,
} from '@/lib/jellyfin/queries';
import {
  cardImages,
  cardShape,
  animatedPosterOf,
  drawnRatio,
} from '@/lib/artwork/urls';
import { itemSubtitle, progressOf } from '@/lib/format';
import { HybridBrowse } from './hybrid-browse';
import { appBridge } from '@/lib/hosts/shell/bridge';
import { href, itemPath, navigate } from '@/lib/paths';
import { Anchor } from '@/components/anchor';
import { navWait } from '@/lib/input';
import { remember } from '@/lib/input/focus';
import { settings, useSetting } from '@/lib/settings';
import { currentHost } from '@/lib/hosts';
import { background, tvPerformance } from '@/lib/performance';
import { StandardItemsRow } from './items-row-standard';
import { useRowWindow } from '@/lib/performance/rows';
import { addressOf } from '@/lib/input/row-navigation';
import { shouldPageAhead } from '@/lib/performance/policy';
import { canShrink, shrinkArtwork } from '@/lib/artwork/shrink';
import { drawnArtwork, artworkKey } from '@/lib/artwork/drawn';
import { preloadImage } from '@/lib/cache/images';
import { alreadySaved } from '@/lib/cache';
import { useSnapshot, countSnapshot } from '@/lib/performance/use-snapshot';
import { whenHomeIdle, homeMoving } from '@/lib/performance/home-idle';
import { anchorItems, nearSnapshotEdge, posterWidth } from '@/lib/performance/snapshot-policy';
import { MediaRow } from './media-row';
import { PosterCard } from './cards';
import { ItemMenu } from './item-menu';

export const ROW_PAGE = 20;

/** Near rows use the existing foreground query. Distant rows only warm the same
 * cache key, and their artwork is decoded by the existing worker pipeline. */
function TvItemsRow({
  id,
  parentId,
  query,
  title,
  label,
  link,
  first,
}: {
  id: string;
  parentId: string;
  query?: Omit<ItemPagesOptions, 'pageSize' | 'enabled'>;
  title: string;
  label?: string | null;
  link: string;
  first: boolean;
}) {
  const { client } = useSession();
  const queryClient = useQueryClient();
  const [on] = useSetting(settings.performance.snapshots);
  const [size] = useSetting(settings.performance.snapshotCount);
  const [cache] = useSetting(settings.cache.enabled);
  const [home] = useSetting(settings.cache.categories.home);
  const [art] = useSetting(settings.cache.categories.artwork);
  const count = on && cache && home && id.startsWith('view:') && currentHost().name === 'android-app' ? size : 0;
  const row = useRowWindow(first, !!count);
  const { limits } = row;
  const artwork = limits.artwork;
  const [focusedIndex, setFocusedIndex] = React.useState(-1);
  const [horizontalDirection, setHorizontalDirection] = React.useState<1 | -1>(1);
  const warmTimer = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const lean = currentHost().name === 'android-app' && !!currentHost().tv;
  React.useEffect(() => () => clearTimeout(warmTimer.current), []);
  React.useEffect(() => { if (!row.shown) clearTimeout(warmTimer.current); }, [row.shown]);
  const [ratio] = useSetting(settings.performance.ratio);
  const options = useItemPagesOptions(parentId, {
    ...query,
    pageSize: ROW_PAGE,
    snapshotCount: count || undefined,
    enabled: row.foreground && row.shown,
  });
  const key = JSON.stringify(options.queryKey);
  const snap = useSnapshot(options.queryKey,count,row.focused,row.shown);
  const latest = React.useRef(options);
  latest.current = options;
  const cached = queryClient.getQueryData(options.queryKey);
  const empty =
    !!cached?.pages.length && cached.pages.every((page) => !page.Items?.length);
  const pages = useInfiniteQuery({
    ...options,
    staleTime: count ? (query => query.state.dataUpdatedAt < snap.refreshAt ? 0 : snap.ttl) : options.staleTime,
    enabled: row.shown && (count ? snap.ready && (snap.settled || (row.foreground && !cached)) : row.foreground || empty),
  });
  const activeId = React.useRef<string | undefined>(undefined);
  const freshItems = React.useMemo(
    () => pages.data?.pages.flatMap((p) => p.Items ?? []) ?? [],
    [pages.data]
  );
  const items = React.useMemo(() => count && row.focused ?
    anchorItems(freshItems,activeId.current,row.focusIndex.current) : freshItems,
    [freshItems,count,row.focused,row.focusIndex]);
  usePredictiveTitles(items, focusedIndex, horizontalDirection, row.shown && (!count || snap.settled), limits.predictiveTitles);
  const forced = snap.refreshAt > pages.dataUpdatedAt;
  // Every displayed Home catalogue gets a turn, including those never visited.
  // The idle queue is serial and only schedules the first page of compact rows.
  React.useEffect(() => {
    if (!count || !row.shown || !snap.ready || row.focused || (!limits.rows && !forced) ||
        (!forced && (pages.data?.pages.length ?? 0) > 1)) return;
    let cancel: (()=>void) | undefined;
    const enqueue = () => {
      cancel = whenHomeIdle(async () => {
        const opts = latest.current;
        const state = queryClient.getQueryState(opts.queryKey);
        if (state?.fetchStatus === 'fetching' ||
            (!forced && state?.data && !state.isInvalidated && Date.now()-state.dataUpdatedAt<snap.ttl)) return;
        countSnapshot('fills');
        await queryClient.prefetchInfiniteQuery({...opts, staleTime:forced?0:snap.ttl});
      });
    };
    const remaining = forced || queryClient.getQueryState(latest.current.queryKey)?.isInvalidated
      ? 0 : pages.dataUpdatedAt + snap.ttl - Date.now();
    const timer = setTimeout(enqueue,Math.max(0,remaining));
    return ()=>{clearTimeout(timer);cancel?.();};
  },[count,forced,snap.refreshAt,row.shown,row.focused,snap.ready,snap.ttl,key,limits.rows,queryClient,pages.dataUpdatedAt,pages.data?.pages.length]);
  const landscape = React.useMemo(() =>
    items.length > 0 &&
    items.filter((i) => cardShape(i) === 'landscape').length > items.length / 2,
    [items]
  );
  React.useEffect(() => {
    if (count || !row.speculative || pages.data) return;
    const controller = new AbortController();
    void background.enqueue(key, 2 + row.distance.current / 1000, controller.signal, () =>
      queryClient.prefetchInfiniteQuery(latest.current)
    );
    return () => controller.abort();
  }, [count,row.speculative, pages.data, key, queryClient, row.distance]);

  React.useEffect(() => {
    if (!count || !row.shown || !art || !artwork || !limits.rows || !items.length) return;
    const controller = new AbortController();
    const cancel = items.slice(0,count).map(item=>{
      const shape = landscape ? 'landscape' : cardShape(item);
      const src = cardImages(client,item,shape,{maxWidth:posterWidth(shape==='landscape')})[0];
      if (!src || alreadySaved(src)) return;
      return whenHomeIdle(async ()=>{
        if (controller.signal.aborted || alreadySaved(src)) return;
        countSnapshot('posters');
        const request = new AbortController();
        const abort = ()=>request.abort();
        controller.signal.addEventListener('abort',abort,{once:true});
        const timeout = setTimeout(abort,10000);
        try { await preloadImage(src,request.signal,true); }
        finally { clearTimeout(timeout);controller.signal.removeEventListener('abort',abort); }
      },true);
    });
    return ()=>{controller.abort();cancel.forEach(stop=>stop?.());};
  },[count,art,!!artwork,!!limits.rows,row.shown,items,client,landscape,ratio]);
  React.useEffect(() => {
    if (count && !snap.settled) return;
    const el = row.ref.current;
    const horizontal = focusedIndex >= 0 && limits.rows >= 6;
    if ((!row.speculative && !horizontal) || !row.shown || !artwork || !items.length || !el) return;
    const controller = new AbortController();
    const px = drawnRatio();
    // Home card widths are responsive. Warm a close rendition and let the
    // worker reuse it by artwork key; visible cards can refine if necessary.
    const start = !horizontal ? 0 : horizontalDirection > 0
      ? Math.max(0, focusedIndex - 2)
      : Math.max(0, focusedIndex - artwork + 3);
    const end = horizontal && horizontalDirection < 0
      ? Math.min(items.length, focusedIndex + 3) : start + artwork;
    const warm = items.slice(start, end);
    if (horizontal && horizontalDirection < 0) warm.reverse();
    const timer = setTimeout(() => {
    for (const item of warm) {
      const shape = landscape ? 'landscape' : cardShape(item);
      const css = shape === 'landscape' ? 320 : 184;
      const width = Math.round(css * px);
      const height = Math.round(
        width * (shape === 'landscape' ? 9 / 16 : shape === 'square' ? 1 : 1.5)
      );
      const src = cardImages(client, item, shape, { maxWidth: css })[0];
      if (!src) continue;
      void background.enqueue(
        `art:${artworkKey(src)}:${width}x${height}`,
        horizontal ? 4 : 5,
        controller.signal,
        async () => {
          const kept = drawnArtwork(src);
          if (kept && kept.width >= width && kept.height >= height) return;
          if (!canShrink) return preloadImage(src, controller.signal);
          const job = shrinkArtwork(src, width, height, el, true);
          const cancel = () => job.cancel();
          controller.signal.addEventListener('abort', cancel, { once: true });
          try {
            const result = await job.promise;
            if ('bitmap' in result) result.bitmap.close();
            if ('plain' in result && !controller.signal.aborted) await preloadImage(src, controller.signal);
          } finally { controller.signal.removeEventListener('abort', cancel); }
        }
      );
    }
    }, horizontal ? 120 : 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [count,snap.settled,row.speculative, row.shown, row.ref, artwork, ratio, items, landscape, client, focusedIndex, horizontalDirection, limits.rows]);

  const cards = React.useMemo(
    () =>
      row.draw &&
      items.map((item) => (
        <ItemMenu key={item.Id} item={item}>
          <PosterCard
            href={href(itemPath(item))}
            shape={landscape ? 'landscape' : cardShape(item)}
            image={(width) =>
              cardImages(
                client,
                item,
                landscape ? 'landscape' : cardShape(item),
                { maxWidth: count ? posterWidth(landscape || cardShape(item)==='landscape') : width }
              )
            }
            animated={animatedPosterOf(item)}
            title={item.Name ?? ''}
            subtitle={itemSubtitle(item)}
            itemType={item.Type}
            pinItem={item}
            watched={item.UserData?.Played}
            favourite={item.UserData?.IsFavorite}
            unwatched={item.UserData?.UnplayedItemCount ?? undefined}
            progress={progressOf(item)}
          />
        </ItemMenu>
      )),
    [count,row.draw, items, landscape, client]
  );
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = pages;
  const more = React.useCallback(() => {
    if (count && (!row.focused || !snap.settled || homeMoving())) return;
    if (row.foreground && row.shown && hasNextPage && !isFetchingNextPage)
      void fetchNextPage({ cancelRefetch: false });
  }, [
    count,row.focused,snap.settled,row.foreground,
    row.shown,
    hasNextPage,
    isFetchingNextPage,
    fetchNextPage,
  ]);

  React.useEffect(() => {
    if (count && !snap.settled) return;
    if (!row.shown || !hasNextPage || pages.isFetching || pages.isFetchNextPageError ||
        !shouldPageAhead(focusedIndex, items.length, limits.rows)) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void background.enqueue('page:' + key, 2, controller.signal, () =>
        fetchNextPage({ cancelRefetch: false })
      );
    }, 150);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [count,snap.settled,row.shown, hasNextPage, pages.isFetching, pages.isFetchNextPageError, focusedIndex, items.length, limits.rows, key, fetchNextPage]);

  // Seed the native focus engine after remounting the same catalog row.
  // Never actually move focus from the current row.
  React.useLayoutEffect(() => {
    if (!row.draw || !row.focusAddress.current) return;
    const address = row.focusAddress.current;
    const links = row.ref.current?.querySelectorAll<HTMLElement>(
      '[data-row-index] a[data-href], [data-row-index] a[href]'
    );
    if (!links) return;
    const link = Array.from(links).find((el) => addressOf(el) === address);
    if (link) remember(link);
  }, [row.draw, cards, row.ref, row.focusAddress]);

  React.useEffect(() => {
    if (!row.foreground || !row.shown || !pages.data || items.length || !hasNextPage ||
      pages.isFetching || pages.isFetchNextPageError) return;
    void fetchNextPage({ cancelRefetch: false });
  }, [row.foreground, row.shown, pages.data, items.length, hasNextPage, pages.isFetching, pages.isFetchNextPageError, fetchNextPage]);
  // A D-pad repeat updates warmup targets. The scroller owns its window and
  // focus, so it need not rebuild its slides on each move to the next card.
  const waiting = !row.draw || !pages.data || (!items.length && !!hasNextPage);
  const showRetry = pages.isError && row.foreground && !pages.data;
  const { refetch } = pages;
  const [nativeBrowse] = useSetting(settings.performance.hybridBrowse);
  const hybrid = nativeBrowse && lean && row.shown && row.draw && id.startsWith('view:') &&
    appBridge()?.version.includes('-nightly.hybrid.');
  const media = React.useMemo(() => row.parked ? null : (
      <MediaRow
        id={id}
        title={
          <Anchor
            href={href(link)}
            className="group/title inline-flex items-baseline gap-2"
          >
            {title}
            {label && (
              <span className="text-sm font-normal text-[--muted]">
                {label}
              </span>
            )}
            <BiChevronRight className="self-center text-xl text-[--muted] transition-transform group-hover/title:translate-x-0.5 rtl:-scale-x-100 rtl:group-hover/title:-translate-x-0.5" />
          </Anchor>
        }
        shape={landscape ? 'wide' : 'poster'}
        loading={waiting}
        action={
          showRetry ? (
            <Button
              size="sm"
              intent="gray-outline"
              onClick={() => void refetch()}
            >{t`Retry`}</Button>
          ) : hybrid && items.length ? (
            <HybridBrowse title={title} items={items} select={item => navigate(itemPath(item))} />
          ) : undefined
        }
        waiting={!row.draw}
        loadingMore={isFetchingNextPage}
        stableCards={!!count}
        retainFirstCard={!!count}
        startIndex={row.focusIndex.current}
        onEndReached={more}
      >
        {cards}
      </MediaRow>
    ), [hybrid, items, count,row.parked, row.draw, row.focusIndex, id, link, title, label, landscape,
      waiting, showRetry, refetch, isFetchingNextPage, more, cards]);

  // A successful empty row is omitted only once its catalog has been exhausted.
  if (pages.data && !items.length && !hasNextPage) return <div ref={row.ref} hidden />;

  return (
    <div
      ref={row.ref}
      onFocusCapture={(e) => {
        row.focus(true);
        const target = e.target.closest('[data-ui="media-row-item"]');
        if (!target || !target.parentElement) {
          clearTimeout(warmTimer.current);
          setFocusedIndex(-1);
          return;
        }
        const next = Number(target.getAttribute('data-row-index') ?? Array.from(target.parentElement.children).indexOf(target));
        activeId.current = items[next]?.Id ?? undefined;
        const previous = row.focusIndex.current;
        // Horizontal demand bypasses the idle gate before the last cached card.
        if (count && next > previous && nearSnapshotEdge(next,items.length) &&
            hasNextPage && !pages.isFetching) void fetchNextPage({cancelRefetch:false});
        row.focusIndex.current = next;
        row.focusAddress.current = addressOf(e.target);
        const warm = () => {
          if (next !== previous) setHorizontalDirection(next > previous ? 1 : -1);
          setFocusedIndex(next);
        };
        clearTimeout(warmTimer.current);
        // Record actual focus immediately, but publish only the last speculative
        // target in a burst instead of rebuilding query/artwork effects per key.
        if (lean) warmTimer.current = setTimeout(warm, count ? snap.rest : 120);
        else warm();
      }}
      onBlurCapture={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) {
          clearTimeout(warmTimer.current);
          activeId.current = undefined;
          row.focus(false);
          setFocusedIndex(-1);
        }
      }}
    >
      {row.parked ? (
        <div
          data-ui="virtual-catalog-row"
          data-row-placeholder={id}
          ref={row.shown ? navWait : undefined}
          aria-hidden="true"
          style={{ height: row.height }}
        />
      ) : media}
    </div>
  );
}

export function ItemsRow(props: React.ComponentProps<typeof TvItemsRow>) {
  return tvPerformance() ? (
    <TvItemsRow {...props} />
  ) : (
    <StandardItemsRow {...props} />
  );
}
