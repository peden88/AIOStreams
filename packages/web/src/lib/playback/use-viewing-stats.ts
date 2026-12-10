import React from 'react';
import { storage } from '@/lib/storage';
import { useSession } from '@/lib/jellyfin/session';
import { settings, useSetting } from '@/lib/settings';
import { currentHost } from '@/lib/hosts';
import { supportsVisualPolish } from '@/lib/performance/visual-polish';
import { addViewingTime, localDayKey, statsKey, type ViewingKind } from './viewing-stats';
import { qualityKey,addQualityEvent,type QualityEvent } from './quality-stats';
/** Main player only. Pauses, waiting, errors, previews and long suspended
 * timer gaps are excluded; no network calls or per-frame React updates. */
export function useViewingStats(kind: ViewingKind | undefined, playing: boolean, itemId?: string | null) {
  const {client,user} = useSession();
  const [enabled] = useSetting(settings.experimental.localStatistics);
  const key = statsKey(client.base,user.Id!);
  React.useEffect(() => {
    if (!enabled || !kind || !playing || !itemId || !supportsVisualPolish(currentHost().name)) return;
    let last = performance.now();
    const tick = () => {
      const now = performance.now();
      const elapsed = now-last;
      last=now;
      if (elapsed <= 0 || elapsed > 15_000 || !settings.experimental.localStatistics.read()) return;
      storage.set(key, addViewingTime(storage.get<unknown>(key),localDayKey(new Date()),kind,elapsed));
    };
    const timer=setInterval(tick,5000);
    return () => {clearInterval(timer);tick();};
  },[enabled,kind,playing,itemId,key]);
}

export function usePlaybackQualityStats(itemId:string|null|undefined,started:boolean,waiting:boolean,error:boolean,paused:boolean){
  const {client,user}=useSession();
  const [enabled]=useSetting(settings.experimental.playbackQualityStats);
  const key=qualityKey(client.base,user.Id!);
  const previous=React.useRef<{id?:string|null;key:string;started:boolean;waiting:boolean;error:boolean;enabled:boolean}|undefined>(undefined);
  React.useEffect(()=>{
    const old=previous.current;
    previous.current={id:itemId,key,started,waiting,error,enabled};
    if(!enabled||!itemId||!supportsVisualPolish(currentHost().name))return;
    const same=!!old&&old.id===itemId&&old.key===key&&old.enabled;
    const events:QualityEvent[]=[];
    if(started&&(!same||!old?.started))events.push('starts');
    if(started&&waiting&&!paused&&same&&!old?.waiting)events.push('stalls');
    if(error&&(!same||!old?.error))events.push('errors');
    if(events.length)storage.set(key,events.reduce<unknown>((rows,event)=>addQualityEvent(rows,localDayKey(new Date()),event),storage.get<unknown>(key)));
  },[key,itemId,started,waiting,error,paused,enabled]);
}
