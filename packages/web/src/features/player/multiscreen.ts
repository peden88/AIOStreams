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
export function useMultiscreen(item:BaseItemDto,player:PlayerController,live:boolean){
 const {client}=useSession();const query=useQueryClient();const info=usePlaybackInfoOptions();
 const [flag]=useSetting(settings.experimental.multiscreen);
 const enabled=flag&&live&&!!currentHost().tv&&appBridge()?.platform==='android';
 const request=React.useRef<string|null>(null);
 const [active,setActive]=React.useState(false);const [pending,setPending]=React.useState(false);const [secondAudio,setSecondAudio]=React.useState(false);
 const stop=React.useCallback(()=>{const token=request.current;request.current=null;if(token)appBridge()?.send({type:'multiscreen-stop'});setActive(false);setPending(false);setSecondAudio(false);},[]);
 React.useEffect(()=>{stop();if(!enabled)return;const unsubscribe=appBridge()?.subscribe(m=>{if(m.type!=='multiscreen-state'||m.request!==request.current)return;if(m.status==='ready'){setActive(true);setPending(false);}else if(m.status==='failed'||m.status==='closed'){if(m.status==='failed')toast.error(t`Second channel could not play`);stop();}});return()=>{unsubscribe?.();stop();};},[enabled,item.Id,client,stop]);
 React.useEffect(()=>{if(!active&&!pending)return;const hide=()=>{if(document.hidden)stop();};document.addEventListener('visibilitychange',hide);return()=>document.removeEventListener('visibilitychange',hide);},[active,pending,stop]);
 React.useEffect(()=>{if(!pending)return;const timer=setTimeout(()=>{stop();toast.error(t`Second channel could not play`);},30000);return()=>clearTimeout(timer);},[pending,stop]);
 const start=async(picked:BaseItemDto)=>{
   if(!enabled||request.current||!picked.Id||picked.Id===item.Id||picked.Type!=='TvChannel')return;
   const token=crypto.randomUUID();request.current=token;setPending(true);
   try{
     const data=await query.fetchQuery({...info(picked.Id,undefined,{full:true}),retry:false});
     if(request.current!==token)return;
     const source=playableSources(data).find(s=>!!s.Id&&s.IsInfiniteStream&&!s.aiostreams?.ytId&&!s.aiostreams?.torrent&&!s.aiostreams?.usenet&&!s.aiostreams?.externalUrl);
     if(!source)throw Error('no direct live source');
     const url=directUrl(client,picked.Id,source);
     if(!/^https?:\/\//i.test(url))throw Error('unsupported live URL');
     appBridge()?.send({type:'multiscreen-start',request:token,url,headers:liveHeaders(requiredHeaders(source)),live:true,append:false,subtitleMode:'none',primaryMuted:player.state.muted,primaryVolume:player.state.volume});
   }catch{if(request.current===token){stop();toast.error(t`Second channel could not play`);}}
 };
 const selectAudio=(right:boolean)=>{if(!active||!request.current)return;appBridge()?.send({type:'multiscreen-audio',right});setSecondAudio(right);};
 return {enabled,active,pending,secondAudio,start,stop,selectAudio};
}
