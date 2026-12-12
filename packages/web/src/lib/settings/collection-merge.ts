/** Three-way collection reconciliation against a known common snapshot.
 * Deletions are edits; absent entries must not be blindly unioned.
 * Conflicting edits to the same field choose the deterministic LWW side. */
type Row=Record<string,unknown>;
const obj=(x:unknown):x is Row=>!!x&&typeof x==='object'&&!Array.isArray(x);
const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
export const COLLECTIONS=['personalLists','seriesTracks','savedSearches','recommendationFeedback','followedSeries','libraryStatuses','excludedGenres','catalogLayouts','pinnedShows','releaseOffsets','smartRows'] as const;
type Key=typeof COLLECTIONS[number];
function identity(key:Key,value:unknown):string|undefined{
 if(key==='savedSearches'||key==='excludedGenres')return typeof value==='string'?value.toLowerCase():undefined;
 if(!obj(value))return;
 const id=key==='seriesTracks'?value.seriesId:key==='releaseOffsets'&&obj(value.series)?value.series.Id:key==='personalLists'||key==='catalogLayouts'||key==='smartRows'?value.id:value.Id;
 return typeof id==='string'&&id.length>0?id:undefined;
}
function choose(base:unknown,local:unknown,remote:unknown,localWins:boolean):unknown{
 if(equal(local,remote))return local;
 if(equal(base,local))return remote;
 if(equal(base,remote))return local;
 return localWins?local:remote;
}
function mergeArray(base:unknown[],local:unknown[],remote:unknown[],id:(v:unknown)=>string|undefined,localWins:boolean,mergeRow?:(b:unknown,l:unknown,r:unknown)=>unknown):unknown[]{
 const map=(rows:unknown[])=>{const out=new Map<string,unknown>();for(const row of rows){const key=id(row);if(!key||out.has(key))throw Error('invalid collection identity');out.set(key,row);}return out;};
 const b=map(base),l=map(local),r=map(remote);
 // The winning side supplies order; disjoint additions from the other follow it.
 const order=[...new Set([...(localWins?l:r).keys(),...(localWins?r:l).keys(),...b.keys()])];
 return order.flatMap(k=>{const old=b.get(k),left=l.get(k),right=r.get(k);
 const row=mergeRow&&obj(old)&&obj(left)&&obj(right)&&!equal(left,right)&&!equal(old,left)&&!equal(old,right)?mergeRow(old,left,right):choose(old,left,right,localWins);
 return row===undefined?[]:[row];});
}
export function mergeCollection(key:string,base:string,local:string,remote:string,localWins:boolean):string|undefined{
 if(!COLLECTIONS.includes(key as Key))return;
 try{
  const k=key as Key,b:unknown=JSON.parse(base),l:unknown=JSON.parse(local),r:unknown=JSON.parse(remote);
  if(!Array.isArray(b)||!Array.isArray(l)||!Array.isArray(r)||[b,l,r].some(a=>a.length>1000))return;
  const mergeRow=(old:unknown,left:unknown,right:unknown)=>{
    if(!obj(old)||!obj(left)||!obj(right))return choose(old,left,right,localWins);
    const out:Row=Object.create(null);
    for(const field of new Set([...Object.keys(old),...Object.keys(left),...Object.keys(right)])){
      if(field==='__proto__'||field==='constructor'||field==='prototype')continue;
      let value=choose(old[field],left[field],right[field],localWins);
      if(k==='personalLists'&&field==='items'&&Array.isArray(old.items)&&Array.isArray(left.items)&&Array.isArray(right.items))
        value=mergeArray(old.items,left.items,right.items,v=>obj(v)&&typeof v.Id==='string'?v.Id:undefined,localWins);
      if(value!==undefined)out[field]=value;
    }
    return out;
  };
  return JSON.stringify(mergeArray(b,l,r,v=>identity(k,v),localWins,k==='personalLists'||k==='seriesTracks'||k==='smartRows'?mergeRow:undefined));
 }catch{return undefined;}
}
