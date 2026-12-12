import React from 'react';
import {t} from '@lingui/core/macro';
import {Trans} from '@lingui/react/macro';
import {useQuery} from '@tanstack/react-query';
import {Button} from '@aiostreams/ui/button';
import {useSession} from '@/lib/jellyfin/session';
import {useKey} from '@/lib/jellyfin/queries';
import {useHiddenTitles} from '@/lib/jellyfin/use-hidden-titles';
import {usePageShown} from '@/lib/page-shown';
import {filterLibrary,mergeDiscovery,type LibrarySort} from '@/lib/performance/library-v425';
import {TextInput} from '@aiostreams/ui/text-input';
import {Select} from '@aiostreams/ui/select';
import {MixedGrid} from '@/components/media/mixed-grid';
import type {BaseItemDto,BaseItemDtoQueryResult} from '@/lib/jellyfin/types';
const BATCH=8;
const keyOf=(s:string)=>s.trim().toLowerCase();
export function CrossCatalogDiscovery({views,kind}:{views:BaseItemDto[];kind:string}){
 const {client,user}=useSession();const key=useKey();const {hidden}=useHiddenTitles();
 const shown=usePageShown();
 const [page,setPage]=React.useState(0);const [selected,setSelected]=React.useState('');
 const [scope,setScope]=React.useState(1);
 const [search,setSearch]=React.useState('');
 const [sort,setSort]=React.useState<LibrarySort>('source');
 const [unwatched,setUnwatched]=React.useState(false);
 const [limit,setLimit]=React.useState(40);
 const all=views.filter(v=>!!v.Id);
 const start=Math.min(page*BATCH,Math.max(0,Math.floor((all.length-1)/BATCH)*BATCH));
 const catalogs=all.slice(start,start+scope*BATCH);
 const ids=catalogs.map(v=>v.Id!);
 const filters=useQuery({queryKey:[...key,'cross-catalog-filters',kind,ids],enabled:shown&&ids.length>0,staleTime:30*60_000,retry:false,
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
 const results=useQuery({queryKey:[...key,'cross-catalog-items-v425',kind,unique.map(f=>[f.catalog,f.id])],enabled:shown&&!!selected&&unique.length>0,staleTime:5*60_000,retry:false,
 queryFn:async({signal})=>{
   const lists:BaseItemDto[][]=[];let failed=0;
   for(const f of unique){if(signal.aborted)throw Error('cancelled');try{
     const data=await client.get<BaseItemDtoQueryResult>('/Items',{userId:user.Id,ParentId:f.catalog,GenreIds:f.id,Recursive:true,IncludeItemTypes:kind,Fields:'ProviderIds,Genres,SortName',Limit:20},signal);
     lists.push((data.Items??[]).slice(0,20));
   }catch{if(signal.aborted)throw Error('cancelled');failed++;}}
   return {lists,failed};
 }});
 const move=(next:number)=>{setSelected('');setPage(next);setScope(1);setLimit(40);};
 const rows=React.useMemo(()=>filterLibrary(mergeDiscovery(results.data?.lists??[],kind,hidden),unwatched?'unwatched':'all',search,sort),[results.data,kind,hidden,unwatched,search,sort]);
 return <section className="space-y-3 rounded-xl border border-white/10 p-3">
  <h2 className="font-semibold"><Trans>Across catalogues</Trans></h2>
  <p className="text-sm text-[--muted]"><Trans>Browse matching catalogue filters in batches of eight, or expand to up to 32 catalogues. Each catalogue contributes up to 20 results. Filters can also represent services or languages.</Trans></p>
  <div className="flex flex-wrap gap-2"><Button size="sm" disabled={page===0} onClick={()=>move(Math.max(0,Math.floor(start/BATCH)-1))}><Trans>Previous catalogues</Trans></Button><Button size="sm" disabled={start+scope*BATCH>=all.length} onClick={()=>move(page+scope)}><Trans>Next catalogues</Trans></Button><span className="text-sm text-[--muted]">{catalogs.map(v=>v.Name).join(' · ')}</span></div>
  <div className="flex flex-wrap gap-2"><Button size="sm" intent="gray-outline" disabled={scope>=4||start+scope*BATCH>=all.length||filters.isFetching} onClick={()=>{setScope(s=>s+1);setLimit(40);}}><Trans>Include more catalogues</Trans></Button><span className="text-sm text-[--muted]">{catalogs.length} / {all.length}</span></div>
  {filters.isLoading&&<p><Trans>Loading catalogue filters…</Trans></p>}
  {!!filters.data?.failed&&<p className="text-sm text-[--muted]"><Trans>Some catalogues could not be loaded.</Trans></p>}
  <div className="flex flex-wrap gap-2">{[...grouped].sort((a,b)=>a[1].name.localeCompare(b[1].name)).map(([id,g])=><Button key={id} size="sm" intent={selected===id?'white':'gray-outline'} onClick={()=>{setSelected(id);setLimit(40);}}>{g.name} ({g.catalogs.size})</Button>)}</div>
  {selected&&<><div className="flex flex-wrap gap-2"><TextInput value={search} onValueChange={v=>{setSearch(v);setLimit(40);}} placeholder={t`Filter titles`}/><Select label={t`Row sorting`} value={sort} options={[{value:'source',label:t`Source order`},{value:'name',label:t`Name`},{value:'release',label:t`Release date`},{value:'rating',label:t`Rating`}]} onValueChange={v=>{setSort(v as LibrarySort);setLimit(40);}}/><Button size="sm" intent={unwatched?'white':'gray-outline'} onClick={()=>{setUnwatched(!unwatched);setLimit(40);}}>{t`Unwatched only`}</Button></div><p className="text-sm text-[--muted]">{Math.min(limit,rows.length)} / {rows.length}</p><MixedGrid client={client} items={rows.slice(0,limit)} loading={results.isLoading}/>{rows.length>limit&&<Button size="sm" onClick={()=>setLimit(n=>n+40)}>{t`Show more titles`}</Button>}{!!results.data?.failed&&<p className="text-sm text-[--muted]"><Trans>Some catalogues could not be loaded.</Trans></p>}</>}
 </section>;
}
