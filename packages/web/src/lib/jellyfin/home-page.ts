import type { QueryClient } from '@tanstack/react-query';
import type { JellyfinClient } from './client';
import type { BaseItemDtoQueryResult } from './types';

export const HOME_SIZE = 20;

/** Only the unfiltered first page has this shape. A short in-memory bridge
 * lets the hero and row join either arrival order without sharing observers. */
export function homePage(query: QueryClient, client: JellyfinClient, userId: string,
  parent: string, types: string) {
  return query.fetchQuery({
    queryKey: ['jf', client.base, userId, 'home-first', parent, types],
    staleTime: 20_000,
    gcTime: 30_000,
    retry: false,
    queryFn: ({signal}) => client.get<BaseItemDtoQueryResult>('/Items', {
      userId, ParentId: parent, StartIndex: 0, Limit: HOME_SIZE,
      IncludeItemTypes: types, Recursive: true, EnableTotalRecordCount: true,
    }, signal),
  });
}
