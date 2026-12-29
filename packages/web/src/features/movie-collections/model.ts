import type { BaseItemDto } from '../../lib/jellyfin/types';

// Jellyfin exposes no custom playlist attributes. This visible prefix lets
// other clients keep the collection designation when reordering its films.
export const collectionPrefix = '🎬 ';
export const isCollection = (name?: string | null) =>
  !!name?.startsWith(collectionPrefix);
export const collectionTitle = (name?: string | null) =>
  (isCollection(name) ? name!.slice(collectionPrefix.length) : name) ?? '';

export const potterName = 'Harry Potter Collection';
const potterFilms = [
  ['671', 'tt0241527', "Philosopher's Stone"],
  ['672', 'tt0295297', 'Chamber of Secrets'],
  ['673', 'tt0304141', 'Prisoner of Azkaban'],
  ['674', 'tt0330373', 'Goblet of Fire'],
  ['675', 'tt0373889', 'Order of the Phoenix'],
  ['767', 'tt0417741', 'Half-Blood Prince'],
  ['12444', 'tt0926084', 'Deathly Hallows Part 1'],
  ['12445', 'tt1201607', 'Deathly Hallows Part 2'],
] as const;

function matches(
  item: BaseItemDto,
  [tmdb, imdb]: (typeof potterFilms)[number]
) {
  const ids = item.ProviderIds;
  return (
    item.Type === 'Movie' &&
    !!item.Id &&
    item.LocationType !== 'Virtual' &&
    (ids?.Tmdb === tmdb || ids?.Imdb === imdb)
  );
}

export const isPotterFilm = (item: BaseItemDto) =>
  potterFilms.some((film) => matches(item, film));

// Match provider IDs, never title fragments or the search provider's ranking.
export async function potterIds(
  search: (term: string) => Promise<BaseItemDto[]>
) {
  const results = await search('Harry Potter');
  const ids = new Set<string>();
  for (const film of potterFilms) {
    const find = (items: BaseItemDto[]) =>
      items.find((item) => matches(item, film));
    const item =
      find(results) ?? find(await search('Harry Potter and the ' + film[2]));
    if (!item?.Id || ids.has(item.Id)) return null;
    ids.add(item.Id);
  }
  return [...ids];
}

export function movieList(list: BaseItemDto[]) {
  return (
    list.length > 0 && list.every((item) => item.Type === 'Movie' && !!item.Id)
  );
}

// Follow the film actually started, even on a rewatch or after manual selection.
// On a new device prefer an in-progress film, then the first unwatched one.
export function continueFilm(list: BaseItemDto[], last?: string) {
  const i = list.findIndex((movie) => movie.Id === last && !!last);
  if (i >= 0) return list[i + (list[i].UserData?.Played ? 1 : 0)];
  return (
    list.find(
      (movie) =>
        !movie.UserData?.Played && movie.UserData?.PlaybackPositionTicks
    ) ?? list.find((movie) => !movie.UserData?.Played)
  );
}
