import type { BaseItemDto } from '../jellyfin/types';

/** This preference belongs to the installed AIOStreams shells, not the web UI. */
export type EpisodePickerStyle = 'classic' | 'carousel';

export function supportsEpisodeCarousel(host: string): boolean {
  return host === 'android-app' || host === 'desktop';
}

export function usesEpisodeCarousel(
  host: string,
  style: EpisodePickerStyle,
  builtInVod: boolean
): boolean {
  return builtInVod && supportsEpisodeCarousel(host) && style === 'carousel';
}

export function episodeStartIndex(
  episodes: readonly BaseItemDto[],
  playingId: string | undefined
): number {
  return Math.max(0, playingId ? episodes.findIndex(e => e.Id === playingId) : -1);
}

/** No virtual episode can be played, even after its scheduled release. */
export function episodeCarouselChoice(
  episode: BaseItemDto,
  playingId: string | undefined
): 'close' | 'unavailable' | 'play' {
  if (!episode.Id || episode.LocationType === 'Virtual') return 'unavailable';
  return episode.Id === playingId ? 'close' : 'play';
}

/** Queries already apply the user's show/season release offsets to this date. */
export function futureEpisodeDate(
  episode: BaseItemDto,
  now = Date.now()
): string | undefined {
  const date = episode.PremiereDate;
  return date && Date.parse(date) > now ? date : undefined;
}


/** A focused episode wins, but a new season (or an invalidated focus) starts
 * at the playing episode if present, otherwise that season's first card. */
export function episodeCarouselPreview(
  episodes: readonly BaseItemDto[],
  playing: BaseItemDto,
  highlightedId: string | undefined
): { episode: BaseItemDto; synopsis: string | undefined } | undefined {
  const episode = (highlightedId
    ? episodes.find(e => e.Id === highlightedId)
    : undefined) ?? episodes[episodeStartIndex(episodes, playing.Id)];
  if (!episode) return undefined;
  const synopsis = episode.Overview?.trim() ||
    (episode.Id === playing.Id ? playing.Overview?.trim() : undefined) ||
    undefined;
  return { episode, synopsis };
}
