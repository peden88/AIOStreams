import React from 'react';
import { hashKey, useQueryClient, type InfiniteData, type QueryKey } from '@tanstack/react-query';
import { createLive, useLive } from '@/lib/live-value';
import { canSnapshot, homeEpoch } from '@/lib/cache';
import { readQuery } from '@/lib/cache/store';
import { settings, useSetting } from '@/lib/settings';
import type { BaseItemDtoQueryResult } from '@/lib/jellyfin/types';
import { snapshotFresh, validRow } from './snapshot-policy';
import { homeMoving, subscribeNativeHomeMotion } from './home-idle';

const refresh = createLive({scope:'', at:0});
export function refreshSnapshots(base:string,user:string) {
  refresh.set({scope:JSON.stringify([base,user]),at:Date.now()});
}
// Limit simultaneous IndexedDB transactions and JSON parsing on large Homes.
let reading = 0;
const reads = new Set<()=>void>();
function drain() {
  while (reading<6 && reads.size) {
    const start = reads.values().next().value!;
    reads.delete(start);
    reading++;
    start();
  }
}
function scheduleRead(read:()=>Promise<void>) {
  const run = () => {
    void read().finally(()=>{reading--;drain();});
  };
  reads.add(run);
  drain();
  return ()=>{reads.delete(run);};
}
const stats = { restored:0, misses:0, fills:0, posters:0 };
export function countSnapshot(field: keyof typeof stats) { stats[field]++; }
export const snapshotStats = () => ({...stats});

/** Recover the raw first page only. The query's normal selector still enforces
 * hidden titles. A slow read cannot overwrite a response or a new profile. */
export function useSnapshot(key:QueryKey, count:number, focused:boolean, shown:boolean) {
  const client = useQueryClient();
  const request = useLive(refresh);
  const refreshAt = request.scope === JSON.stringify([key[1],key[2]]) ? request.at : 0;
  const [days] = useSetting(settings.cache.maxStaleDays);
  const [rest] = useSetting(settings.performance.snapshotRest);
  const [hours] = useSetting(settings.performance.snapshotHours);
  const id = count ? hashKey(key) : '';
  const [ready,setReady] = React.useState('');
  const [settled,setSettled] = React.useState(false);
  React.useEffect(()=>{
    if (!id || !shown) return;
    if (client.getQueryData(key)) { setReady(id); return; }
    const epoch = homeEpoch();
    let live = true;
    const timer = setTimeout(()=>{ if(live) setReady(id); },350);
    const cancelRead = scheduleRead(()=>readQuery(id).then(saved=>{
      if (!live || !canSnapshot(key,epoch)) return;
      const state = client.getQueryState(key);
      if (state?.data || state?.fetchStatus === 'fetching') return;
      if (!saved || !snapshotFresh(saved.savedAt,Date.now(),days) || !validRow(saved.data,count)) {
        countSnapshot('misses');
        return;
      }
      client.setQueryData<InfiniteData<BaseItemDtoQueryResult,number>>(key,
        {pages:[saved.data],pageParams:[0]}, {updatedAt:saved.savedAt});
      countSnapshot('restored');
    }).catch(()=>undefined).finally(()=>{
      clearTimeout(timer);
      if(live) setReady(id);
    }));
    return ()=>{ live=false; cancelRead(); clearTimeout(timer); };
    // id is the complete, stable query hash including user and server.
  },[client,id,shown,days,count]);
  React.useEffect(()=>{
    setSettled(false);
    if(!focused || !shown || !id) return;
    let timer:ReturnType<typeof setTimeout>;
    const check = () => {
      if (homeMoving()) timer=setTimeout(check,50);
      else setSettled(true);
    };
    const reset = (event?:KeyboardEvent) => {
      if(event && !event.key.startsWith('Arrow')) return;
      clearTimeout(timer);
      setSettled(false);
      timer=setTimeout(check,rest);
    };
    reset();
    window.addEventListener('keydown',reset,true);
    const stopNative = subscribeNativeHomeMotion(() => reset());
    return ()=>{clearTimeout(timer);window.removeEventListener('keydown',reset,true);stopNative();};
  },[focused,shown,id,rest]);
  return {refreshAt,ready:ready===id, settled:focused && settled, rest, ttl:hours*3600000};
}
