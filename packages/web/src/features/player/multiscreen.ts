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
 const [failed,setFailed]=React.useState(false);
 const stop=React.useCallback(()=>{const token=request.current;request.current=null;attempts.current=[];audio.current=false;if(token)appBridge()?.send({type:'multiscreen-stop'});setActive(false);setPending(false);setSecondAudio(false);setSecondName(undefined);setFailed(false);},[]);
 const fail=React.useCallback(()=>{stop();setFailed(true);toast.error(t`Second channel could not play`);},[stop]);
 React.useEffect(()=>{stop();if(!enabled)return;const unsubscribe=appBridge()?.subscribe(m=>{if(m.type!=='multiscreen-state'||m.request!==request.current)return;appLog('info',`multiscreen: native ${m.status}`);if(m.status==='ready'){setActive(true);setPending(false);if(audio.current){appBridge()?.send({type:'multiscreen-audio',right:true});setSecondAudio(true);}}else if(m.status==='failed'||m.status==='closed'){if(m.status==='failed'&&retry.current())return;if(m.status==='failed')fail();else stop();}});return()=>{unsubscribe?.();stop();};},[enabled,item.Id,scope,stop,fail]);
 React.useEffect(()=>{if(!active&&!pending)return;const hide=()=>{if(document.hidden)stop();};document.addEventListener('visibilitychange',hide);return()=>document.removeEventListener('visibilitychange',hide);},[active,pending,stop]);
 React.useEffect(()=>{if(!pending)return;const timer=setTimeout(()=>{appLog('warn','multiscreen: startup timed out');if(!retry.current())fail();},35000);return()=>clearTimeout(timer);},[pending,attempt,fail]);
 React.useEffect(()=>{if(!failed)return;const timer=setTimeout(()=>setFailed(false),8000);return()=>clearTimeout(timer);},[failed]);
 const sendNext=()=>{
   if(!request.current||!enabled||document.hidden||!attempts.current.length)return false;
   const next=attempts.current.shift()!;const token=newRequest();request.current=token;setAttempt(n=>n+1);
   appLog('info',`multiscreen: starting ${next.engine} secondary`);
   setActive(false);setPending(true);setSecondAudio(false);
   appBridge()?.send({type:'multiscreen-start',request:token,...next,live:true,append:false,subtitleMode:'none',primaryMuted:originalAudio.current.muted,primaryVolume:originalAudio.current.volume});
   return true;
 };
 retry.current=sendNext;
 const start=async(picked:BaseItemDto)=>{
   if(!enabled||request.current||!picked.Id||picked.Id===item.Id||picked.Type!=='TvChannel')return;
   originalAudio.current={muted:latest.current.muted,volume:latest.current.volume};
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
     if(!sendNext())throw Error('no direct live source');
   }catch{if(request.current===token){appLog('warn','multiscreen: no playable secondary source');fail();}}
 };
 const startLatest=React.useRef(start);startLatest.current=start;
 React.useEffect(()=>{if(!enabled||!player.state.started||player.state.paused||player.state.waiting||player.state.error||!item.Id||document.hidden||request.current)return;const second=takeMultiscreenSecond(scope,item.Id);if(second)void startLatest.current(second);},[enabled,player.state.started,player.state.paused,player.state.waiting,player.state.error,item.Id,scope,selection]);
 React.useEffect(()=>{if(player.state.error||player.state.paused)stop();},[player.state.error,player.state.paused,stop]);
 const selectAudio=(right:boolean)=>{if(!active||!request.current)return;audio.current=right;appBridge()?.send({type:'multiscreen-audio',right});setSecondAudio(right);};
 return {enabled,active,pending,secondAudio,secondName,failed,start,stop,selectAudio};
}
