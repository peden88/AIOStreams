import { cn } from '@aiostreams/ui/core/styling';
import { currentHost } from '@/lib/hosts';
import { settings, useSetting } from '@/lib/settings';
import { supportsVisualPolish, type CarouselHeight, type CarouselOpacity, type LiveCarouselHeight } from '@/lib/performance/visual-polish';

/** Shared compact VOD overlay. Keep the existing CSS variable names so a
 * user's episode-carousel custom CSS still works. On very short screens a
 * minimum height keeps the controls and synopsis usable. */
const VOD_HEIGHT: Record<CarouselHeight, string> = {
  25: '[--episode-height:max(25vh,var(--episode-min-height,10.5rem))] supports-[height:100dvh]:[--episode-height:max(25dvh,var(--episode-min-height,10.5rem))] [--episode-scale:0.714]',
  30: '[--episode-height:max(30vh,var(--episode-min-height,10.5rem))] supports-[height:100dvh]:[--episode-height:max(30dvh,var(--episode-min-height,10.5rem))] [--episode-scale:0.857]',
  35: '[--episode-height:max(35vh,var(--episode-min-height,10.5rem))] supports-[height:100dvh]:[--episode-height:max(35dvh,var(--episode-min-height,10.5rem))] [--episode-scale:1]',
  40: '[--episode-height:max(40vh,var(--episode-min-height,10.5rem))] supports-[height:100dvh]:[--episode-height:max(40dvh,var(--episode-min-height,10.5rem))] [--episode-scale:1.143]',
  45: '[--episode-height:max(45vh,var(--episode-min-height,10.5rem))] supports-[height:100dvh]:[--episode-height:max(45dvh,var(--episode-min-height,10.5rem))] [--episode-scale:1.286]',
  50: '[--episode-height:max(50vh,var(--episode-min-height,10.5rem))] supports-[height:100dvh]:[--episode-height:max(50dvh,var(--episode-min-height,10.5rem))] [--episode-scale:1.429]',
};

const VOD_GRADIENT: Record<CarouselOpacity, string> = {
  0: 'from-black via-black to-black/70',
  40: 'from-black/40 via-black/40 to-black/[0.28]',
  55: 'from-black/[0.55] via-black/[0.55] to-black/[0.385]',
  70: 'from-black/70 via-black/70 to-black/[0.49]',
  85: 'from-black/85 via-black/85 to-black/[0.595]',
  100: 'from-black via-black to-black',
};

const VOD_BASE = '[@media(pointer:fine)_and_(min-height:501px)]:[--episode-min-height:12.5rem] [[data-tv]_&]:[--episode-min-height:10.5rem] !m-0 !w-full !max-w-none !rounded-none !border-0 !shadow-none !bg-transparent h-[var(--episode-height)] flex flex-col gap-0 overflow-hidden bg-gradient-to-t p-0 text-white';

/** Keep the opening slide, but don't retain a closed sheet or its backdrop
 * for an exit animation. The renderer can briefly paint the old layer after
 * sliding it out; hiding on the close commit also lets Radix restore focus
 * without depending on animationend. */
const IMMEDIATE_CAROUSEL_EXIT = 'data-[state=closed]:!hidden data-[state=closed]:!animate-none data-[state=closed]:!transition-none';
export const VOD_CAROUSEL_OVERLAY = cn('!bg-transparent', IMMEDIATE_CAROUSEL_EXIT);

export function useVodCarouselContent() {
  const [height] = useSetting(settings.controls.vodCarouselHeight);
  const [opacity] = useSetting(settings.controls.vodCarouselOpacity);
  const app = supportsVisualPolish(currentHost().name);
  return cn(VOD_BASE, VOD_HEIGHT[app ? height : 35], VOD_GRADIENT[app ? opacity : 0], IMMEDIATE_CAROUSEL_EXIT);
}

// The shared MediaRow normally cancels its focus-ring padding with a negative
// bottom margin. Inside a finite-height player drawer we need that clearance
// to remain in flow, plus a small gap before the synopsis. Account for it in
// the thumbnail width budget rather than squeezing/clipping the summary.
export const PLAYER_CAROUSEL_ROW = 'min-h-0 flex-none overflow-hidden ps-4 pe-4 pb-1 lg:pe-10 [&_[data-ui=media-row-nav]_button]:size-6 [&_[data-ui=media-row-nav]_svg]:size-4 [@media(pointer:fine)]:[--episode-chrome:10.25rem] [[data-tv]_&]:[--episode-chrome:8.25rem] [@media(max-height:500px)]:[--episode-chrome:8.25rem] [@media(max-height:500px)]:[&_[data-ui=media-row-nav]]:hidden';

export const PLAYER_CAROUSEL_WIDTH = 'basis-[clamp(4.2rem,calc(19.6vw*var(--episode-scale,1)),calc(15.4rem*var(--episode-scale,1)))] max-w-[max(4.2rem,calc((var(--episode-height,35vh)_-_var(--episode-chrome,8.25rem))*16/9+0.7rem))] ps-[0.7rem]';

/** Live cards have fixed-size text and guide information, so let exceptionally
 * short displays grow to fit the content instead of clipping the synopsis. */
export const LIVE_HEIGHT: Record<LiveCarouselHeight, string> = {
  0: '',
  25: 'min-h-[25vh] supports-[height:100dvh]:min-h-[25dvh]',
  30: 'min-h-[30vh] supports-[height:100dvh]:min-h-[30dvh]',
  35: 'min-h-[35vh] supports-[height:100dvh]:min-h-[35dvh]',
  40: 'min-h-[40vh] supports-[height:100dvh]:min-h-[40dvh]',
  45: 'min-h-[45vh] supports-[height:100dvh]:min-h-[45dvh]',
  50: 'min-h-[50vh] supports-[height:100dvh]:min-h-[50dvh]',
};

export const LIVE_GRADIENT: Record<CarouselOpacity, string> = {
  0: 'from-black via-black/85 to-transparent',
  40: 'from-black/40 via-black/[0.34] to-transparent',
  55: 'from-black/[0.55] via-black/[0.4675] to-transparent',
  70: 'from-black/70 via-black/[0.595] to-transparent',
  85: 'from-black/85 via-black/[0.7225] to-transparent',
  100: 'from-black via-black to-black',
};
