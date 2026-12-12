import type { BaseItemDto } from '../jellyfin/types';
import { sameProviders } from '../jellyfin/continue-watching.ts';
import { isHiddenTitle } from '../jellyfin/hidden-titles.ts';
export type LibrarySort = 'source'|'name'|'release'|'rating';
export type LibraryFilter = 'all'|'movies'|'shows'|'unwatched'|'watched';
const text=(s:string)=>s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim();
const number=(n:number|null|undefined)=>typeof n==='number'&&Number.isFinite(n)?n:-Infinity;
export function filterLibrary(items:readonly BaseItemDto[], filter:LibraryFilter, search:string, sort:LibrarySort){
  const words=text(search).split(/\s+/).filter(Boolean);
  const out=items.filter(i=>(filter==='all'||filter==='movies'&&i.Type==='Movie'||filter==='shows'&&i.Type==='Series'||filter==='unwatched'&&i.UserData?.Played===false||filter==='watched'&&i.UserData?.Played===true)
    &&words.every(w=>text(i.Name??'').includes(w)));
  if(sort==='name')out.sort((a,b)=>(a.SortName??a.Name??'').localeCompare(b.SortName??b.Name??''));
  if(sort==='release')out.sort((a,b)=>number(Date.parse(b.PremiereDate??''))-number(Date.parse(a.PremiereDate??'')));
  if(sort==='rating')out.sort((a,b)=>number(b.CommunityRating)-number(a.CommunityRating));
  return out;
}
/** Interleave catalogue results, avoiding first-catalogue bias. Deduplication
 * requires matching type and exact identity or non-conflicting provider IDs. */
export function mergeDiscovery(lists:readonly (readonly BaseItemDto[])[],kind:string,hidden:readonly BaseItemDto[]){
  const out:BaseItemDto[]=[];
  for(let i=0;i<Math.max(0,...lists.map(l=>l.length));i++){
    for(const list of lists){
      const item=list[i];
      if(!item?.Id||item.Type!==kind||isHiddenTitle(item,hidden))continue;
      const duplicate=out.findIndex(x=>x.Type===item.Type&&(x.Id===item.Id||sameProviders(x,item)));
      if(duplicate<0)out.push(item);
      else if(item.UserData?.Played===true&&out[duplicate].UserData?.Played!==true)out[duplicate]=item;
    }
  }
  return out;
}
