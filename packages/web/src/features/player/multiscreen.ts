import React from 'react';
import {t} from '@lingui/core/macro';
import {toast} from 'sonner';
import {useQueryClient} from '@tanstack/react-query';
import {useSession} from '@/lib/jellyfin/session';
import {usePlaybackInfoOptions} from '@/lib/jellyfin/playback-info';
import {findVersion,lastVersions,playableSources} from '@/lib/playback/sources';
import {directUrl,requiredHeaders} from '@/lib/playback/stream';
import {liveHeaders} from '@/lib/playback/engine';
import {appBridge,appLog} from '@/lib/hosts/shell/bridge';
import {currentHost} from '@/lib/hosts';
import {settings,useSetting} from '@/lib/settings';
import type {BaseItemDto} from '@/lib/jellyfin/types';
import type {PlayerController} from '@/lib/playback/controller';
import {selectionScope,takeMultiscreenSecond,useMultiscreenSelection} from './multiscreen-selection';
import {multiscreenAttempts,usableSecondarySource} from './multiscreen-policy';
import {beginPrimaryHandoff,primaryHandoff,takePrimaryHandoff,clearPrimaryHandoff} from './multiscreen-handoff';
let sequence=0;
const newRequest=()=>`multi-${Date.now()}-${++sequence}`;
export function useMultiscreen(item:BaseItemDto,player:PlayerController,live:boolean){
 const {client,user}=useSession();const query=useQueryClient();const info=usePlaybackInfoOptions();
 const [flag]=useSetting(settings.experimental.multiscreen);
 const enabled=flag&&live&&!!currentHost().tv&&appBridge()?.platform==='android';
 const request=React.useRef<string|null>(null);
 const attempts=React.useRef<ReturnType<typeof multiscreenAttempts>>([]);
 const selection=useMultiscreenSelection();
 const scope=selectionScope(client.base,user.Id!);
 const audio=React.useRef(false);
 const retry=React.useRef<()=>boolean>(()=>false);
 const latest=React.useRef(player.state);latest.current=player.state;
 const originalAudio=React.useRef({muted:false,volume:1});
 const [active,setActive]=React.useState(false);const [pending,setPending]=React.useState(false);
 const [attempt,setAttempt]=React.useState(0);const [secondAudio,setSecondAudio]=React.useState(false);
 const [secondName,setSecondName]=React.useState<string>();
 const second=React.useRef<BaseItemDto|undefined>(undefined);
 const [secondItem,setSecondItem]=React.useState<BaseItemDto>();
 const [adopting,setAdopting]=React.useState(false);
 const [failed,setFailed]=React.useState(false);
 const reset=React.useCallback(()=>{request.current=null;attempts.current=[];audio.current=false;second.current=undefined;setActive(false);setPending(false);setSecondAudio(false);setSecondName(undefined);setSecondItem(undefined);setAdopting(false);setFailed(false);},[]);
 const stop=React.useCallback(()=>{const token=request.current;if(token){clearPrimaryHandoff(token);appBridge()?.send({type:'multiscreen-stop'});}reset();},[reset]);
 const fail=React.useCallback(()=>{stop();setFailed(true);toast.error(t`Second channel could not play`);},[stop]);
 React.useEffect(()=>{
   if(!enabled)return;
   const unsubscribe=appBridge()?.subscribe(m=>{
     if(m.type!=='multiscreen-state'||m.request!==request.current)return;
     appLog('info',`multiscreen: native ${m.status}`);
     if(m.status==='ready'){setActive(true);setPending(false);setAdopting(false);setSecondItem(second.current);setSecondAudio(audio.current);if(audio.current)appBridge()?.send({type:'multiscreen-audio',right:true});}
     else if(m.status==='failed'||m.status==='closed'){if(m.status==='failed'&&retry.current())return;if(m.status==='failed')fail();else stop();}
   });
   return()=>{unsubscribe?.();if(request.current&&primaryHandoff()?.request===request.current)reset();else stop();};
 },[enabled,item.Id,scope,stop,fail,reset]);
 React.useEffect(()=>{if(!active&&!pending)return;const hide=()=>{if(document.hidden)stop();};document.addEventListener('visibilitychange',hide);return()=>document.removeEventListener('visibilitychange',hide);},[active,pending,stop]);
 React.useEffect(()=>{if(!pending)return;const timer=setTimeout(()=>{appLog('warn','multiscreen: startup timed out');if(!retry.current())fail();},35000);return()=>clearTimeout(timer);},[pending,attempt,fail]);
 React.useEffect(()=>{if(!failed)return;const timer=setTimeout(()=>setFailed(false),8000);return()=>clearTimeout(timer);},[failed]);
 const sendNext=()=>{
   if(!request.current||!enabled||document.hidden||!attempts.current.length)return false;
   const next=attempts.current.shift()!;const token=newRequest();request.current=token;setAttempt(n=>n+1);
   appLog('info',`multiscreen: starting ${next.engine} secondary`);
   setPending(true);
   appBridge()?.send({type:'multiscreen-start',request:token,...next,live:true,append:false,subtitleMode:'none',primaryMuted:originalAudio.current.muted,primaryVolume:originalAudio.current.volume,rightAudio:audio.current});
   return true;
 };
 retry.current=sendNext;
 const start=async(picked:BaseItemDto,replaceRight=false)=>{
   if(!enabled||pending||(!replaceRight&&request.current)||!picked.Id||picked.Id===item.Id||picked.Type!=='TvChannel'||picked.Id===second.current?.Id)return;
   const previous=replaceRight?request.current:null;
   const previousItem=second.current;
   attempts.current=[];
   if(!previous)originalAudio.current={muted:latest.current.muted,volume:latest.current.volume};
   const token=newRequest();request.current=token;setFailed(false);setSecondName(picked.Name ?? undefined);setPending(true);
   appLog('info','multiscreen: resolving second channel');
   try{
     const data=await query.fetchQuery({...info(picked.Id,undefined,{full:true}),staleTime:0,retry:false});
     if(request.current!==token)return;
     const listed=playableSources(data).filter(usableSecondarySource);
     const last=findVersion(listed,lastVersions.get(picked.Id));
     const ordered=last?[last,...listed.filter(s=>s.Id!==last.Id)]:listed;
     const seen=new Set<string>();
     const candidates:{url:string;headers:Record<string,string>|undefined}[]=[];
     // Use the named PlaybackInfo request, just as ordinary playback does.
     // A live channel's listed source need not include IsInfiniteStream.
     for(const source of ordered.slice(0,3)){
       if(request.current!==token)return;
       try{
         const detail=await query.fetchQuery({...info(picked.Id,source.Id!,{full:true}),staleTime:0,retry:false});
         if(request.current!==token)return;
         const resolved=playableSources(detail).find(s=>s.Id===source.Id);
         if(!resolved||!usableSecondarySource(resolved))continue;
         const url=directUrl(client,picked.Id,resolved);
         if(!/^https?:\/\//i.test(url)||seen.has(url))continue;
         seen.add(url);candidates.push({url,headers:liveHeaders(requiredHeaders(resolved))});
       }catch{appLog('warn','multiscreen: named source resolution failed');}
     }
     if(request.current!==token)return;
     attempts.current=multiscreenAttempts(candidates);
     second.current=picked;
     if(!sendNext())throw Error('no direct live source');
   }catch{if(request.current===token){appLog('warn','multiscreen: no playable secondary source');if(previous&&previousItem){request.current=previous;second.current=previousItem;setSecondName(previousItem.Name??undefined);setPending(false);toast.error(t`Second channel could not play`);}else fail();}}
 };
 const startLatest=React.useRef(start);startLatest.current=start;
 React.useEffect(()=>{
   if(!enabled||!player.state.started||player.state.paused||player.state.waiting||player.state.error||!item.Id||document.hidden||request.current)return;
   const transfer=takePrimaryHandoff(scope,item.Id);
   if(transfer){request.current=transfer.request;second.current=transfer.second;audio.current=transfer.rightAudio;originalAudio.current={muted:transfer.muted,volume:transfer.volume};setSecondItem(transfer.second);setSecondName(transfer.second.Name??undefined);setSecondAudio(transfer.rightAudio);setActive(true);setPending(true);setAdopting(true);appBridge()?.send({type:'multiscreen-adopt-primary',request:transfer.request});return;}
   const queuedSecond=takeMultiscreenSecond(scope,item.Id);if(queuedSecond)void startLatest.current(queuedSecond);
 },[enabled,player.state.started,player.state.paused,player.state.waiting,player.state.error,item.Id,scope,selection]);
 // A transient pause (e.g. Android audio focus) must not tear down the split.
 React.useEffect(()=>{if(player.state.error)stop();},[player.state.error,stop]);
 const selectAudio=(right:boolean)=>{if(!active||pending||!request.current||audio.current===right)return;audio.current=right;appLog('info',`multiscreen: audio ${right?'right':'left'}`);appBridge()?.send({type:'multiscreen-audio',right});setSecondAudio(right);};
 const replaceLeft=(picked:BaseItemDto,play:(channel:BaseItemDto)=>void)=>{
   if(!active||pending||!request.current||!second.current||!picked.Id||picked.Type!=='TvChannel'||picked.Id===item.Id||picked.Id===second.current.Id)return;
   const transfer=beginPrimaryHandoff({scope,target:picked.Id,request:request.current,second:second.current,rightAudio:audio.current,...originalAudio.current});
   appBridge()?.send({type:'multiscreen-change-primary',request:transfer.request,target:transfer.target});
   play(picked);
 };
 return {enabled,active,pending,adopting,secondAudio,secondName,secondItem,failed,start,stop,selectAudio,replaceLeft,replaceRight:(picked:BaseItemDto)=>start(picked,true)};
}
