import React from 'react';
import {t} from '@lingui/core/macro';
import {Trans} from '@lingui/react/macro';
import {useQuery} from '@tanstack/react-query';
import {Button} from '@aiostreams/ui/button';
import {useSession} from '@/lib/jellyfin/session';
import {useKey} from '@/lib/jellyfin/queries';
import {useHiddenTitles} from '@/lib/jellyfin/use-hidden-titles';
import {isHiddenTitle} from '@/lib/jellyfin/hidden-titles';
import {sameProviders} from '@/lib/jellyfin/continue-watching';
import {MixedGrid} from '@/components/media/mixed-grid';
import type {BaseItemDto,BaseItemDtoQueryResult} from '@/lib/jellyfin/types';
const BATCH=8;
const keyOf=(s:string)=>s.trim().toLowerCase();
export function CrossCatalogDiscovery({views,kind}:{views:BaseItemDto[];kind:string}){
 const {client,user}=useSession();const key=useKey();const {hidden}=useHiddenTitles();
 const [page,setPage]=React.useState(0);const [selected,setSelected]=React.useState('');
 const catalogs=views.filter(v=>!!v.Id).slice(page*BATCH,(page+1)*BATCH);
 const ids=catalogs.map(v=>v.Id!);
 const filters=useQuery({queryKey:[...key,'cross-catalog-filters',kind,ids],enabled:ids.length>0,staleTime:30*60_000,retry:false,
 queryFn:async({signal})=>{
   const found:{catalog:string;id:string;name:string}[]=[];let failed=0;
   for(const catalog of ids){if(signal.aborted)throw Error('cancelled');try{
     const data=await client.get<BaseItemDtoQueryResult>('/Genres',{userId:user.Id,ParentId:catalog},signal);
     for(const g of (data.Items??[]).slice(0,200))if(g.Id&&g.Name&&g.Name!=='None')found.push({catalog,id:g.Id,name:g.Name});
   }catch{if(signal.aborted)throw Error('cancelled');failed++;}}
   return {found,failed};
 }});
 const grouped=new Map<string,{name:string;catalogs:Set<string>}>();
 for(const f of filters.data?.found??[]){const k=keyOf(f.name);const g=grouped.get(k)??{name:f.name,catalogs:new Set<string>()};g.catalogs.add(f.catalog);grouped.set(k,g);}
 const matches=(filters.data?.found??[]).filter(f=>keyOf(f.name)===selected);
 const unique=matches.filter((f,i)=>matches.findIndex(x=>x.catalog===f.catalog)===i);
 const results=useQuery({queryKey:[...key,'cross-catalog-items',kind,unique.map(f=>[f.catalog,f.id])],enabled:!!selected&&unique.length>0,staleTime:5*60_000,retry:false,
 queryFn:async({signal})=>{
   const rows:BaseItemDto[]=[];let failed=0;
   for(const f of unique){if(signal.aborted)throw Error('cancelled');try{
     const data=await client.get<BaseItemDtoQueryResult>('/Items',{userId:user.Id,ParentId:f.catalog,GenreIds:f.id,Recursive:true,IncludeItemTypes:kind,Limit:20},signal);
     for(const item of (data.Items??[]).slice(0,20))if(item.Id&&item.Type===kind&&!rows.some(x=>x.Id===item.Id||sameProviders(x,item)))rows.push(item);
   }catch{if(signal.aborted)throw Error('cancelled');failed++;}}
   return {rows,failed};
 }});
 const move=(next:number)=>{setSelected('');setPage(next);};
 return <section className="space-y-3 rounded-xl border border-white/10 p-3">
  <h2 className="font-semibold"><Trans>Across catalogues</Trans></h2>
  <p className="text-sm text-[--muted]"><Trans>Browse matching catalogue filters in batches of eight. Each catalogue contributes up to 20 results. Filters can also represent services or languages.</Trans></p>
  <div className="flex flex-wrap gap-2"><Button size="sm" disabled={page===0} onClick={()=>move(page-1)}><Trans>Previous catalogues</Trans></Button><Button size="sm" disabled={(page+1)*BATCH>=views.filter(v=>!!v.Id).length} onClick={()=>move(page+1)}><Trans>Next catalogues</Trans></Button><span className="text-sm text-[--muted]">{catalogs.map(v=>v.Name).join(' · ')}</span></div>
  {filters.isLoading&&<p><Trans>Loading catalogue filters…</Trans></p>}
  {!!filters.data?.failed&&<p className="text-sm text-[--muted]"><Trans>Some catalogues could not be loaded.</Trans></p>}
  <div className="flex flex-wrap gap-2">{[...grouped].sort((a,b)=>a[1].name.localeCompare(b[1].name)).map(([id,g])=><Button key={id} size="sm" intent={selected===id?'white':'gray-outline'} onClick={()=>setSelected(id)}>{g.name} ({g.catalogs.size})</Button>)}</div>
  {selected&&<><MixedGrid client={client} items={(results.data?.rows??[]).filter(i=>!isHiddenTitle(i,hidden))} loading={results.isLoading}/>{!!results.data?.failed&&<p className="text-sm text-[--muted]"><Trans>Some catalogues could not be loaded.</Trans></p>}</>}
 </section>;
}
