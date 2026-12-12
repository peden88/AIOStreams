import React from 'react';
import { storage } from '@/lib/storage';
import { useLatest } from '@/hooks/use-latest';
import type { PlayerEngine, StatsRow, EngineTrack } from './engine';
import type { PlayerOptions, PlayerState } from './controller';
import type { Playhead } from './playhead';
import type { StreamStats } from '@/lib/streams';
import { accountTime, appendEvent, appendMetrics, appendSample, bufferedAhead, errorCategory, reportEnabledKey, reportRows, safeReportText, startReport, type PlaybackReport, type ReportEvent, type ReportPhase, type ReportRow } from './playback-report';

let serial=0;
export function reportEnabled(key:string){return storage.get<boolean>(reportEnabledKey(key))!==false;}
export function readPlaybackReport(key:string):PlaybackReport|null{
  const value=storage.get<PlaybackReport>(key);
  return value?.schema===1&&Array.isArray(value.events)&&Array.isArray(value.attempts)?value:null;
}
function phaseOf(state:PlayerState):ReportPhase{
  if(state.error)return 'error';
  if(state.paused)return 'paused';
  if(!state.started)return 'starting';
  return state.waiting?'buffering':'playing';
}
function sourceRows(opts:PlayerOptions):ReportRow[]{
  const s=opts.source;
  const rows:ReportRow[]=[];
  const add=(label:string,value:unknown)=>{const safe=safeReportText(value);if(safe)rows.push({label,value:safe});};
  add('Container',s.Container);add('Declared bitrate (bps)',s.Bitrate);add('Size (bytes)',s.Size);
  add('Source type',s.IsInfiniteStream?'Live TV':s.aiostreams?.usenet?'Usenet':s.aiostreams?.torrent?'Torrent':'Direct or server');
  for(const m of (s.MediaStreams??[]).slice(0,24)){
    const prefix=String(m.Type??'Track')+' '+String(m.Index??'');
    add(prefix,[m.Codec,m.Language,m.Width&&m.Height?m.Width+'×'+m.Height:'',m.Channels?m.Channels+' ch':'',m.BitRate?m.BitRate+' bps':'',m.VideoRange].filter(Boolean).join(' · '));
  }
  return rows;
}
function streamRows(s:StreamStats):ReportRow[]{
  return Object.entries({Engine:s.kind,State:s.state,Waiting:s.waiting??'—','Bitrate (B/s)':s.bitrate,'Download (B/s)':s.rate.down,'Upload (B/s)':s.rate.up,'Buffered bytes':s.buffered.bytes,'Buffered seconds':s.buffered.seconds,'Known sources':s.sources.known,'Connected sources':s.sources.connected,'Sending sources':s.sources.sending})
    .filter(([,v])=>v!==null&&v!==undefined).map(([label,value])=>({label,value:String(value)}));
}
/** Main title player only. All work is off React state; samples are periodic, not per frame. */
export function usePlaybackReport(opts:PlayerOptions,state:PlayerState,head:Playhead,engine:PlayerEngine,tracks:EngineTrack[],overlay:string|null,overlayRows:()=>StatsRow[]|undefined){
  const key=opts.reportKey;
  const latest=useLatest({opts,state,engine,tracks,overlay,overlayRows});
  const selected=(id:string|null,kind:'audio'|'subtitle')=>{const track=latest.current.tracks.find(t=>t.type===kind&&t.id===id);return safeReportText(track?[track.label,track.lang,track.codec].filter(Boolean).join(' · '):id?'Selected (details unavailable)':'Off');};
  const recorder=React.useRef<{key:string;report:PlaybackReport;at:number;phase:ReportPhase;first:boolean;audio:string|null;subtitle:string|null;save():void}|null>(null);
  const event=React.useCallback((kind:ReportEvent,detail?:string)=>{
    const r=recorder.current;if(!r||!reportEnabled(r.key))return;
    appendEvent(r.report,kind,Date.now(),head.positionMs,detail);r.save();
  },[head]);
  React.useEffect(()=>{
    if(!key||!reportEnabled(key))return;
    const now=Date.now(),current=latest.current;
    const owner=now.toString(36)+'-'+(++serial).toString(36);
    const item=current.opts.item;
    const title=[item.SeriesName,item.ParentIndexNumber!=null&&item.IndexNumber!=null?'S'+item.ParentIndexNumber+' E'+item.IndexNumber:null,item.Name].filter(Boolean).join(' · ');
    const report=startReport(owner,item.Id??'',title,sourceRows(current.opts),now,readPlaybackReport(key));
    const save=()=>{if(reportEnabled(key)&&readPlaybackReport(key)?.owner===owner)storage.set(key,report);};
    storage.set(key,report);
    const r={key,report,at:performance.now(),phase:phaseOf(current.state),first:false,audio:current.state.audio,subtitle:current.state.subtitle,save};
    recorder.current=r;
    appendEvent(report,'opening',now,head.positionMs);
    const updateTime=()=>{const now=performance.now();accountTime(report,r.phase,now-r.at);r.at=now;};
    const sample=()=>{
      if(recorder.current!==r||!reportEnabled(key))return;
      updateTime();
      const s=latest.current.state;
      appendSample(report,{at:Date.now(),positionMs:Math.max(0,Math.round(head.positionMs)),durationMs:Math.max(0,Math.round(s.durationMs)),phase:r.phase,bufferMs:bufferedAhead(head.positionMs,head.buffered),rate:s.rate,muted:s.muted,volume:s.volume,passthrough:s.passthrough??null,audio:selected(s.audio,'audio'),subtitle:selected(s.subtitle,'subtitle')});
      save();
    };
    let sampling=false,closed=false;
    const metrics=async()=>{
      if(sampling||closed||!reportEnabled(key)||!latest.current.state.started)return;
      sampling=true;
      const current=latest.current;
      try{
        const stats=current.engine.stats;
        const rows=current.overlay&&current.overlay!=='stream'?current.overlayRows():stats?.capture?await stats.capture():stats?.read?await stats.read(stats.pages[0]?.id??''):undefined;
        if(!closed&&recorder.current===r&&rows?.length){report.native=reportRows(rows);appendMetrics(report,Date.now(),report.native);save();}
      }catch{}finally{sampling=false;}
    };
    let lastStream=0;
    const unsubscribe=current.opts.stream?.stats(s=>{
      if(closed||recorder.current!==r||!reportEnabled(key)||Date.now()-lastStream<5000)return;
      lastStream=Date.now();report.stream=reportRows(streamRows(s));appendMetrics(report,lastStream,report.stream);save();
    });
    const timer=setInterval(sample,5000);
    const nativeTimer=setInterval(()=>void metrics(),10000);
    const flush=()=>{sample();};
    window.addEventListener('pagehide',flush);
    sample();
    return ()=>{
      closed=true;clearInterval(timer);clearInterval(nativeTimer);unsubscribe?.();window.removeEventListener('pagehide',flush);
      sample();appendEvent(report,'stopped',Date.now(),head.positionMs);save();
      if(recorder.current===r)recorder.current=null;
    };
  },[key,opts.item.Id,opts.source.Id,opts.startMs,head,latest]);
  React.useEffect(()=>{
    const r=recorder.current;if(!r||!reportEnabled(r.key))return;
    const now=performance.now();accountTime(r.report,r.phase,now-r.at);r.at=now;
    const next=phaseOf(state);
    if(state.started&&!r.first){r.first=true;event('first-frame');}
    if(next!==r.phase){r.phase=next;if(next==='error'){if(r.report.outcome!=='error')event('error',errorCategory(state.error??''));}else if(next!=='starting')event(next);}
    if(state.audio!==r.audio){r.audio=state.audio;event('audio-change',selected(state.audio,'audio'));}
    if(state.subtitle!==r.subtitle){r.subtitle=state.subtitle;event('subtitle-change',selected(state.subtitle,'subtitle'));}
    r.save();
  },[state.started,state.waiting,state.paused,state.error,state.audio,state.subtitle,key,event]);
  return event;
}
