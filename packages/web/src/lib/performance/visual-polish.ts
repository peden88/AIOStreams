/** Device-only visual preferences, restricted to our packaged app hosts. */
export const CAROUSEL_HEIGHTS = [25, 30, 35, 40, 45, 50] as const;
export type CarouselHeight = (typeof CAROUSEL_HEIGHTS)[number];
export const LIVE_CAROUSEL_HEIGHTS = [0, ...CAROUSEL_HEIGHTS] as const;
export type LiveCarouselHeight = (typeof LIVE_CAROUSEL_HEIGHTS)[number];
/** Zero retains the existing gradient; a percentage sets the maximum opacity. */
export const CAROUSEL_OPACITIES = [0, 40, 55, 70, 85, 100] as const;
export type CarouselOpacity = (typeof CAROUSEL_OPACITIES)[number];
export const CONTROL_TIMEOUTS = [3, 5, 8, 10, 15] as const;
export type ControlTimeout = (typeof CONTROL_TIMEOUTS)[number];
export const HOME_DENSITIES = ['compact', 'standard', 'large'] as const;
export type HomeDensity = (typeof HOME_DENSITIES)[number];

export const supportsVisualPolish = (host: string) => host === 'android-app' || host === 'desktop';

export function controlTimeoutMs(host: string, seconds: number, builtIn: boolean) {
  return supportsVisualPolish(host) && builtIn && CONTROL_TIMEOUTS.includes(seconds as ControlTimeout)
    ? seconds * 1000 : 5000;
}

export function homeDensityForHost(host: string, density: HomeDensity): HomeDensity {
  return supportsVisualPolish(host) && HOME_DENSITIES.includes(density) ? density : 'standard';
}

/** Each pause-screen element is a device-local opt-out; default output is unchanged. */
export const PAUSE_SCREEN_FIELDS = [
  'enabled', 'background', 'title', 'episodeNumber', 'episodeTitle', 'synopsis',
  'resolution', 'dynamicRange', 'videoCodec', 'audio', 'playMethod', 'remaining', 'finish', 'progress',
] as const;
export type PauseScreenField = (typeof PAUSE_SCREEN_FIELDS)[number];
export type PauseScreenOptions = Record<PauseScreenField, boolean>;
export const DEFAULT_PAUSE_SCREEN_OPTIONS = Object.fromEntries(
  PAUSE_SCREEN_FIELDS.map(field => [field, true])
) as PauseScreenOptions;

/** The existing playback-details switch remains a master for the source and
 * timeline fields. Non-app playback keeps the original title/synopsis overlay. */
export function pauseScreenOptionsForPlayback(
  customised: boolean, saved: PauseScreenOptions, playbackDetails: boolean
): PauseScreenOptions {
  const options = customised ? saved : DEFAULT_PAUSE_SCREEN_OPTIONS;
  if (customised && playbackDetails) return options;
  return {
    ...options,
    resolution: false, dynamicRange: false, videoCodec: false, audio: false, playMethod: false,
    remaining: false, finish: false, progress: false,
  };
}

/** The pause-screen prediction assumes immediate resumption at the set rate.
 * Unknown durations never show a fabricated time or progress percentage. */
export function pausePlaybackStatus(positionMs: number, durationMs: number, rate: number, now: number) {
  if (!Number.isFinite(durationMs) || durationMs <= 0 ||
      !Number.isFinite(positionMs) || !Number.isFinite(now)) return undefined;
  const position = Math.max(0, Math.min(durationMs, positionMs));
  const remainingMs = durationMs - position;
  const speed = Number.isFinite(rate) && rate > 0 ? rate : 1;
  return { remainingMs, progress: position / durationMs * 100, endsAt: now + remainingMs / speed };
}
