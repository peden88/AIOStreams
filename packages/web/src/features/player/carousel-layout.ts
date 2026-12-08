/** Shared compact VOD overlay. Keep the existing CSS variable names so a
 * user's episode-carousel custom CSS still works. */
export const PLAYER_CAROUSEL_CONTENT = '!m-0 !w-full !max-w-none !rounded-none !border-0 !shadow-none !bg-transparent [--episode-height:35vh] supports-[height:100dvh]:[--episode-height:35dvh] h-[var(--episode-height)] flex flex-col gap-0 overflow-hidden bg-gradient-to-t from-black via-black to-black/70 p-0 text-white';

export const PLAYER_CAROUSEL_ROW = 'min-h-0 flex-none overflow-hidden ps-4 pe-4 lg:pe-10 [&_.UI-Carousel__innerContent]:mt-2 [&_.UI-Carousel__innerContent]:-ms-[0.7rem] [&_[data-ui=media-row-nav]_button]:size-6 [&_[data-ui=media-row-nav]_svg]:size-4 [@media(pointer:fine)]:[--episode-chrome:9.5rem] [[data-tv]_&]:[--episode-chrome:7.5rem] [@media(max-height:500px)]:[--episode-chrome:7.5rem] [@media(max-height:500px)]:[&_[data-ui=media-row-nav]]:hidden';

export const PLAYER_CAROUSEL_WIDTH = 'basis-[clamp(4.2rem,19.6vw,15.4rem)] max-w-[max(4.2rem,calc((var(--episode-height,35vh)_-_var(--episode-chrome,7.5rem))*16/9+0.7rem))] ps-[0.7rem]';
