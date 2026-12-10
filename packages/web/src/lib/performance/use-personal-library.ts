import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSession } from '@/lib/jellyfin/session';
import { useKey } from '@/lib/jellyfin/queries';
import type { BaseItemDtoQueryResult } from '@/lib/jellyfin/types';
import { storage } from '@/lib/storage';
import { libraryKey, readPersonalLists, readSavedSearches, readFeedback, readFollowedSeries, readLibraryStatuses, readExcludedGenres, readCatalogLayouts, type LibraryTitle } from './personal-library';
const DATA='aiostreams-app-sync-profile-data';
const DIRTY='aiostreams-app-sync-profile-dirty';
function useSection<T>(section:'lists'|'searches'|'feedback'|'followed'|'statuses'|'genres'|'layouts',clean:(raw:unknown)=>T) {
  const {client,user}=useSession();
  const key=libraryKey(client.base,user.Id!,section);
  const [snapshot,setSnapshot]=React.useState(()=>({key,value:clean(storage.get<unknown>(key))}));
  const value=snapshot.key===key?snapshot.value:clean(storage.get<unknown>(key));
  React.useEffect(()=>{
    const reload=()=>setSnapshot({key,value:clean(storage.get<unknown>(key))});
    const receive=(e:Event)=>{if((e as CustomEvent).detail===key)reload();};
    reload();
    window.addEventListener(DATA,receive);
    return ()=>window.removeEventListener(DATA,receive);
  },[key,clean]);
  const update=React.useCallback((fn:(v:T)=>T)=>{
    const next=clean(fn(clean(storage.get<unknown>(key))));
    storage.set(key,next);
    setSnapshot({key,value:next});
    window.dispatchEvent(new CustomEvent(DATA,{detail:key}));
    window.dispatchEvent(new Event(DIRTY));
  },[key,clean]);
  return [value,update] as const;
}
export const usePersonalLists=()=>useSection('lists',readPersonalLists);
export const useLibraryStatuses=()=>useSection('statuses',readLibraryStatuses);
export const useExcludedGenres=()=>useSection('genres',readExcludedGenres);
export const useCatalogLayouts=()=>useSection('layouts',readCatalogLayouts);
export const useFollowedSeries=()=>useSection('followed',readFollowedSeries);
export const useSavedSearches=()=>useSection('searches',readSavedSearches);
export const useRecommendationFeedback=()=>useSection('feedback',readFeedback);
/** A single bounded lookup, with a defensive identity filter for servers
 * that ignore Ids. Saved order is preserved and stale metadata is not invented. */
export function useListItems(titles:readonly LibraryTitle[], enabled:boolean){
  const {client,user}=useSession();
  const ids=titles.map(t=>t.Id);
  const result=useQuery({
    queryKey:[...useKey(),'personal-list-items',ids],
    enabled:enabled&&ids.length>0,
    staleTime:5*60_000,
    meta:{cache:'home'},
    queryFn:({signal})=>client.get<BaseItemDtoQueryResult>('/Items',{
      userId:user.Id,Ids:ids.join(','),IncludeItemTypes:'Movie,Series',Fields:'ProviderIds,Genres,SortName',Limit:ids.length
    },signal),
  });
  const found=new Map((result.data?.Items??[]).map(item=>[item.Id,item]));
  return {...result,items:titles.flatMap(t=>{const item=found.get(t.Id);return item&&item.Type===t.Type?[item]:[];})};
}
