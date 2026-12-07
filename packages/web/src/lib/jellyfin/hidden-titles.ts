import type { BaseItemDto } from './types';
import { sameProviders } from './continue-watching.ts';

export const hiddenProfileKey = (base: string, user: string) =>
  'aiostreams-hidden-titles:' + JSON.stringify([base, user]);

export function hiddenIdentity(item: BaseItemDto): BaseItemDto | undefined {
  if (item.Type === 'Episode' && item.SeriesId)
    return { Id: item.SeriesId, Type: 'Series', Name: item.SeriesName };
  if (item.Id && (item.Type === 'Movie' || item.Type === 'Series'))
    return { Id: item.Id, Type: item.Type, Name: item.Name, ProviderIds: item.ProviderIds };
}

export function isHiddenTitle(item: BaseItemDto, hidden: readonly BaseItemDto[]) {
  const identity = hiddenIdentity(item);
  return !!identity && hidden.some(other => other.Type === identity.Type &&
    (other.Id === identity.Id || sameProviders(other, identity)));
}

export function updateHiddenTitles(hidden: readonly BaseItemDto[], item: BaseItemDto, hide: boolean) {
  const identity = hiddenIdentity(item);
  if (!identity) return [...hidden];
  const next = hidden.filter(other => !isHiddenTitle(other, [identity]));
  return hide ? [...next, identity] : next;
}
