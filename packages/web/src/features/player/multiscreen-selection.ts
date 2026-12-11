import {useSyncExternalStore} from 'react';
import type {BaseItemDto} from '@/lib/jellyfin/types';
type Choice={scope:string;first:BaseItemDto;second?:BaseItemDto;expires:number};
let current:Choice|undefined;
const listeners=new Set<()=>void>();
const subscribe=(fn:()=>void)=>{listeners.add(fn);return()=>{listeners.delete(fn);};};
function set(next:Choice|undefined){current=next;listeners.forEach(fn=>fn());}
export const useMultiscreenSelection=()=>useSyncExternalStore(subscribe,()=>current);
export const selectionScope=(base:string,user:string)=>JSON.stringify([base,user]);
export function clearMultiscreenSelection(scope:string){if(current?.scope===scope)set(undefined);}
export function pickMultiscreenChannel(scope:string,item:BaseItemDto,now=Date.now()){
 if(item.Type!=='TvChannel'||!item.Id)return;
 const existing=current?.scope===scope&&current.expires>now&&!current.second?current:undefined;
 if(!existing){set({scope,first:item,expires:now+5*60_000});return;}
 if(existing.first.Id===item.Id){set(undefined);return;}
 const pair={...existing,second:item,expires:now+180_000};set(pair);return pair;
}
export function takeMultiscreenSecond(scope:string,primary:string,now=Date.now()){
 if(!current?.second)return;
 if(current.expires<=now||current.scope!==scope){set(undefined);return;}
 if(current.first.Id!==primary)return;
 const second=current.second;set(undefined);return second;
}
