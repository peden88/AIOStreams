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

/** The TV's following hero can reveal one whole home shelf at a time. */
export function singleHomeRow(host: string, density: HomeDensity, tv: boolean, follow: boolean) {
  return supportsVisualPolish(host) && tv && follow && density !== 'standard';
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
