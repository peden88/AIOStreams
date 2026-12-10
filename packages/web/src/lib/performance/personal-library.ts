/** Portable, bounded library preferences. Only item identities and user-entered names,
 * never stream URLs, credentials, or cached playback information. */
export type LibraryTitle = { Id: string; Type: 'Movie' | 'Series'; Name?: string };
export type PersonalList = { id: string; name: string; home: boolean; items: LibraryTitle[] };
export type Feedback = LibraryTitle & { direction: 'more' | 'less' };
export const MAX_LISTS = 8;
export const MAX_LIST_ITEMS = 50;
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const idOK = (id: unknown): id is string => typeof id === 'string' && id.length > 0 && id.length <= 160 && !/[\x00-\x1f]/.test(id);
const label = (v: unknown, max: number) => typeof v === 'string' ? v.replace(/[\x00-\x1f]/g,'').trim().slice(0,max) : '';
export const libraryKey = (base: string, user: string, section: 'lists' | 'searches' | 'feedback' | 'followed' | 'statuses' | 'genres' | 'layouts') =>
  'aiostreams-personal-library:' + JSON.stringify([base,user,section]);
export function libraryTitle(raw: unknown): LibraryTitle | undefined {
  if (!record(raw) || !idOK(raw.Id) || (raw.Type !== 'Movie' && raw.Type !== 'Series')) return;
  return { Id: raw.Id, Type: raw.Type, Name: label(raw.Name,120) || undefined };
}
export function readPersonalLists(raw: unknown): PersonalList[] {
  if (!Array.isArray(raw)) return [];
  const out: PersonalList[] = [];
  for (const row of raw) {
    if (!record(row) || !idOK(row.id) || !label(row.name,64) || out.some(l=>l.id===row.id)) continue;
    const items: LibraryTitle[] = [];
    for (const r of Array.isArray(row.items) ? row.items : []) {
      const t=libraryTitle(r);
      if (t && !items.some(i=>i.Id===t.Id)) items.push(t);
      if (items.length >= MAX_LIST_ITEMS) break;
    }
    out.push({id:row.id,name:label(row.name,64),home:row.home===true,items});
    if (out.length >= MAX_LISTS) break;
  }
  return out;
}
export function toggleListTitle(lists: PersonalList[], listId: string, raw: unknown): PersonalList[] {
  const title=libraryTitle(raw);
  if (!title) return lists;
  return lists.map(list=>{
    if(list.id!==listId) return list;
    if(list.items.some(t=>t.Id===title.Id)) return {...list,items:list.items.filter(t=>t.Id!==title.Id)};
    if(list.items.length>=MAX_LIST_ITEMS) return list;
    return {...list,items:[...list.items,title]};
  });
}
export function readSavedSearches(raw: unknown): string[] {
  if(!Array.isArray(raw)) return [];
  const out: string[]=[];
  for(const entry of raw){
    const value=label(entry,120);
    // Links, magnets and URL-like strings are not saved as portable searches.
    if(value.length<2 || /(?:[a-z][a-z0-9+.-]*:\/\/|\bmagnet:|\b(?:https?|ftp):)/i.test(value) || out.some(s=>s.toLowerCase()===value.toLowerCase())) continue;
    out.push(value);
    if(out.length>=30) break;
  }
  return out;
}
export function readFeedback(raw: unknown): Feedback[] {
  if(!Array.isArray(raw)) return [];
  const out=new Map<string,Feedback>();
  for(const r of raw.slice(-100)){
    const title=libraryTitle(r);
    if(title&&record(r)&&(r.direction==='more'||r.direction==='less')){
      out.delete(title.Id);
      out.set(title.Id,{...title,direction:r.direction});
    }
  }
  return [...out.values()];
}
export function setFeedback(list: Feedback[], raw: unknown, direction?: Feedback['direction']): Feedback[] {
  const title=libraryTitle(raw);
  if(!title)return list;
  return readFeedback([...list.filter(t=>t.Id!==title.Id),...(direction?[{...title,direction}]:[])]);
}

