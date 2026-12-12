import React from 'react';
import {appBridge} from '@/lib/hosts/shell/bridge';
import { toast } from 'sonner';
import { storage } from '@/lib/storage';
import { settings,useSetting } from '@/lib/settings';
import { useFollowedSeries } from '@/lib/performance/use-personal-library';
import { toggleFollowedSeries,MAX_FOLLOWED } from '@/lib/performance/personal-library';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@aiostreams/ui/button';
import { useSession } from '@/lib/jellyfin/session';
import { useKey, useCalendar } from '@/lib/jellyfin/queries';
import { usePinnedShows } from '@/lib/jellyfin/use-pinned-shows';
import { useReleaseOffsets,loadReleaseSchedules,releaseKey } from '@/lib/jellyfin/use-release-offsets';
import { findOffset,adjustEpisode } from '@/lib/jellyfin/release-offsets';
import { usePlaybackInfoOptions } from '@/lib/jellyfin/playback-info';
import { usePageShown } from '@/lib/page-shown';
import { animeClassification, releaseCheckCandidates, summarizeReleaseSources, releaseLabelKind, type SourceCheck, type AnimeFacts, type StoredReleaseCheck, readReleaseChecks, recordReleaseCheck, releaseChecksKey, automaticReleaseCandidates, seasonCompletion, RELEASE_AUTO_INTERVAL, inReleaseWindow, type ReleaseWindow } from '@/lib/performance/release-centre';
import { episodeCode, itemTitle, airDay, dateFormat } from '@/lib/format';
import { landscapeUrls } from '@/lib/artwork/urls';
import { Artwork } from '@/components/media/cards';
import { Anchor } from '@/components/anchor';
import { href,itemPath } from '@/lib/paths';
import type { BaseItemDto,BaseItemDtoQueryResult } from '@/lib/jellyfin/types';

