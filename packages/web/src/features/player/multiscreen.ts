import React from 'react';
import {t} from '@lingui/core/macro';
import {toast} from 'sonner';
import {useQueryClient} from '@tanstack/react-query';
import {useSession} from '@/lib/jellyfin/session';
import {usePlaybackInfoOptions} from '@/lib/jellyfin/playback-info';
import {playableSources} from '@/lib/playback/sources';
import {directUrl,requiredHeaders} from '@/lib/playback/stream';
import {liveHeaders} from '@/lib/playback/engine';
import {appBridge} from '@/lib/hosts/shell/bridge';
import {currentHost} from '@/lib/hosts';
import {settings,useSetting} from '@/lib/settings';
import type {BaseItemDto} from '@/lib/jellyfin/types';
import type {PlayerController} from '@/lib/playback/controller';
import {selectionScope,takeMultiscreenSecond} from './multiscreen-selection';
export function useMultiscreen(item:BaseItemDto,player:PlayerController,live:boolean){
 const {client,user}=useSession();const query=useQueryClient();const info=usePlaybackInfoOptions();
 const [flag]=useSetting(settings.experimental.multiscreen);
 const enabled=flag&&live&&!!currentHost().tv&&appBridge()?.platform==='android';
 const request=React.useRef<string|null>(null);
 const attempts=React.useRef<{url:string;headers:Record<string,string>|undefined}[]>([]);
 const audio=React.useRef(false);
 const retry=React.useRef<()=>boolean>(()=>false);
 const latest=React.useRef(player.state);latest.current=player.state;
 const originalAudio=React.useRef({muted:false,volume:1});
 const [active,setActive]=React.useState(false);const [pending,setPending]=React.useState(false);
 const [attempt,setAttempt]=React.useState(0);const [secondAudio,setSecondAudio]=React.useState(false);
 const stop=React.useCallback(()=>{const token=request.current;request.current=null;attempts.current=[];audio.current=false;if(token)appBridge()?.send({type:'multiscreen-stop'});setActive(false);setPending(false);setSecondAudio(false);},[]);
 React.useEffect(()=>{stop();if(!enabled)return;const unsubscribe=appBridge()?.subscribe(m=>{if(m.type!=='multiscreen-state'||m.request!==request.current)return;if(m.status==='ready'){setActive(true);setPending(false);if(audio.current){appBridge()?.send({type:'multiscreen-audio',right:true});setSecondAudio(true);}}else if(m.status==='failed'||m.status==='closed'){if(m.status==='failed'&&retry.current())return;if(m.status==='failed')toast.error(t`Second channel could not play`);stop();}});return()=>{unsubscribe?.();stop();};},[enabled,item.Id,client,stop]);
 React.useEffect(()=>{if(!active&&!pending)return;const hide=()=>{if(document.hidden)stop();};document.addEventListener('visibilitychange',hide);return()=>document.removeEventListener('visibilitychange',hide);},[active,pending,stop]);
 React.useEffect(()=>{if(!pending)return;const timer=setTimeout(()=>{stop();toast.error(t`Second channel could not play`);},30000);return()=>clearTimeout(timer);},[pending,attempt,stop]);
 const sendNext=()=>{
   if(!request.current||!enabled||document.hidden||!attempts.current.length)return false;
   const next=attempts.current.shift()!;const token=crypto.randomUUID();request.current=token;setAttempt(n=>n+1);
   setActive(false);setPending(true);setSecondAudio(false);
   appBridge()?.send({type:'multiscreen-start',request:token,...next,live:true,append:false,subtitleMode:'none',primaryMuted:originalAudio.current.muted,primaryVolume:originalAudio.current.volume});
   return true;
 };
 retry.current=sendNext;
 const start=async(picked:BaseItemDto)=>{
   if(!enabled||request.current||!picked.Id||picked.Id===item.Id||picked.Type!=='TvChannel')return;
   originalAudio.current={muted:latest.current.muted,volume:latest.current.volume};
   const token=crypto.randomUUID();request.current=token;setPending(true);
   try{
     const data=await query.fetchQuery({...info(picked.Id,undefined,{full:true}),retry:false});
     if(request.current!==token)return;
     const seen=new Set<string>();
     const candidates=playableSources(data).filter(s=>!!s.Id&&s.IsInfiniteStream&&!s.aiostreams?.ytId&&!s.aiostreams?.torrent&&!s.aiostreams?.usenet&&!s.aiostreams?.externalUrl).flatMap(source=>{
       const url=directUrl(client,picked.Id!,source);
       if(!/^https?:\/\//i.test(url)||seen.has(url))return [];
       seen.add(url);return [{url,headers:liveHeaders(requiredHeaders(source))}];
     }).slice(0,3);
     if(candidates.length===1)candidates.push(candidates[0]);
     attempts.current=candidates;
     if(!sendNext())throw Error('no direct live source');
   }catch{if(request.current===token){stop();toast.error(t`Second channel could not play`);}}
 };
 const startLatest=React.useRef(start);startLatest.current=start;
 React.useEffect(()=>{if(!enabled||!player.state.started||!item.Id||document.hidden)return;const second=takeMultiscreenSecond(selectionScope(client.base,user.Id!),item.Id);if(second)void startLatest.current(second);},[enabled,player.state.started,item.Id,client.base,user.Id]);
 React.useEffect(()=>{if(player.state.error||player.state.paused)stop();},[player.state.error,player.state.paused,stop]);
 const selectAudio=(right:boolean)=>{if(!active||!request.current)return;audio.current=right;appBridge()?.send({type:'multiscreen-audio',right});setSecondAudio(right);};
 return {enabled,active,pending,secondAudio,start,stop,selectAudio};
}
