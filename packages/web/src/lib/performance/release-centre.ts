import type { BaseItemDto } from '../jellyfin/types';
import { adjustEpisode } from '../jellyfin/release-offsets.ts';
/** Never equate a release date or non-virtual metadata with a confirmed source. */
export function releaseLabelKind(item: BaseItemDto, now: number): 'watched' | 'upcoming' | 'awaiting' | 'released' | 'unknown' {
  if (item.UserData?.Played === true) return 'watched';
  const date = Date.parse(item.PremiereDate ?? '');
  if (!Number.isFinite(date)) return 'unknown';
  if (date > now) return 'upcoming';
  return item.LocationType === 'Virtual' ? 'awaiting' : 'released';
}
export function completionSummary(series: { Status?: string | null }, episodes: readonly BaseItemDto[], days: number, now: number) {
  const slots = new Map<string, BaseItemDto>();
  for (const raw of episodes) {
    if (raw.Type !== 'Episode' || !raw.Id || !(Number(raw.ParentIndexNumber) > 0) || !(Number(raw.IndexNumber) > 0)) continue;
    const episode = adjustEpisode(raw, days);
    const key = [episode.ParentIndexNumber, episode.IndexNumber].join(':');
    const old = slots.get(key);
    const rank = (e: BaseItemDto) => e.UserData?.Played === true ? 3 : e.LocationType !== 'Virtual' ? 2 : 1;
    if (!old || rank(episode) > rank(old)) slots.set(key, episode);
  }
  const known = [...slots.values()];
  const watched = known.filter(e => e.UserData?.Played === true).length;
  const released = known.filter(e => e.UserData?.Played === true || (Number.isFinite(Date.parse(e.PremiereDate ?? '')) && Date.parse(e.PremiereDate ?? '') <= now));
  const remaining = released.filter(e => e.UserData?.Played !== true).length;
  const ended = /^(ended|completed|canceled|cancelled)$/i.test(series.Status ?? '');
  const kind = !known.length ? 'unknown' : watched === known.length && ended ? 'completed' :
    watched > 0 && released.length > 0 && remaining === 0 ? 'caught-up' : watched > 0 ? 'in-progress' : 'not-started';
  return { kind, watched, known: known.length, released: released.length, remaining } as const;
}
export function followedCalendar(items: readonly BaseItemDto[], ids: readonly (string | null | undefined)[]) {
  const followed = new Set(ids.filter(Boolean));
  return items.filter(e => e.Type === 'Episode' && !!e.SeriesId && followed.has(e.SeriesId));
}

/** Classify only explicit anime metadata or Japanese animation. A missing genre
 * is unknown, never evidence that a title is or is not anime. */
export type AnimeFacts = { Genres?: string[] | null; Tags?: string[] | null; ProductionLocations?: string[] | null };
export function animeClassification(item: AnimeFacts, parent?: AnimeFacts): 'anime' | 'other' | 'unknown' {
  const values = (key: keyof AnimeFacts) => [...(item[key] ?? []), ...(parent?.[key] ?? [])].map(s=>s.trim().toLowerCase());
  const genres=values('Genres'), tags=values('Tags'), countries=values('ProductionLocations');
  if ([...genres,...tags].some(s=>s==='anime'||s==='japanese animation')) return 'anime';
  if(genres.includes('animation')&&countries.some(s=>s==='japan'||s==='jp'||s==='jpn'))return 'anime';
  if(genres.includes('animation'))return 'unknown';
  return genres.length?'other':'unknown';
}
export type ReleaseSource = { Id?: string|null; Type?: string|null; MediaStreams?: {Type?:string|null;Language?:string|null;IsExternal?:boolean|null}[]|null };
export type SourceCheck = { status:'available'|'awaiting-sources'|'temporarily-failed'; english:'reported'|'unknown'; at:number };
/** A source returned is not a successful playback test. Only audio tracks
 * explicitly reported as English count; filenames and subtitle languages don't. */
export function summarizeReleaseSources(sources:readonly ReleaseSource[], now:number, failed=false):SourceCheck{
  const valid=sources.filter(s=>!!s.Id&&s.Type!=='Placeholder');
  const english=valid.some(s=>s.MediaStreams?.some(t=>t.Type==='Audio'&&!t.IsExternal&&/^(en|eng|english)(?:[-_].+)?$/i.test(t.Language??'')));
  return {status:failed?'temporarily-failed':valid.length?'available':'awaiting-sources',english:!failed&&english?'reported':'unknown',at:now};
}
export function releaseCheckCandidates(items:readonly BaseItemDto[], followed:readonly string[], now:number, limit=6){
  const ids=new Set(followed),seen=new Set<string>();
  return [...items].sort((a,b)=>Date.parse(b.PremiereDate??'')-Date.parse(a.PremiereDate??'')).filter(i=>{
    const date=Date.parse(i.PremiereDate??'');
    if(i.Type!=='Episode'||!i.Id||seen.has(i.Id)||!i.SeriesId||!ids.has(i.SeriesId)||i.UserData?.Played===true||!Number.isFinite(date)||date>now||date<now-7*86400000)return false;
    seen.add(i.Id);return true;
  }).slice(0,Math.max(0,Math.min(6,limit)));
}
