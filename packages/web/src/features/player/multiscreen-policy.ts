import type {SourceInfo} from '@/lib/jellyfin/types';
type Candidate={url:string;headers:Record<string,string>|undefined};
export type SecondaryAttempt=Candidate & {engine:'exoplayer'|'mpv'};
/** A TvChannel has already been validated by the caller. Missing live flags
 * in server listings must not discard an otherwise playable direct source. */
export function usableSecondarySource(source:SourceInfo):boolean{
 return !!source.Id&&source.Type!=='Placeholder'&&!source.aiostreams?.ytId&&!source.aiostreams?.torrent&&!source.aiostreams?.usenet&&!source.aiostreams?.externalUrl;
}
/** Try another decoder on the preferred channel before a different version.
 * The native layer avoids using two MPV instances, and the total is bounded. */
export function multiscreenAttempts(candidates:Candidate[]):SecondaryAttempt[]{
 if(!candidates.length)return [];
 const [first,...rest]=candidates;
 return [{...first,engine:'exoplayer'},{...first,engine:'mpv'},...rest.map(c=>({...c,engine:'exoplayer' as const}))].slice(0,3) as SecondaryAttempt[];
}
