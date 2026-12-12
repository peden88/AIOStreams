import React from 'react';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { Button } from '@aiostreams/ui/button';
import { TextInput } from '@aiostreams/ui/text-input';
import { Select } from '@aiostreams/ui/select';
import { filterLibrary, type LibrarySort } from '@/lib/performance/library-v425';
import { useSession } from '@/lib/jellyfin/session';
import { usePinnedShows } from '@/lib/jellyfin/use-pinned-shows';
import { useResume, useNextUp } from '@/lib/jellyfin/queries';
import { MixedGrid } from '@/components/media/mixed-grid';
import { navigate,to } from '@/lib/paths';
import { usePersonalLists,useListItems,useRecommendationFeedback,useLibraryStatuses,useExcludedGenres,useFollowedSeries } from '@/lib/performance/use-personal-library';
import { MAX_LISTS,MAX_LIST_ITEMS,libraryTitle,transferListTitles,LIBRARY_STATUSES,setLibraryStatus,type LibraryStatus, type PersonalList } from '@/lib/performance/personal-library';
import type { BaseItemDto } from '@/lib/jellyfin/types';
import { statusLabel } from '@/lib/performance/library-labels';

export function PersonalLibrary({favourites}:{favourites:BaseItemDto[]}){
  const {client}=useSession();
  const [lists,update]=usePersonalLists();
  const [feedback,changeFeedback]=useRecommendationFeedback();
  const {pins}=usePinnedShows();
  const [statuses,changeStatus]=useLibraryStatuses();
  const [excluded,changeExcluded]=useExcludedGenres();
  const [following]=useFollowedSeries();
  const [status,setStatus]=React.useState<LibraryStatus>('planned');
  const [destination,setDestination]=React.useState('');
  const [section,setSection]=React.useState('lists');
  const [selected,setSelected]=React.useState<string>();
  const [name,setName]=React.useState('');
  const [editing,setEditing]=React.useState(false);
  const [confirm,setConfirm]=React.useState(false);
  const [checked,setChecked]=React.useState<string[]>([]);
  const [search,setSearch]=React.useState('');
  const [sort,setSort]=React.useState<LibrarySort>('source');
  const [filter,setFilter]=React.useState<'all'|'movies'|'shows'|'unwatched'|'watched'>('all');
  const active=lists.find(l=>l.id===selected);
  const result=useListItems(section==='pins'?pins.flatMap(p=>libraryTitle(p)??[]):section==='statuses'?statuses.filter(s=>s.status===status):section==='followed'?following:active?.items??[],section==='pins'||section==='statuses'||section==='followed'||(section==='lists'&&!!active));
  const select=(id?:string)=>{setSelected(id);setEditing(false);setConfirm(false);setChecked([]);setName('');setFilter('all');setDestination('');setSearch('');setSort('source');};
  const patch=(fn:(list:PersonalList)=>PersonalList)=>update(old=>old.map(l=>l.id===selected?fn(l):l));
  const create=()=>{
    if(!name.trim()||lists.length>=MAX_LISTS)return;
    const id=crypto.randomUUID();
    update(old=>[...old,{id,name:name.trim(),home:false,items:[]}]);
    select(id);
  };
  const filterItems=(items:BaseItemDto[])=>filterLibrary(items,filter,search,sort);
  const controls=<div className="flex flex-wrap gap-2"><TextInput value={search} onValueChange={setSearch} placeholder={t`Filter titles`}/><Select label={t`Row sorting`} value={sort} options={[{value:'source',label:t`Source order`},{value:'name',label:t`Name`},{value:'release',label:t`Release date`},{value:'rating',label:t`Rating`}]} onValueChange={v=>setSort(v as LibrarySort)}/></div>;
  const sections=[{id:'lists',label:t`Personal lists`},{id:'pins',label:t`Pinned shows`},{id:'continue',label:t`Continue watching`},{id:'feedback',label:t`Recommendation feedback`},{id:'statuses',label:t`Watch status`},{id:'followed',label:t`Following releases`}];
  return <section className="space-y-4">
    <div className="flex flex-wrap gap-2">
      {sections.map(s=><Button key={s.id} size="sm" intent={s.id===section?'white':'gray-outline'} onClick={()=>{setSection(s.id);select();}}>{s.label}</Button>)}
      <Button size="sm" intent="gray-outline" onClick={()=>navigate(to.calendar())}><Trans>Release centre</Trans></Button>
      <Button size="sm" intent="gray-outline" onClick={()=>navigate(to.history)}><Trans>Watch history</Trans></Button>
      <Button size="sm" intent="gray-outline" onClick={()=>navigate(to.search())}><Trans>Saved searches</Trans></Button>
    </div>
    {section==='continue'&&<ContinueLibrary/>}
    {section!=='lists'&&result.isError&&<p className="text-[--muted]"><Trans>Could not load list titles. Your saved list is unchanged.</Trans></p>}
    {section==='followed'&&<>{controls}<MixedGrid client={client} items={filterItems(result.items)} loading={following.length>0&&result.isLoading}/></>}
    {section==='statuses'&&<>
      <p className="text-sm text-[--muted]"><Trans>Personal watch status is set by you and does not change server watch history.</Trans></p>
      <div className="flex flex-wrap gap-2">{LIBRARY_STATUSES.map(s=><Button key={s} size="sm" intent={status===s?'white':'gray-outline'} onClick={()=>setStatus(s)}>{statusLabel(s)} ({statuses.filter(i=>i.status===s).length})</Button>)}</div>
      {controls}<MixedGrid client={client} items={filterItems(result.items)} loading={result.isLoading&&statuses.some(s=>s.status===status)}/>
      {statuses.filter(s=>s.status===status).map(s=><div key={s.Id} className="flex items-center justify-between gap-2"><span>{s.Name??s.Id}</span><Button size="sm" intent="gray-outline" onClick={()=>changeStatus(old=>setLibraryStatus(old,s))}><Trans>Clear watch status</Trans></Button></div>)}
    </>}
    {section==='pins'&&<>{controls}<MixedGrid client={client} items={filterItems(result.items)} loading={pins.length>0&&result.isLoading}/></>}
    {section==='feedback'&&<div className="space-y-2">
      <h3 className="font-semibold"><Trans>Excluded recommendation genres</Trans></h3>
      {excluded.map(g=><Button key={g} size="sm" intent="gray-outline" onClick={()=>changeExcluded(old=>old.filter(x=>x!==g))}>{g} ×</Button>)}
      <p className="text-sm text-[--muted]"><Trans>Exclude genres from the Discover page. Normal browsing is unaffected.</Trans></p>
      {!feedback.length&&<p className="text-[--muted]"><Trans>No recommendation feedback yet.</Trans></p>}
      {feedback.map(f=><div key={f.Id} className="flex items-center gap-3 rounded-lg bg-white/5 p-3">
        <div className="min-w-0 flex-1"><p className="truncate">{f.Name??f.Id}</p><p className="text-sm text-[--muted]">{f.direction==='more'?t`More like this`:t`Less like this`}</p></div>
        <Button size="sm" intent="gray-outline" onClick={()=>changeFeedback(old=>old.filter(x=>x.Id!==f.Id))}><Trans>Remove</Trans></Button>
      </div>)}
    </div>}
    {section==='lists'&&<>
      <div className="flex flex-wrap gap-2">
        {lists.map(l=><Button key={l.id} size="sm" intent={selected===l.id?'white':'gray-outline'} onClick={()=>select(l.id)}>{l.name} ({l.items.length})</Button>)}
        <Button size="sm" intent={!selected?'white':'gray-outline'} onClick={()=>select()}><Trans>New personal list</Trans></Button>
      </div>
      {!active?<div className="max-w-xl space-y-2">
        <p className="text-sm text-[--muted]"><Trans>Create a list, then long-press a movie or series to add it. Lists can also appear on Home.</Trans></p>
        <TextInput value={name} onValueChange={setName} placeholder={t`List name`}/>
        <Button disabled={!name.trim()||lists.length>=MAX_LISTS} onClick={create}><Trans>Create list</Trans></Button>
        {lists.length>=MAX_LISTS&&<p className="text-sm text-[--muted]"><Trans>Personal list limit reached.</Trans></p>}
      </div>:<>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" intent="gray-outline" onClick={()=>patch(l=>({...l,home:!l.home}))}>{active.home?t`Remove Home row`:t`Show as Home row`}</Button>
          <Button size="sm" intent="gray-outline" onClick={()=>{setEditing(!editing);setName(active.name);setChecked([]);setConfirm(false);}}>{editing?t`Done`:t`Manage list`}</Button>
        </div>
        {editing&&<div className="space-y-3 rounded-lg border border-white/10 p-3">
          <TextInput value={name} onValueChange={setName} placeholder={t`List name`}/>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={!name.trim()} onClick={()=>patch(l=>({...l,name:name.trim()}))}><Trans>Rename list</Trans></Button>
            <Button size="sm" intent="gray-outline" onClick={()=>setChecked(active.items.map(t=>t.Id))}><Trans>Select all</Trans></Button>
            <Button size="sm" intent="gray-outline" onClick={()=>{patch(l=>({...l,items:l.items.filter(t=>!checked.includes(t.Id))}));setChecked([]);}} disabled={!checked.length}><Trans>Remove selected</Trans></Button>
            <Button size="sm" intent="gray-outline" onClick={()=>{if(!confirm){setConfirm(true);return;}update(old=>old.filter(l=>l.id!==selected));select();}}>{confirm?t`Confirm delete list`:t`Delete list`}</Button>
          </div>
          {lists.some(l=>l.id!==selected)&&<div className="space-y-2"><p className="text-sm font-semibold"><Trans>Transfer selected titles</Trans></p><div className="flex flex-wrap gap-2">{lists.filter(l=>l.id!==selected).map(l=><Button key={l.id} size="sm" intent={destination===l.id?'white':'gray-outline'} onClick={()=>setDestination(l.id)}>{l.name}</Button>)}</div><div className="flex gap-2"><Button size="sm" disabled={!destination||!checked.length} onClick={()=>update(old=>transferListTitles(old,active.id,destination,checked,false))}><Trans>Copy selected</Trans></Button><Button size="sm" disabled={!destination||!checked.length} onClick={()=>{update(old=>transferListTitles(old,active.id,destination,checked,true));setChecked([]);}}><Trans>Move selected</Trans></Button></div><p className="text-xs text-[--muted]"><Trans>Titles that do not fit remain in the original list.</Trans></p></div>}
          <div className="grid gap-1 md:grid-cols-2">
            {active.items.map(item=><Button key={item.Id} size="sm" intent={checked.includes(item.Id)?'white':'gray-outline'} onClick={()=>setChecked(old=>old.includes(item.Id)?old.filter(id=>id!==item.Id):[...old,item.Id])}>{item.Name??item.Id}</Button>)}
          </div>
          <p className="text-sm font-semibold"><Trans>Add loaded favourites</Trans></p>
          <div className="flex flex-wrap gap-1">
            {favourites.flatMap(item=>libraryTitle(item)??[]).filter(item=>!active.items.some(t=>t.Id===item.Id)).slice(0,24).map(item=><Button key={item.Id} size="sm" intent="gray-outline" disabled={active.items.length>=MAX_LIST_ITEMS} onClick={()=>patch(l=>l.items.length>=MAX_LIST_ITEMS||l.items.some(t=>t.Id===item.Id)?l:{...l,items:[...l.items,item]})}>{item.Name??item.Id}</Button>)}
          </div>
        </div>}
        <div className="flex flex-wrap gap-2">
          {([{id:'all',label:t`All`},{id:'movies',label:t`Movies`},{id:'shows',label:t`Shows`},{id:'unwatched',label:t`Unwatched`},{id:'watched',label:t`Watched`}] as const).map(f=><Button key={f.id} size="sm" intent={f.id===filter?'white':'gray-outline'} onClick={()=>setFilter(f.id)}>{f.label}</Button>)}
        </div>
        {result.isError&&<p className="text-[--muted]"><Trans>Could not load list titles. Your saved list is unchanged.</Trans></p>}
        {result.isSuccess&&result.items.length<active.items.length&&<p className="text-[--muted]"><Trans>Some saved titles could not be loaded. Manage list to remove them.</Trans></p>}
        {controls}
        <MixedGrid client={client} items={filterItems(result.items)} loading={active.items.length>0&&result.isLoading}/>
        {!active.items.length&&<p className="text-[--muted]"><Trans>This list is empty.</Trans></p>}
      </>}
    </>}
  </section>;
}
function ContinueLibrary(){
  const {client}=useSession();
  const resume=useResume();
  const next=useNextUp();
  const items=[...resume.data?.Items??[],...next.data?.Items??[]].filter((item,i,all)=>all.findIndex(t=>t.Id===item.Id)===i);
  return <MixedGrid client={client} items={items} loading={resume.isLoading||next.isLoading}/>;
}
