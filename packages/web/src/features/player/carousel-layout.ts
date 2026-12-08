import { cn } from '@aiostreams/ui/core/styling';
import { currentHost } from '@/lib/hosts';
import { settings, useSetting } from '@/lib/settings';
import { supportsVisualPolish, type CarouselHeight, type CarouselOpacity, type LiveCarouselHeight } from '@/lib/performance/visual-polish';

/** Shared compact VOD overlay. Keep the existing CSS variable names so a
 * user's episode-carousel custom CSS still works. On very short screens a
 * minimum height for custom choices keeps the controls and synopsis usable. */
const VOD_HEIGHT: Record<CarouselHeight, string> = {
  25: '[--episode-height:max(25vh,8.5rem)] supports-[height:100dvh]:[--episode-height:max(25dvh,8.5rem)] [--episode-scale:0.714]',
  30: '[--episode-height:max(30vh,8.5rem)] supports-[height:100dvh]:[--episode-height:max(30dvh,8.5rem)] [--episode-scale:0.857]',
  35: '[--episode-height:35vh] supports-[height:100dvh]:[--episode-height:35dvh] [--episode-scale:1]',
  40: '[--episode-height:40vh] supports-[height:100dvh]:[--episode-height:40dvh] [--episode-scale:1.143]',
  45: '[--episode-height:45vh] supports-[height:100dvh]:[--episode-height:45dvh] [--episode-scale:1.286]',
  50: '[--episode-height:50vh] supports-[height:100dvh]:[--episode-height:50dvh] [--episode-scale:1.429]',
};

const VOD_GRADIENT: Record<CarouselOpacity, string> = {
  0: 'from-black via-black to-black/70',
  40: 'from-black/40 via-black/40 to-black/[0.28]',
  55: 'from-black/[0.55] via-black/[0.55] to-black/[0.385]',
  70: 'from-black/70 via-black/70 to-black/[0.49]',
  85: 'from-black/85 via-black/85 to-black/[0.595]',
  100: 'from-black via-black to-black',
};

const VOD_BASE = '!m-0 !w-full !max-w-none !rounded-none !border-0 !shadow-none !bg-transparent h-[var(--episode-height)] flex flex-col gap-0 overflow-hidden bg-gradient-to-t p-0 text-white';

export function useVodCarouselContent() {
  const [height] = useSetting(settings.controls.vodCarouselHeight);
  const [opacity] = useSetting(settings.controls.vodCarouselOpacity);
  const app = supportsVisualPolish(currentHost().name);
  return cn(VOD_BASE, VOD_HEIGHT[app ? height : 35], VOD_GRADIENT[app ? opacity : 0]);
}

export const PLAYER_CAROUSEL_ROW = 'min-h-0 flex-none overflow-hidden ps-4 pe-4 lg:pe-10 [&_.UI-Carousel__innerContent]:mt-2 [&_.UI-Carousel__innerContent]:-ms-[0.7rem] [&_[data-ui=media-row-nav]_button]:size-6 [&_[data-ui=media-row-nav]_svg]:size-4 [@media(pointer:fine)]:[--episode-chrome:9.5rem] [[data-tv]_&]:[--episode-chrome:7.5rem] [@media(max-height:500px)]:[--episode-chrome:7.5rem] [@media(max-height:500px)]:[&_[data-ui=media-row-nav]]:hidden';

export const PLAYER_CAROUSEL_WIDTH = 'basis-[clamp(4.2rem,calc(19.6vw*var(--episode-scale,1)),calc(15.4rem*var(--episode-scale,1)))] max-w-[max(4.2rem,calc((var(--episode-height,35vh)_-_var(--episode-chrome,7.5rem))*16/9+0.7rem))] ps-[0.7rem]';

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
