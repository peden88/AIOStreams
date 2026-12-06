import React from 'react';
import { t } from '@lingui/core/macro';
import { Button } from '@aiostreams/ui/button';
import { BiChevronRight } from 'react-icons/bi';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { useSession } from '@/lib/jellyfin/session';
import {
  useItemPagesOptions,
  type ItemPagesOptions,
} from '@/lib/jellyfin/queries';
import {
  cardImages,
  cardShape,
  animatedPosterOf,
  drawnRatio,
} from '@/lib/artwork/urls';
import { itemSubtitle, progressOf } from '@/lib/format';
import { href, itemPath } from '@/lib/paths';
import { Anchor } from '@/components/anchor';
import { navWait } from '@/lib/input';
import { remember } from '@/lib/input/focus';
import { settings, useSetting } from '@/lib/settings';
import { background, tvPerformance } from '@/lib/performance';
import { StandardItemsRow } from './items-row-standard';
import { useRowWindow } from '@/lib/performance/rows';
import { canShrink, shrinkArtwork } from '@/lib/artwork/shrink';
import { drawnArtwork, artworkKey } from '@/lib/artwork/drawn';
import { preloadImage } from '@/lib/cache/images';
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
  const row = useRowWindow(first);
  const [artwork] = useSetting(settings.performance.artwork);
  const [ratio] = useSetting(settings.performance.ratio);
  const options = useItemPagesOptions(parentId, {
    ...query,
    pageSize: ROW_PAGE,
    enabled: row.foreground && row.shown,
  });
  const key = JSON.stringify(options.queryKey);
  const latest = React.useRef(options);
  latest.current = options;
  const cached = queryClient.getQueryData(options.queryKey);
  const empty =
    !!cached?.pages.length && cached.pages.every((page) => !page.Items?.length);
  const pages = useInfiniteQuery({
    ...options,
    enabled: row.shown && (row.foreground || empty),
  });
  const items = React.useMemo(
    () => pages.data?.pages.flatMap((p) => p.Items ?? []) ?? [],
    [pages.data]
  );
  const landscape =
    items.length > 0 &&
    items.filter((i) => cardShape(i) === 'landscape').length > items.length / 2;
  React.useEffect(() => {
    if (!row.speculative || pages.data) return;
    const controller = new AbortController();
    const el = row.ref.current;
    const rect = el?.getBoundingClientRect();
    const distance = rect
      ? Math.max(0, rect.top - innerHeight, -rect.bottom)
      : 0;
    void background.enqueue(key, 2 + distance / 1000, controller.signal, () =>
      queryClient.prefetchInfiniteQuery(latest.current)
    );
    return () => controller.abort();
  }, [row.speculative, pages.data, key, queryClient, row.ref]);

  React.useEffect(() => {
    const el = row.ref.current;
    if (!row.speculative || !artwork || !items.length || !el) return;
    const controller = new AbortController();
    const px = drawnRatio();
    // Home card widths are responsive. Warm a close rendition and let the
    // worker reuse it by artwork key; visible cards can refine if necessary.
    for (const item of items.slice(0, artwork)) {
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
        5,
        controller.signal,
        async () => {
          if (drawnArtwork(src)) return;
          if (!canShrink) return preloadImage(src);
          const job = shrinkArtwork(src, width, height, el, true);
          const result = await job.promise;
          if ('bitmap' in result) result.bitmap.close();
          if ('plain' in result) await preloadImage(src);
        }
      );
    }
    return () => controller.abort();
  }, [row.speculative, row.ref, artwork, ratio, items, landscape, client]);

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
                { maxWidth: width }
              )
            }
            animated={animatedPosterOf(item)}
            title={item.Name ?? ''}
            subtitle={itemSubtitle(item)}
            itemType={item.Type}
            watched={item.UserData?.Played}
            favourite={item.UserData?.IsFavorite}
            unwatched={item.UserData?.UnplayedItemCount ?? undefined}
            progress={progressOf(item)}
          />
        </ItemMenu>
      )),
    [row.draw, items, landscape, client]
  );
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = pages;
  const more = React.useCallback(() => {
    if (row.foreground && row.shown && hasNextPage && !isFetchingNextPage)
      void fetchNextPage();
  }, [
    row.foreground,
    row.shown,
    hasNextPage,
    isFetchingNextPage,
    fetchNextPage,
  ]);

  // Seed the native focus engine after remounting the same catalog row.
  // Never actually move focus from the current row.
  React.useLayoutEffect(() => {
    if (!row.draw || !row.focusAddress.current) return;
    const address = row.focusAddress.current;
    const link = Array.from(
      row.ref.current?.querySelectorAll<HTMLElement>(
        '[data-ui="media-row-item"] a[href]'
      ) ?? []
    ).find((el) => el.getAttribute('href') === address);
    if (link) remember(link);
  }, [row.draw, cards, row.ref, row.focusAddress]);

  // A successful empty row has always been omitted, even with virtualisation.
  if (pages.data && !items.length) return <div ref={row.ref} hidden />;

  const waiting = !row.draw || !pages.data;
  return (
    <div
      ref={row.ref}
      onFocusCapture={(e) => {
        row.focus(true);
        const target = e.target.closest('[data-ui="media-row-item"]');
        if (!target || !target.parentElement) return;
        row.focusIndex.current = Array.from(
          target.parentElement.children
        ).indexOf(target);
        row.focusAddress.current = e.target.getAttribute('href');
      }}
      onBlurCapture={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) row.focus(false);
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
      ) : (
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
            pages.isError && row.foreground && !pages.data ? (
              <Button
                size="sm"
                intent="gray-outline"
                onClick={() => void pages.refetch()}
              >{t`Retry`}</Button>
            ) : undefined
          }
          waiting={!row.draw}
          loadingMore={isFetchingNextPage}
          startIndex={row.focusIndex.current}
          onEndReached={more}
        >
          {cards}
        </MediaRow>
      )}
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
