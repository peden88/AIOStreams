import React from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '@aiostreams/ui/button';
import { PosterCard } from '@/components/media/cards';
import { PillTabs } from '@/components/pill-tabs';
import { href,to } from '@/lib/paths';
import { fixtureEvent, fixtureStatus, fixtureTitleId, normaliseManifest, openFixture, readSnapshot, setFixtureManifest, useFixtureState } from '@/lib/fixtureline/aio-fix';

export function FixtureSettings() {
  const state=useFixtureState();
  const [value,setValue]=React.useState(state.manifest);
  const [status,setStatus]=React.useState('');
  const [busy,setBusy]=React.useState(false);
  const client=useQueryClient();
  React.useEffect(()=>{setValue(state.manifest);setStatus('');},[state.base,state.userId,state.manifest]);
  const save=async()=>{
    setBusy(true);setStatus('');
    try{
      const next=value.trim()?normaliseManifest(value):'';
      if(next) await readSnapshot(next);
      client.removeQueries({queryKey:['aio-fix',state.base,state.userId]});
      setFixtureManifest(state.base,state.userId,next);
      setStatus(next?'FixtureLine connected.':'FixtureLine disconnected.');
    }catch{setStatus('Could not connect. Check the HTTPS manifest and FixtureLine version.');}
    finally{setBusy(false);}
  };
  return <div className="space-y-4 p-4">
    <h2 className="text-xl font-semibold">AIO FIX · FixtureLine</h2>
    <p className="text-sm text-[--muted]">Paste the private manifest for this AIOStreams profile. Only this device uses the direct connection; the normal server stays unchanged.</p>
    <input type="password" autoComplete="off" spellCheck={false} value={value} onChange={e=>setValue(e.target.value)}
      aria-label="Private FixtureLine manifest" className="w-full rounded-lg bg-white/10 p-3" placeholder="HTTPS FixtureLine manifest URL"/>
    <div className="flex gap-3"><Button disabled={busy} onClick={()=>void save()}>Save and test</Button>
      <Button intent="gray-outline" disabled={busy} onClick={()=>{setValue('');client.removeQueries({queryKey:['aio-fix',state.base,state.userId]});setFixtureManifest(state.base,state.userId,'');}}>Disconnect</Button></div>
    <p role="status">{status || (state.data?'Connected · '+state.data.events.length+' fixtures · updated '+new Date(state.data.serverTime*1000).toLocaleTimeString():state.failed?'FixtureLine unavailable':'Not connected')}</p>
  </div>;
}

export function FixtureCollection({slug}:{slug:string}) {
  const state=useFixtureState();
  const [picked,setPicked]=React.useState('live');
  const events=state.data?.events.filter(e=>e.collection===slug)||[];
  const rows=state.data?.collections[slug]||[];
  const live=rows.find(r=>r.id==='collection-source-live');
  const hasUpcoming=rows.some(r=>r.id==='collection-source-upcoming');
  const tabs=[
    {id:'live',name:live?.name||'Live Now',events:events.filter(e=>e.phase==='live')},
    ...rows.filter(r=>r.id!=='collection-source-live').map(r=>({id:r.id,name:r.name,
      events:events.filter(e=>e.phase!=='live' && (r.events.includes(e.id) || (r.id==='collection-source-upcoming'&&e.phase==='awaiting')))})),
    ...(!hasUpcoming?[{id:'upcoming',name:'Upcoming',events:events.filter(e=>e.phase==='upcoming'||e.phase==='awaiting')}]:[]),
  ];
  const current=tabs.find(r=>r.id===picked)||tabs[0];
  return <section className="space-y-4">
    <PillTabs name="fixtureline-collection" options={tabs.map(r=>({value:r.id,label:r.name}))} value={current.id} onChange={setPicked}/>
    {state.failed?<p role="status">FixtureLine unavailable. Retrying automatically.</p>:state.loading?<p>Loading fixtures…</p>:!current.events.length?<p className="text-[--muted]">No fixtures in this section.</p>:null}
    <div data-nav-start className="grid grid-cols-2 gap-4 lg:grid-cols-4">
      {current.events.map(e=><PosterCard key={e.id} href={href(to.item(fixtureTitleId(e)))} shape="landscape" image={()=>e.poster?[e.poster]:[]}
        title={e.title} subtitle={fixtureStatus(e)} itemType="Movie"/>)}
    </div>
  </section>;
}
export function FixtureEventPage({itemId}:{itemId:string}) {
  const state=useFixtureState();
  const e=fixtureEvent(state.data,itemId);
  if (!e) return <div className="p-8" role="status">{state.failed?'FixtureLine unavailable. Retrying…':state.loading?'Loading fixture…':'Fixture no longer available.'}</div>;
  return <div className="space-y-5 p-8">
    {e.background&&<img className="h-[38vh] w-full rounded-xl object-cover" src={e.background} alt="" referrerPolicy="no-referrer"/>}
    <h1 className="text-3xl font-semibold">{e.title}</h1>
    <p className="text-lg">{fixtureStatus(e)}</p>
    <Button disabled={e.phase!=='live'||!e.playable} onClick={()=>openFixture(e.id,e.title)}>{e.phase==='live'?'Watch now':'Not yet playable'}</Button>
    <p className="max-w-4xl whitespace-pre-line text-lg">{e.description}</p>
  </div>;
}