const CHECK_TTL=10*60_000;
// Visibility can change during an awaited request. Re-read it at each guard
// instead of letting TypeScript narrow the mutable DOM property across awaits.
const releasePageVisible = (): boolean => document.visibilityState === 'visible';
type Filter='all'|'anime'|'other'|'unknown';
type WindowFilter='all'|'released'|'upcoming';
export function AnimeReleaseAgenda({items,loading,from}:{items:BaseItemDto[];loading:boolean;from:Date}){
  const {client,user}=useSession();
  const key=JSON.stringify([client.base,user.Id]);
  return <AgendaBody key={key} items={items} loading={loading} from={from}/>;
}
function AgendaBody({items,loading,from}:{items:BaseItemDto[];loading:boolean;from:Date}){
  const {client,user}=useSession();
  const query=useQueryClient();
  const infoOptions=usePlaybackInfoOptions();
  const shown=usePageShown();
  const {pins}=usePinnedShows();
  const {offsets}=useReleaseOffsets();
  const [following,changeFollowing]=useFollowedSeries();
  const [automatic,setAutomatic]=useSetting(settings.experimental.releaseAutoCheck);
  const [alerts,setAlerts]=useSetting(settings.experimental.releaseAlerts);
  const [nativeAlerts,setNativeAlerts]=useSetting(settings.experimental.nativeReleaseAlerts);
  const android=appBridge()?.platform==='android';
  const checkKey=releaseChecksKey(client.base,user.Id!);
  const autoKey=checkKey+':last-auto';
  const [filter,setFilter]=React.useState<Filter>('anime');
  const [windowFilter,setWindowFilter]=React.useState<WindowFilter>('all');
  const [followed,setFollowed]=React.useState(false);
  const [english,setEnglish]=React.useState(false);
  const [range,setRange]=React.useState<ReleaseWindow>('month');
  const [unwatched,setUnwatched]=React.useState(false);
  const [premieres,setPremieres]=React.useState(false);
  const [limit,setLimit]=React.useState(40);
  const [checks,setChecks]=React.useState<Record<string,StoredReleaseCheck>>(()=>readReleaseChecks(storage.get<unknown>(checkKey),Date.now()));
  const [busy,setBusy]=React.useState(false);
  const [now,setNow]=React.useState(Date.now);
  const running=React.useRef(false);
  const generation=React.useRef(0);
  React.useEffect(()=>{if(!shown){generation.current++;running.current=false;setBusy(false);return;}const timer=setInterval(()=>setNow(Date.now()),30_000);return()=>{clearInterval(timer);generation.current++;running.current=false;};},[shown]);
  const scheduled=[...new Map([...following,...pins.flatMap(p=>p.Id?[{Id:p.Id,Type:'Series' as const,Name:p.Name??undefined}]:[])].map(s=>[s.Id,s])).values()].slice(0,24);
  const schedules=useQuery({
    queryKey:[...useKey(),'followed-release-schedules',scheduled.map(f=>f.Id),...releaseKey(offsets)],
    enabled:shown&&scheduled.length>0,staleTime:15*60_000,retry:false,
    queryFn:()=>loadReleaseSchedules(query,client,user.Id!,scheduled.map(series=>({series,days:findOffset(offsets,series.Id)?.days??0})))
  });
  const day=new Date(now);day.setHours(0,0,0,0);
  const rollingFrom=new Date(day);if(range==='recent')rollingFrom.setDate(rollingFrom.getDate()-7);
  const rollingTo=new Date(day);rollingTo.setDate(rollingTo.getDate()+(range==='next-month'?31:range==='next-week'?8:1));
  const rolling=useCalendar(rollingFrom,rollingTo,shown&&range!=='month');
  const combined=React.useMemo(()=>{
    const found=new Map([...items,...(range==='month'?[]:rolling.data?.Items??[])].filter(i=>!!i.Id).map(i=>[i.Id!,i]));
    for(const s of schedules.data??[])for(const e of s.episodes){if(e.Id&&!found.has(e.Id))found.set(e.Id,adjustEpisode(e,s.offset.days));}
    return [...found.values()];
  },[items,schedules.data,range,rolling.data]);
  const monthItems=React.useMemo(()=>combined.filter(i=>i.Type==='Episode'&&!!i.Id&&!!i.PremiereDate&&Number.isFinite(Date.parse(i.PremiereDate))&&(range==='month'?airDay(i.PremiereDate).getMonth()===from.getMonth()&&airDay(i.PremiereDate).getFullYear()===from.getFullYear():inReleaseWindow(i,range,from,now))),[combined,from.getMonth(),from.getFullYear(),range,now]);
  // A bounded parent lookup, never an indexer request. Missing parents remain unknown.
  const ids=[...new Set(monthItems.flatMap(i=>i.SeriesId?[i.SeriesId]:[]))].sort().slice(0,100);
  const parents=useQuery({
    queryKey:[...useKey(),'anime-release-parents',ids],enabled:shown&&ids.length>0,staleTime:30*60_000,retry:false,
    queryFn:({signal})=>client.get<BaseItemDtoQueryResult>('/Items',{userId:user.Id,Ids:ids.join(','),IncludeItemTypes:'Series',Fields:'Genres,Tags,ProductionLocations,ProviderIds',Limit:ids.length},signal),
  });
  const parentMap=new Map((parents.data?.Items??[]).filter(i=>i.Id&&ids.includes(i.Id)&&i.Type==='Series').map(i=>[i.Id,i]));
  const pinIds=pins.flatMap(p=>p.Id?[p.Id]:[]);
  const followIds=[...new Set([...pinIds,...following.map(f=>f.Id)])];
  const explicitIds=new Set(following.map(f=>f.Id));
  const fresh=(id:string)=>{const entry=checks[id];return entry&&now-entry.at<CHECK_TTL?entry:undefined;};
  const rows=monthItems.filter(i=>{
    const parent=parentMap.get(i.SeriesId??'');
    const kind=animeClassification(i as AnimeFacts,parent as AnimeFacts|undefined);
    const date=Date.parse(i.PremiereDate??'');
    return (filter==='all'||kind===filter)&&(!followed||!!i.SeriesId&&followIds.includes(i.SeriesId))&&
      (windowFilter==='all'||(windowFilter==='released'?date<=now:date>now))&&
      (!english||fresh(i.Id!)?.english==='reported')&&(!unwatched||i.UserData?.Played!==true)&&(!premieres||i.IndexNumber===1&&(i.ParentIndexNumber??0)>0);
  }).sort((a,b)=>Date.parse(a.PremiereDate??'')-Date.parse(b.PremiereDate??''));
  const check=async (selected:BaseItemDto[],notify=false)=>{
    if(running.current||!shown||!releasePageVisible())return;
    const token=++generation.current;running.current=true;setBusy(true);
    try{
      // Sequential and user initiated. Never scan an entire catalog, request
      // subtitles, or start playback. Reuse the normal source-list cache.
      for(const item of selected.slice(0,6)){
        if(token!==generation.current||!releasePageVisible())break;
        if(!item.Id||Date.parse(item.PremiereDate??'')>Date.now()||item.UserData?.Played===true)continue;
        let result:SourceCheck;
        try{
          const data=await query.fetchQuery({...infoOptions(item.Id,undefined,{full:true}),retry:false,staleTime:notify?CHECK_TTL:0});
          result=summarizeReleaseSources(data.MediaSources??[],Date.now(),!!data.ErrorCode);
        }catch{result=summarizeReleaseSources([],Date.now(),true);}
        if(token!==generation.current)break;
        const old=readReleaseChecks(storage.get<unknown>(checkKey),Date.now());
        const recorded=recordReleaseCheck(old[item.Id],result,notify&&(settings.experimental.releaseAlerts.read()||settings.experimental.nativeReleaseAlerts.read())&&!!item.SeriesId&&followIds.includes(item.SeriesId)&&releasePageVisible());
        const next=readReleaseChecks({...old,[item.Id]:recorded.entry},Date.now());
        storage.set(checkKey,next);setChecks(next);setNow(Date.now());
        window.dispatchEvent(new CustomEvent('aiostreams-release-check-data',{detail:checkKey}));
        if((recorded.english||recorded.source)&&settings.experimental.nativeReleaseAlerts.read()&&appBridge()?.platform==='android')appBridge()?.send({type:'release-notification',title:recorded.english?t`English audio reported`:t`New episode sources found`,body:itemTitle(item),channel:t`Release notifications`});
        if(settings.experimental.releaseAlerts.read()){
          if(recorded.english)toast.success(t`English audio reported`,{description:itemTitle(item)});
          else if(recorded.source)toast.success(t`New episode sources found`,{description:itemTitle(item)});
        }
      }
    }finally{if(token===generation.current){running.current=false;setBusy(false);}}
  };
  const batch=releaseCheckCandidates(monthItems.filter(i=>!fresh(i.Id!)||fresh(i.Id!)?.status==='temporarily-failed'),followIds,now);
  // Deliberately only while the release centre is visible. No timer-based indexer
  // requests during playback, other pages, or after the app is closed.
  React.useEffect(()=>{
    if(!automatic||!shown||running.current||busy||!releasePageVisible()||document.documentElement.classList.contains('playing'))return;
    const last=storage.get<number>(autoKey)??0;
    if(now-last<RELEASE_AUTO_INTERVAL)return;
    const candidates=automaticReleaseCandidates(combined,followIds,checks,now);
    if(!candidates.length)return;
    storage.set(autoKey,now);
    void check(candidates,true);
  });
  const kinds:{id:Filter;label:string}[]=[{id:'all',label:t`All series`},{id:'anime',label:t`Anime`},{id:'other',label:t`TV shows`},{id:'unknown',label:t`Unclassified`}];
  const windows:{id:WindowFilter;label:string}[]=[{id:'all',label:t`All dates`},{id:'released',label:t`Released`},{id:'upcoming',label:t`Upcoming`}];
  const counts={available:0,waiting:0,upcoming:0};
  for(const i of rows){if(i.UserData?.Played===true)continue;if(fresh(i.Id!)?.status==='available')counts.available++;else if(Date.parse(i.PremiereDate??'')>now)counts.upcoming++;else if(i.UserData?.Played!==true)counts.waiting++;}
  const statusLabel=(i:BaseItemDto,result?:SourceCheck)=>{
    if(i.UserData?.Played===true)return t`Watched`;
    if(result?.status==='available')return t`Sources found`;
    if(result?.status==='awaiting-sources')return t`Awaiting sources`;
    if(result?.status==='temporarily-failed')return t`Source check failed`;
    const status=releaseLabelKind(i,now);
    return status==='upcoming'?t`Upcoming`:status==='unknown'?t`Release date unknown`:t`Released · sources unverified`;
  };
  return <section data-ui="anime-release-centre" className="space-y-4">
    <h2 className="text-xl font-semibold"><Trans>Anime release centre</Trans></h2>
    <div className="flex flex-wrap gap-2">
      {kinds.map(k=><Button key={k.id} size="sm" intent={filter===k.id?'white':'gray-outline'} onClick={()=>setFilter(k.id)}>{k.label}</Button>)}
      <Button size="sm" intent={followed?'white':'gray-outline'} onClick={()=>setFollowed(!followed)}><Trans>Followed and pinned shows</Trans></Button>
    </div>
    <div className="flex flex-wrap gap-2">{([{id:'month',label:t`Selected month`},{id:'next-week',label:t`Next 7 days`},{id:'next-month',label:t`Next 30 days`},{id:'recent',label:t`Past 7 days`}] as const).map(w=><Button key={w.id} size="sm" intent={range===w.id?'white':'gray-outline'} onClick={()=>{setRange(w.id);setLimit(40);}}>{w.label}</Button>)}<Button size="sm" intent={unwatched?'white':'gray-outline'} onClick={()=>setUnwatched(!unwatched)}>{t`Unwatched only`}</Button><Button size="sm" intent={premieres?'white':'gray-outline'} onClick={()=>setPremieres(!premieres)}>{t`Premieres only`}</Button><Button size="sm" intent="gray-outline" disabled={schedules.isFetching||!shown||!scheduled.length} onClick={()=>void schedules.refetch()}>{t`Refresh followed schedules`}</Button></div>
    {range!=='month'&&<p className="text-xs text-[--muted]">{t`Rolling windows include calendar metadata and up to 24 followed or pinned schedules.`}</p>}
    <div className="flex flex-wrap gap-2">
      {windows.map(w=><Button key={w.id} size="sm" intent={windowFilter===w.id?'white':'gray-outline'} onClick={()=>setWindowFilter(w.id)}>{w.label}</Button>)}
      <Button size="sm" intent={english?'white':'gray-outline'} onClick={()=>setEnglish(!english)}><Trans>English audio reported</Trans></Button>
      <Button size="sm" disabled={busy||!batch.length||!shown} onClick={()=>void check(batch)}>{busy?t`Checking sources…`:t`Check recent followed releases`}</Button>
    </div>
    <div className="flex flex-wrap gap-2">
      <Button size="sm" intent={automatic?'white':'gray-outline'} onClick={()=>setAutomatic(!automatic)}><Trans>Automatic source checks</Trans></Button>
      <Button size="sm" intent={alerts?'white':'gray-outline'} onClick={()=>setAlerts(!alerts)}><Trans>In-app release alerts</Trans></Button>
      {android&&<Button size="sm" intent={nativeAlerts?'white':'gray-outline'} onClick={()=>{setNativeAlerts(!nativeAlerts);if(!nativeAlerts)appBridge()?.send({type:'release-notification-permission'});}}><Trans>Android release notifications</Trans></Button>}
    </div>
    <p className="text-xs text-[--muted]"><Trans>Automatic checks run only while this centre is visible, up to three recent releases every 30 minutes. Alerts are local to this device.</Trans></p>
    {following.length>0&&<div className="flex flex-wrap gap-2"><span className="text-sm font-semibold"><Trans>Following releases</Trans></span>{following.map(f=><Button key={f.Id} size="sm" intent="gray-outline" onClick={()=>changeFollowing(old=>toggleFollowedSeries(old,f))}>{f.Name??f.Id} ×</Button>)}</div>}
    {schedules.isFetching&&<p className="text-xs text-[--muted]"><Trans>Loading followed schedules…</Trans></p>}
    <div className="grid grid-cols-3 gap-2">
      {[{label:t`Sources found`,value:counts.available},{label:t`Unwatched · not confirmed`,value:counts.waiting},{label:t`Upcoming`,value:counts.upcoming}].map(s=><div key={s.label} className="rounded-lg bg-white/5 p-3"><p className="text-xl font-semibold tabular-nums">{s.value}</p><p className="text-xs text-[--muted]">{s.label}</p></div>)}
    </div>
    <p className="text-sm text-[--muted]"><Trans>Checks search for versions without starting playback. English audio is shown only when reported in track metadata. Unknown anime metadata can be found under Unclassified.</Trans></p>
    {range!=='month'&&rolling.isError&&<p className="text-sm text-[--muted]">{t`Some calendar entries could not be loaded.`}</p>}
    {parents.isError&&<p className="text-sm text-[--muted]"><Trans>Some series metadata could not be loaded.</Trans></p>}
    {loading||parents.isLoading||(range!=='month'&&rolling.isLoading)?<p className="text-[--muted]"><Trans>Loading releases…</Trans></p>:!rows.length?<p className="text-[--muted]"><Trans>No releases match these filters.</Trans></p>:null}
    <div className="space-y-2">
      {rows.slice(0,limit).map(item=>{
        const result=fresh(item.Id!);
        const date=airDay(item.PremiereDate!);
        const offset=(findOffset(offsets,parentMap.get(item.SeriesId??'')??item.SeriesId??'')?.days??0);
        const label=offset===0?undefined:t`Release offset: ${offset} days`;
        const eligible=Date.parse(item.PremiereDate!)<=now&&item.UserData?.Played!==true;
        const schedule=schedules.data?.find(s=>s.series.Id===item.SeriesId||s.offset.series.Id===item.SeriesId);
        const season=schedule&&(item.ParentIndexNumber??0)>0?seasonCompletion(schedule.episodes,item.ParentIndexNumber!,schedule.offset.days,now):undefined;
        const watched=season?.watched??0,known=season?.known??0,remaining=season?.remaining??0;
        const isFollowing=!!item.SeriesId&&explicitIds.has(item.SeriesId);
        const series=item.SeriesId?{Id:item.SeriesId,Type:'Series',Name:item.SeriesName}:undefined;
        return <div key={item.Id} className="flex flex-wrap items-center gap-3 rounded-xl bg-white/5 p-2">
          <Anchor href={href(itemPath(item))} className="flex min-w-0 flex-1 items-center gap-3 rounded-lg p-1">
            <div className="relative aspect-video w-28 flex-none overflow-hidden rounded-lg"><Artwork src={width=>landscapeUrls(client,item,{maxWidth:width})} alt={itemTitle(item)}/></div>
            <div className="min-w-0"><p className="truncate font-medium">{itemTitle(item)}</p>
              <p className="text-sm text-[--muted]">{[episodeCode(item.ParentIndexNumber,item.IndexNumber),dateFormat({weekday:'short',day:'numeric',month:'short'}).format(date),label].filter(Boolean).join(' · ')}</p>
              <p className="text-sm">{statusLabel(item,result)}{result?.english==='reported'?' · '+t`English audio reported`:''}{item.IndexNumber===1&&(item.ParentIndexNumber??0)>0?' · '+(item.ParentIndexNumber===1?t`Premiere`:t`New season`):''}</p>
              {known>0&&<p className="text-xs text-[--muted]">{t`Season: ${watched} of ${known} known episodes watched`} · {t`${remaining} released unwatched`}</p>}
            </div>
          </Anchor>
          {series&&<Button size="sm" intent="gray-outline" disabled={!isFollowing&&following.length>=MAX_FOLLOWED} onClick={()=>changeFollowing(old=>toggleFollowedSeries(old,series))}>{isFollowing?t`Unfollow releases`:t`Follow releases`}</Button>}
          {eligible&&<Button size="sm" intent="gray-outline" disabled={busy||!shown} onClick={()=>void check([item])}><Trans>Check sources</Trans></Button>}
        </div>;
      })}
    </div>
    {rows.length>limit&&<Button size="sm" onClick={()=>setLimit(n=>n+40)}>{t`Show more titles`}</Button>}
  </section>;
}
