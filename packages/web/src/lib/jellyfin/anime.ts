import type { BaseItemDto } from './types';

// eslint-disable-next-line lingui/no-unlocalized-strings -- Jellyfin's names
const ANIME_IDS = ['AniList', 'Kitsu', 'MyAnimeList', 'AniDB'];

export const isAnime = (item: BaseItemDto | undefined) =>
  ANIME_IDS.some((key) => !!item?.ProviderIds?.[key]) ||
  [...(item?.Genres ?? []), ...(item?.Tags ?? [])].some(
    (name) => name.toLowerCase() === 'anime'
  );
