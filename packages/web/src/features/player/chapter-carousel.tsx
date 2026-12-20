import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import React from 'react';
import { LuPlay } from 'react-icons/lu';
import { Drawer } from '@aiostreams/ui/drawer';
import { cn } from '@aiostreams/ui/core/styling';
import { MediaRow } from '@/components/media/media-row';
import { clock, fullTitle } from '@/lib/format';
import { focusDialog, useDialogStart, useRestoreFocus } from '@/lib/input';
import { chapterAt, chapterSeekMs, CHAPTER_SNAP_MS, type Chapter } from '@/lib/playback/chapters';
import type { PlayerController } from '@/lib/playback/controller';
import { usePlayhead } from '@/lib/playback/playhead';
import type { ThumbnailFeed } from '@/lib/playback/thumbnails';
import { chapterPreviewWindow } from '@/lib/performance/chapter-carousel';
import { useLatest } from '@/hooks/use-latest';
import type { BaseItemDto } from '@/lib/jellyfin/types';
import { useChapterPictures } from './chapters';
import { useVodCarouselContent, VOD_CAROUSEL_OVERLAY, PLAYER_CAROUSEL_ROW, PLAYER_CAROUSEL_WIDTH } from './carousel-layout';

const NO_CHAPTERS: Chapter[] = [];
const still = () => () => {};

function chapterName(chapter: Chapter, index: number) {
  const number = index + 1;
  return chapter.title || t`Chapter ${number}`;
}

/** The same compact, focus-driven row as the episode selector, with seeks
 * instead of stream changes. Only the nearby preview window requests frames. */
export function ChapterCarouselSheet({ item, player, open, onClose }: {
  item: BaseItemDto;
  player: PlayerController;
  open: boolean;
  onClose(): void;
}) {
  const carouselContent = useVodCarouselContent();
  const chapters = player.chapters ?? NO_CHAPTERS;
  const feed = player.thumbnails;
  const current = usePlayhead(player.playhead, h =>
    Math.max(0, chapterAt(chapters, h.positionMs + CHAPTER_SNAP_MS)), open);
  const [highlighted, setHighlighted] = React.useState<number>();
  const [visible, setVisible] = React.useState<[number, number]>();
  const selected = Math.min(highlighted ?? current, chapters.length - 1);
  const window = chapterPreviewWindow(chapters, selected, visible);
  useChapterPictures(player, open, window);
  const latest = useLatest(player);
  const restoreFocus = useRestoreFocus(open);
  const list = React.useRef<HTMLDivElement>(null);
  useDialogStart(list, open && chapters.length > 0);
  const onView = React.useCallback((first: number, last: number) => {
    setVisible(previous => previous?.[0] === first && previous?.[1] === last ? previous : [first, last]);
  }, []);
  const close = React.useCallback(() => {
    setHighlighted(undefined);
    setVisible(undefined);
    onClose();
  }, [onClose]);
  const pick = React.useCallback((startMs: number) => {
    const { seek, thumbnails } = latest.current;
    seek(chapterSeekMs(startMs, thumbnails));
    close();
  }, [latest, close]);
  // The dialog content mounts afresh at the current chapter each time.
  const preview = chapters[selected];
  const position = selected + 1;
  const total = chapters.length;
  const end = chapters[selected + 1]?.startMs ?? player.state.durationMs;
  return (
    <Drawer data-ui="dialog" data-name="chapters" data-chapter-carousel
      open={open} onOpenChange={next => { if (!next) close(); }}
      onOpenAutoFocus={focusDialog} onCloseAutoFocus={restoreFocus}
      title={t`Chapters`} headerClass="sr-only" side="bottom" size="md"
      overlayClass={VOD_CAROUSEL_OVERLAY} contentClass={carouselContent}
      closeClass="end-2 top-1 [&_svg]:size-4"
    >
      <div data-ui="player-chapters-header" className="flex min-h-0 flex-none items-center justify-between gap-2 px-4 pe-10 pt-1.5">
        <p className="min-w-0 truncate text-sm font-semibold">{fullTitle(item)}</p>
        <span data-ui="chapter-carousel-position" className="shrink-0 text-xs tabular-nums text-white/70">
          {preview ? t`Chapter ${position} of ${total}` : t`Chapters`}
        </span>
      </div>
      <div ref={list} data-ui="vod-chapter-carousel" className={PLAYER_CAROUSEL_ROW}>
        {open && chapters.length > 0 && (
          <MediaRow shape="wide" itemClass={PLAYER_CAROUSEL_WIDTH} startIndex={current} stableCards onVisibleRange={onView}>
            {chapters.map((chapter, index) => (
              <ChapterTile key={`${chapter.startMs}-${index}`} chapter={chapter} index={index} current={index === current}
                feed={feed} onHighlight={setHighlighted} onPick={pick} />
            ))}
          </MediaRow>
        )}
      </div>
      {preview && (
        <div data-ui="player-chapter-summary" className="min-h-0 flex-1 overflow-hidden px-4 pt-1.5 pb-[max(0.25rem,env(safe-area-inset-bottom))]">
          <p className="truncate text-xs leading-snug text-white/90">
            <span className="font-semibold text-white">{chapterName(preview, selected)}</span>
            {' — '}{clock(preview.startMs)}
            {end > preview.startMs && <> – {clock(end)} · {clock(end - preview.startMs)}</>}
          </p>
        </div>
      )}
    </Drawer>
  );
}

const ChapterTile = React.memo(function ChapterTile({ chapter, index, current, feed, onHighlight, onPick }: {
  chapter: Chapter;
  index: number;
  current: boolean;
  feed?: ThumbnailFeed;
  onHighlight(index: number): void;
  onPick(startMs: number): void;
}) {
  const picture = React.useSyncExternalStore(feed?.subscribe ?? still,
    () => feed?.kept()?.get(chapter.startMs));
  const title = chapterName(chapter, index);
  return (
    <button type="button" data-ui="player-chapter" data-current={current || undefined}
      data-nav-start={current || undefined} aria-current={current || undefined} data-focus="own"
      onFocus={() => onHighlight(index)} onPointerEnter={event => { if (event.pointerType === 'mouse') onHighlight(index); }}
      onClick={() => onPick(chapter.startMs)}
      className={cn('block w-full min-w-0 rounded-lg text-start outline-none hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-white [[data-tv]_&]:focus-visible:ring-[3px]',
        current && 'ring-2 ring-green-500')}>
      <div data-ui="player-chapter-image" className="relative flex aspect-video w-full items-center justify-center overflow-hidden rounded-md bg-gray-900">
        {picture ? <img src={picture.src} alt="" decoding="async" className="absolute inset-0 h-full w-full object-cover" /> :
          <span className="text-2xl font-bold tabular-nums text-white/30">{index + 1}</span>}
        {current && (
          <span className="absolute bottom-1 start-1 flex max-w-[calc(100%-0.5rem)] items-center gap-0.5 rounded bg-black/80 px-1 py-0.5 text-[0.625rem] leading-none font-semibold">
            <LuPlay className="size-3 shrink-0 text-green-400" />
            <span className="truncate"><Trans>Now playing</Trans></span>
          </span>
        )}
      </div>
      <p className="mt-0.5 truncate px-0.5 text-xs font-semibold leading-tight">{title}</p>
      <p className="truncate px-0.5 text-[0.625rem] leading-tight tabular-nums text-white/70">{clock(chapter.startMs)}</p>
    </button>
  );
});