export const MAX_FOLLOWED = 24;
export function readFollowedSeries(raw:unknown):LibraryTitle[]{
  if(!Array.isArray(raw))return [];
  const out:LibraryTitle[]=[];
  for(const entry of raw){
    const title=libraryTitle(entry);
    if(title?.Type==='Series'&&!out.some(t=>t.Id===title.Id))out.push(title);
    if(out.length>=MAX_FOLLOWED)break;
  }
  return out;
}
export function toggleFollowedSeries(list:LibraryTitle[],raw:unknown):LibraryTitle[]{
  const title=libraryTitle(raw);
  if(title?.Type!=='Series')return list;
  return list.some(t=>t.Id===title.Id)?list.filter(t=>t.Id!==title.Id):readFollowedSeries([...list,title]);
}

export type LibraryStatus = 'planned' | 'watching' | 'completed' | 'on-hold' | 'dropped';
export type StatusTitle = LibraryTitle & {status:LibraryStatus};
export const LIBRARY_STATUSES:LibraryStatus[]=['planned','watching','completed','on-hold','dropped'];
export function readLibraryStatuses(raw:unknown):StatusTitle[]{
  if(!Array.isArray(raw))return [];
  const out=new Map<string,StatusTitle>();
  for(const entry of raw.slice(-200)){
    const title=libraryTitle(entry);
    if(title&&record(entry)&&LIBRARY_STATUSES.includes(entry.status as LibraryStatus))out.set(title.Id,{...title,status:entry.status as LibraryStatus});
  }
  return [...out.values()];
}
export function setLibraryStatus(list:StatusTitle[],raw:unknown,status?:LibraryStatus){
  const title=libraryTitle(raw);
  if(!title)return list;
  return readLibraryStatuses([...list.filter(i=>i.Id!==title.Id),...(status?[{...title,status}]:[])]);
}
export const genreKey=(name:string)=>name.trim().toLowerCase();
export function readExcludedGenres(raw:unknown):string[]{
  if(!Array.isArray(raw))return [];
  return [...new Set(raw.map(x=>label(x,80)).filter(Boolean).map(genreKey))].slice(0,40);
}
export function genreExcluded(item:{Genres?:string[]|null},excluded:readonly string[]){
  return (item.Genres??[]).some(g=>excluded.includes(genreKey(g)));
}
export type CatalogLayout='grid'|'list'|'wide';
export type LayoutEntry={id:string;layout:CatalogLayout};
export function readCatalogLayouts(raw:unknown):LayoutEntry[]{
  if(!Array.isArray(raw))return [];
  const out=new Map<string,LayoutEntry>();
  for(const entry of raw.slice(-80)){
    if(record(entry)&&idOK(entry.id)&&['grid','list','wide'].includes(String(entry.layout)))
      out.set(entry.id,{id:entry.id,layout:entry.layout as CatalogLayout});
  }
  return [...out.values()];
}
export function transferListTitles(lists:PersonalList[],from:string,to:string,ids:readonly string[],move:boolean){
  const source=lists.find(l=>l.id===from),target=lists.find(l=>l.id===to);
  if(!source||!target||from===to)return lists;
  const items=[...target.items],transferred=new Set<string>();
  for(const item of source.items){
    if(!ids.includes(item.Id))continue;
    if(items.some(t=>t.Id===item.Id)){transferred.add(item.Id);continue;}
    if(items.length>=MAX_LIST_ITEMS)continue;
    items.push(item);transferred.add(item.Id);
  }
  return lists.map(l=>l.id===to?{...l,items}:l.id===from&&move?{...l,items:l.items.filter(t=>!transferred.has(t.Id))}:l);
}
export function creditMatches(item:{People?:{Id?:string|null;Type?:string|null}[]|null},personId:string,role:'actor'|'director'){
  return (item.People??[]).some(p=>p.Id===personId&&(role==='actor'?['actor','gueststar'].includes((p.Type??'').toLowerCase()):(p.Type??'').toLowerCase()==='director'));
}
