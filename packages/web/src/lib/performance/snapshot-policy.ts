import type { BaseItemDtoQueryResult } from '../jellyfin/types';
export const snapshotSizes = [6,8,10,12,16] as const;
export const restDelays = [250,400,550,750] as const;
export const snapshotHours = [1,3,6,12,24] as const;
export const snapshotBudgets = [64,128,256,384] as const;
export const windowRows = [1,2,3,4,5] as const;
export const snapshotKey = 'home-snapshot-v1';

export function validRow(value: unknown, limit: number): value is BaseItemDtoQueryResult {
  if (!value || typeof value !== 'object') return false;
  const page = value as BaseItemDtoQueryResult;
  return Array.isArray(page.Items) && page.Items.length <= limit &&
    page.Items.every(i => i && typeof i.Id === 'string' && !!i.Id && typeof i.Type === 'string') &&
    (page.TotalRecordCount == null || (Number.isSafeInteger(page.TotalRecordCount) && page.TotalRecordCount >= 0));
}
export function snapshotFresh(savedAt: number, now: number, maxDays: number) {
  return Number.isFinite(savedAt) && savedAt > 0 && savedAt <= now &&
    (!maxDays || now - savedAt <= maxDays * 86400000);
}
export const posterWidth = (landscape: boolean) => landscape ? 320 : 184;
export function nearSnapshotEdge(index:number, count:number) {
  return index >= 1 && index >= Math.max(1, count - 5);
}
export function renderDistance(rows:number, height:number, viewport:number, cap:number, pressure:boolean) {
  if (!height || !viewport || pressure) return cap + '%';
  return Math.ceil(Math.min(rows * height, viewport * cap / 100)) + 'px';
}

/** Keep a focused card at the same index across ordering updates, without
 * keeping removed/hidden titles or reverting refreshed metadata. */
export function anchorItems<T extends { Id?: string | null }>(items:T[], id:string|undefined,index:number) {
  if (!id || index < 0 || items[index]?.Id===id) return items;
  const from = items.findIndex(item=>item.Id===id);
  if (from<0) return items;
  const result = items.slice();
  const [current] = result.splice(from,1);
  result.splice(index,0,current);
  return result;
}
