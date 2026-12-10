import { audioBoost,nightStrength } from './sound-levels.ts';
export type SeriesSound={overallBoost:number;dialogueBoost:number;nightStrength:0|1|2|3};
export function readSeriesSound(raw:unknown):SeriesSound|undefined {
  if(!raw||typeof raw!=='object')return;
  const v=raw as Partial<SeriesSound>;
  if(typeof v.overallBoost!=='number'||typeof v.dialogueBoost!=='number'||typeof v.nightStrength!=='number'||![0,3,6,9,12].includes(v.overallBoost)||![0,3,6,9,12].includes(v.dialogueBoost)||![0,1,2,3].includes(v.nightStrength))return;
  return {overallBoost:audioBoost(v.overallBoost),dialogueBoost:audioBoost(v.dialogueBoost),nightStrength:nightStrength(v.nightStrength,false)};
}
export function effectiveSeriesSound(global:SeriesSound,override:SeriesSound|undefined,enabled:boolean):SeriesSound{return enabled&&override?override:global;}
/** Explicit portable series choices. Never store file-specific track IDs or URLs. */
export type AudioKind = 'main' | 'description' | 'commentary';
export type SubtitleKind = 'normal' | 'forced' | 'signs' | 'sdh' | 'commentary';
export type Choice<K extends string> = { lang: string; kind: K };
export type SeriesTracks = {
  seriesId: string;
  audio?: Choice<AudioKind>;
  subtitle?: Choice<SubtitleKind> | null;
  sound?: SeriesSound;
};
export const MAX_SERIES_TRACKS = 150;
const audioKinds = ['main', 'description', 'commentary'];
const subtitleKinds = ['normal', 'forced', 'signs', 'sdh', 'commentary'];
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const validId = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 160 && !/[\x00-\x1f]/.test(v);
function choice<K extends string>(raw: unknown, kinds: readonly string[]): Choice<K> | undefined {
  if (!record(raw) || typeof raw.lang !== 'string' || !/^[a-zA-Z0-9_-]{1,24}$/.test(raw.lang) ||
      raw.lang.toLowerCase() === 'und' || typeof raw.kind !== 'string' || !kinds.includes(raw.kind)) return;
  return { lang: raw.lang.toLowerCase(), kind: raw.kind as K };
}
export function readSeriesTracks(raw: unknown): SeriesTracks[] {
  if (!Array.isArray(raw)) return [];
  const out = new Map<string, SeriesTracks>();
  for (const entry of raw.slice(-MAX_SERIES_TRACKS)) {
    if (!record(entry) || !validId(entry.seriesId)) continue;
    const audio = choice<AudioKind>(entry.audio, audioKinds);
    const subtitle = entry.subtitle === null ? null : choice<SubtitleKind>(entry.subtitle, subtitleKinds);
    const sound=readSeriesSound(entry.sound);
    if (!audio && subtitle === undefined && !sound) continue;
    out.delete(entry.seriesId);
    out.set(entry.seriesId, { seriesId: entry.seriesId, ...(audio && { audio }), ...(subtitle !== undefined && { subtitle }), ...(sound && {sound}) });
  }
  return [...out.values()];
}
export const seriesTracksKey = (base: string, user: string) => 'aiostreams-series-tracks:' + JSON.stringify([base, user]);
export function editSeriesTracks(list: SeriesTracks[], id: string, patch: Partial<Pick<SeriesTracks, 'audio' | 'subtitle' | 'sound'>>): SeriesTracks[] {
  if (!validId(id)) return list;
  const previous = list.find(e => e.seriesId === id);
  return readSeriesTracks([...list.filter(e => e.seriesId !== id), { ...previous, ...patch, seriesId: id }]);
}
type Candidate<K extends string> = { id: string; lang?: string; kind: K };
/** Same language AND kind, preferring exact forced/signs before the other forced-only kind.
 * No silent fall back to commentary, SDH or a different language. */
export function matchSeriesTrack<K extends string>(
  preference: Choice<K>, tracks: readonly Candidate<K>[],
  sameLanguage: (a: string, b?: string) => boolean, forcedFallback = false
): string | undefined {
  const language = tracks.filter(t => sameLanguage(preference.lang, t.lang));
  const exact = language.find(t => t.kind === preference.kind);
  if (exact) return exact.id;
  if (forcedFallback && (preference.kind === 'forced' || preference.kind === 'signs'))
    return language.find(t => t.kind === 'forced' || t.kind === 'signs')?.id;
}
export function audioPreference(lang: string | undefined, kind: AudioKind) {
  return choice<AudioKind>({lang, kind}, audioKinds);
}
export function subtitlePreference(lang: string | undefined, kind: SubtitleKind) {
  return choice<SubtitleKind>({lang, kind}, subtitleKinds);
}
