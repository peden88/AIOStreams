import React from 'react';
import { t } from '@lingui/core/macro';
import { Button } from '@aiostreams/ui/button';
import { Switch } from '@aiostreams/ui/switch';
import { useSession } from '@/lib/jellyfin/session';
import { storage } from '@/lib/storage';
import { appBridge } from '@/lib/hosts/shell/bridge';
import { copyToClipboard } from '@aiostreams/ui/utils/clipboard';
import { reportKey, reportEnabledKey, type ReportRow } from '@/lib/playback/playback-report';
import { reportEnabled, readPlaybackReport } from '@/lib/playback/use-playback-report';
import { SettingsCard } from './_components/settings-card';

const duration=(ms:number|null|undefined)=>ms==null?'—':(ms/1000).toFixed(1)+' s';
const date=(ms:number)=>new Date(ms).toLocaleString();
function Rows({rows}:{rows:ReportRow[]}){
  return <dl className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] gap-x-4 gap-y-1 text-sm">
    {rows.map((row,i)=><React.Fragment key={i}><dt className="text-[--muted] break-words">{row.label}</dt><dd className="text-end break-words tabular-nums">{row.value}</dd></React.Fragment>)}
  </dl>;
}
export function LastPlaybackCard(){
  const {client,user}=useSession();
  const key=reportKey(client.base,user.Id!);
  const [expanded,setExpanded]=React.useState(false);
  const [tab,setTab]=React.useState<'summary'|'events'|'samples'|'metrics'>('summary');
  const [,refresh]=React.useReducer((n:number)=>n+1,0);
  const report=readPlaybackReport(key);
  const enabled=reportEnabled(key);
  React.useEffect(()=>{
    if(!expanded)return;
    const timer=setInterval(refresh,2000);
    return()=>clearInterval(timer);
  },[expanded]);
  const latest=report?.latest;
  /* eslint-disable lingui/no-unlocalized-strings -- technical diagnostics, matching the player's native stats */
  const summary:ReportRow[]=report?[
    {label:'Status',value:report.outcome==='active' ? 'Last recorded state: '+(latest?.phase??'starting') : report.outcome},
    {label:'Opened',value:date(report.openedAt)},{label:'Last update',value:date(report.updatedAt)},
    {label:'Elapsed (wall clock)',value:duration(report.updatedAt-report.openedAt)},
    {label:'Time to first frame',value:duration(report.attempts[0]?.startupMs)},
    {label:'Active playback',value:duration(report.playingMs)},{label:'Paused',value:duration(report.pausedMs)},
    {label:'Startup / loading',value:duration(report.startupMs)},{label:'Rebuffering',value:duration(report.bufferingMs)},
    {label:'Rebuffer ratio',value:report.playingMs+report.bufferingMs>0?(100*report.bufferingMs/(report.playingMs+report.bufferingMs)).toFixed(2)+'%':'—'},
    {label:'Stalls',value:String(report.stalls)},{label:'Errors',value:String(report.errors)},{label:'Same-source retries',value:String(report.retries)},
    {label:'Version failover requests',value:String(report.failovers)},{label:'Engine fallbacks',value:String(report.engineFallbacks)},{label:'Live reconnects',value:String(report.reconnects)},{label:'Seeks',value:String(report.seeks)},
    {label:'Last position / duration',value:duration(latest?.positionMs)+' / '+duration(latest?.durationMs)},
    {label:'Buffer ahead (min / avg / max)',value:duration(report.bufferMinMs)+' / '+duration(report.bufferSamples?report.bufferSumMs/report.bufferSamples:null)+' / '+duration(report.bufferMaxMs)},
    {label:'Playback rate',value:latest?latest.rate+'×':'—'},{label:'Volume / mute',value:latest?(latest.muted?'Muted':Math.round(latest.volume*100)+'%'):'—'},
    {label:'Selected audio',value:latest?.audio??'—'},{label:'Selected subtitle',value:latest?.subtitle??'—'},
    {label:'Audio passthrough',value:latest?.passthrough==null?'—':latest.passthrough?'Yes':'No'},
    {label:'Older events / samples / metrics omitted',value:[report.discardedEvents,report.discardedSamples,report.discardedMetrics].join(' / ')}
  ]:[];
  /* eslint-enable lingui/no-unlocalized-strings */
  const tabs=[{id:'summary' as const,label:t`Overview`},{id:'events' as const,label:t`Playback event log`},{id:'samples' as const,label:t`Playback samples`},{id:'metrics' as const,label:t`Technical samples`}];
  return <SettingsCard name="last-playback" title={t`Last playback report`} holds="local"
    description={t`Keep a local report of the most recent title, with playback events and available engine metrics. Stream addresses and credentials are not recorded.`}>
    <Switch side="right" label={t`Record last playback report`} value={enabled} onValueChange={value=>{storage.set(reportEnabledKey(key),value);if(!value)storage.remove(key);refresh();}}/>
    {!report&&<p className="text-sm text-[--muted]">{t`No playback report recorded yet.`}</p>}
    {!!report&&<div className="space-y-3">
      <p className="font-semibold break-words">{report.title||t`Unknown title`}</p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" intent="gray-outline" onClick={()=>{setExpanded(!expanded);refresh();}}>{expanded?t`Hide playback report`:t`View playback report`}</Button>
        <Button size="sm" intent="gray-outline" onClick={()=>{const current=readPlaybackReport(key);if(!current)return;const {owner:_,itemId:__,...exported}=current;const text=JSON.stringify(exported,null,2);if(appBridge())appBridge()?.send({type:'save-file',name:'aiostreams-last-playback.json',mime:'application/json',text});else void copyToClipboard(text);}}>{t`Export playback report`}</Button>
        <Button size="sm" intent="gray-outline" onClick={()=>{storage.remove(key);setExpanded(false);refresh();}}>{t`Clear playback report`}</Button>
      </div>
    </div>}
    {!!report&&expanded&&<div className="space-y-4">
      <div className="flex flex-wrap gap-2">{tabs.map(x=><Button key={x.id} size="sm" intent="gray-outline" aria-pressed={tab===x.id} className={tab===x.id?'border-white/70':''} onClick={()=>setTab(x.id)}>{x.label}</Button>)}</div>
      {tab==='summary'&&<>
        <Rows rows={summary}/>
        <h3 className="font-semibold">{t`Stream attempts`}</h3>
        {report.attempts.map((a,i)=><section key={i} className="space-y-2 border-t border-white/10 pt-2"><p className="text-sm">{i+1}. {date(a.at)} · {duration(a.startupMs)}</p><Rows rows={a.source}/></section>)}
        <h3 className="font-semibold">{t`Latest player metrics`}</h3>
        {report.native.length?<Rows rows={report.native}/>:<p className="text-sm text-[--muted]">{t`Not reported by this engine.`}</p>}
        <h3 className="font-semibold">{t`Latest stream engine metrics`}</h3>
        {report.stream.length?<Rows rows={report.stream}/>:<p className="text-sm text-[--muted]">{t`Not reported by this engine.`}</p>}
      </>}
      {tab==='events'&&<div className="space-y-1 text-sm">{[...report.events].reverse().map((e,i)=><p key={i} className="break-words border-b border-white/10 py-1">{date(e.at)} · {duration(e.positionMs)} · {e.kind}{e.detail?' · '+e.detail:''}</p>)}</div>}
      {tab==='samples'&&<div className="space-y-1 text-sm">{[...report.samples].reverse().map((s,i)=><p key={i} className="break-words border-b border-white/10 py-1">{date(s.at)} · {s.phase} · {duration(s.positionMs)} · {t`Buffered`}: {duration(s.bufferMs)} · {s.rate}×</p>)}</div>}
      {tab==='metrics'&&<div className="space-y-3">{[...report.metrics].reverse().map((m,i)=><section key={i} className="border-b border-white/10 pb-2"><p className="text-sm font-semibold">{date(m.at)}</p><Rows rows={m.rows}/></section>)}</div>}
    </div>}
  </SettingsCard>;
}
