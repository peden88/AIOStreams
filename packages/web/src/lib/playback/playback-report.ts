/** Last-title diagnostics. Only allowlisted metadata and bounded technical samples
 * are retained; no stream URLs, headers, credentials, provider payloads or raw errors. */
export type ReportPhase = 'starting' | 'playing' | 'paused' | 'buffering' | 'error';
export type ReportEvent = 'opening' | 'first-frame' | 'playing' | 'paused' | 'buffering' | 'error' | 'retry' | 'engine-fallback' | 'version-failover' | 'failover-exhausted' | 'live-reconnect' | 'seek' | 'audio-change' | 'subtitle-change' | 'ended' | 'advanced' | 'closed' | 'stopped';
export interface ReportRow { label: string; value: string }
export interface ReportSample { at: number; positionMs: number; durationMs: number; phase: ReportPhase; bufferMs: number | null; rate: number; muted: boolean; volume: number; passthrough: boolean | null; audio?: string; subtitle?: string }
export interface ReportAttempt { at: number; source: ReportRow[]; startupMs: number | null; }
export interface PlaybackReport {
  schema: 1; owner: string; itemId: string; title: string; openedAt: number; updatedAt: number;
  outcome: 'active' | 'switching' | 'ended' | 'stopped' | 'error';
  attempts: ReportAttempt[]; events: { at: number; kind: ReportEvent; positionMs: number; detail?: string }[];
  samples: ReportSample[]; latest: ReportSample | null;
  playingMs: number; pausedMs: number; bufferingMs: number; startupMs: number; stalls: number;
  errors: number; retries: number; failovers: number; engineFallbacks: number; reconnects: number; seeks: number;
  bufferMinMs: number | null; bufferMaxMs: number | null; bufferSumMs: number; bufferSamples: number;
  native: ReportRow[]; stream: ReportRow[]; metrics: { at: number; rows: ReportRow[] }[];
  discardedEvents: number; discardedSamples: number; discardedMetrics: number;
}
export const reportKey = (base: string, user: string) => 'aiostreams-last-playback:' + JSON.stringify([base,user]);
export const reportEnabledKey = (key: string) => key + ':enabled';
const finite = (n: unknown) => typeof n === 'number' && Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0;
export function safeReportText(value: unknown): string {
  if (typeof value !== 'string' && typeof value !== 'number') return '';
  const text = String(value).replace(/[\x00-\x1f\x7f]/g, ' ').trim();
  if (/(?:[a-z][a-z0-9+.-]*:\/\/|\b(?:authorization|bearer|api[_-]?key|password|token|secret|cookie)\b\s*[:=]|\b(?:https?|ftp):|(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?|[?&][a-z0-9_-]+=|\\|^\/)/i.test(text)) return '[redacted]';
  return text.slice(0,240);
}
export function reportRows(rows: readonly ReportRow[]): ReportRow[] {
  return rows.slice(0,40).map(row=>({label:safeReportText(row.label),value:safeReportText(row.value)})).filter(row=>row.label && row.value);
}
export function startReport(owner: string, itemId: string, title: string, source: ReportRow[], now: number, previous?: PlaybackReport | null): PlaybackReport {
  const attempt = { at: now, source: reportRows(source), startupMs: null };
  if (previous?.schema === 1 && previous.itemId === itemId && previous.outcome === 'switching' && now >= previous.updatedAt && now - previous.updatedAt < 30_000) {
    return {...previous, owner, updatedAt: now, outcome:'active', attempts:[...previous.attempts, attempt].slice(-20), latest:null, native:[], stream:[]};
  }
  return {schema:1,owner,itemId,title:safeReportText(title),openedAt:now,updatedAt:now,outcome:'active',
    attempts:[attempt],events:[],samples:[],latest:null,playingMs:0,pausedMs:0,bufferingMs:0,startupMs:0,stalls:0,errors:0,retries:0,failovers:0,engineFallbacks:0,reconnects:0,seeks:0,
    bufferMinMs:null,bufferMaxMs:null,bufferSumMs:0,bufferSamples:0,native:[],stream:[],metrics:[],discardedEvents:0,discardedSamples:0,discardedMetrics:0};
}
export function appendEvent(report:PlaybackReport, kind:ReportEvent, at:number, positionMs:number, detail?:string) {
  report.updatedAt=at;
  report.events.push({at,kind,positionMs:finite(positionMs),...(detail ? {detail:safeReportText(detail)} : {})});
  if(report.events.length>200){report.events.shift();report.discardedEvents++;}
  switch(kind){
    case 'first-frame': { const attempt=report.attempts.at(-1); if(attempt && attempt.startupMs===null)attempt.startupMs=finite(at-attempt.at); break; }
    case 'buffering': report.stalls++;break;
    case 'error':report.errors++;report.outcome='error';break;
    case 'playing':if(report.outcome==='error')report.outcome='active';break;
    case 'retry':report.retries++;report.outcome='active';break;
    case 'engine-fallback':report.engineFallbacks++;report.outcome='active';break;
    case 'version-failover':report.failovers++;report.outcome='switching';break;
    case 'failover-exhausted':report.outcome='error';break;
    case 'live-reconnect':report.reconnects++;report.outcome='active';break;
    case 'seek':report.seeks++;break;
    case 'ended':case 'advanced':report.outcome='ended';break;
    case 'closed':case 'stopped':if(report.outcome==='active')report.outcome='stopped';break;
  }
}
export function accountTime(report:PlaybackReport, phase:ReportPhase, elapsed:number){
  if(!Number.isFinite(elapsed)||elapsed<=0||elapsed>15_000)return;
  if(phase==='playing')report.playingMs+=elapsed;
  else if(phase==='paused')report.pausedMs+=elapsed;
  else if(phase==='buffering')report.bufferingMs+=elapsed;
  else if(phase==='starting')report.startupMs+=elapsed;
}
export function appendSample(report:PlaybackReport, sample:ReportSample){
  report.latest=sample;report.updatedAt=sample.at;report.samples.push(sample);
  if(report.samples.length>120){report.samples.shift();report.discardedSamples++;}
  if(sample.bufferMs!==null&&Number.isFinite(sample.bufferMs)&&sample.bufferMs>=0){
    report.bufferMinMs=Math.min(report.bufferMinMs??sample.bufferMs,sample.bufferMs);
    report.bufferMaxMs=Math.max(report.bufferMaxMs??sample.bufferMs,sample.bufferMs);
    report.bufferSumMs+=sample.bufferMs;report.bufferSamples++;
  }
}
export function appendMetrics(report:PlaybackReport, at:number, rows:ReportRow[]){
  const safe=reportRows(rows);
  if(!safe.length)return;
  report.metrics.push({at,rows:safe});
  if(report.metrics.length>60){report.metrics.shift();report.discardedMetrics++;}
}
export function errorCategory(error:string){
  if(/stall|buffer|timed? ?out|timeout/i.test(error))return 'timeout-or-stall';
  if(/network|connection|http|socket|dns/i.test(error))return 'network';
  if(/decode|codec|unsupported|format/i.test(error))return 'decoder-or-format';
  if(/early|end of file|eof/i.test(error))return 'early-end';
  return 'playback-error';
}
export function bufferedAhead(position:number,ranges:readonly {startMs:number;endMs:number}[]):number|null{
  const range=ranges.find(r=>r.startMs<=position&&r.endMs>=position);
  return range ? finite(range.endMs-position) : ranges.length ? 0 : null;
}
