export type QualityEvent='starts'|'stalls'|'errors';
export type QualityDay={day:string;starts:number;stalls:number;errors:number};
export const qualityKey=(base:string,user:string)=>'aiostreams-local-quality:'+JSON.stringify([base,user]);
const safe=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)?Math.max(0,Math.min(100000,Math.floor(v))):0;
export function readQualityDays(raw:unknown):QualityDay[]{
 if(!Array.isArray(raw))return [];
 const days=new Map<string,QualityDay>();
 for(const row of raw.slice(-90)){if(!row||typeof row.day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(row.day))continue;days.set(row.day,{day:row.day,starts:safe(row.starts),stalls:safe(row.stalls),errors:safe(row.errors)});}
 return [...days.values()].sort((a,b)=>a.day.localeCompare(b.day)).slice(-90);
}
export function addQualityEvent(raw:unknown,day:string,event:QualityEvent){
 const days=readQualityDays(raw);
 const prior=days.find(d=>d.day===day)??{day,starts:0,stalls:0,errors:0};
 return readQualityDays([...days.filter(d=>d.day!==day),{...prior,[event]:safe(prior[event]+1)}]);
}
export function qualityTotals(days:QualityDay[]){return days.reduce((sum,d)=>({starts:sum.starts+d.starts,stalls:sum.stalls+d.stalls,errors:sum.errors+d.errors}),{starts:0,stalls:0,errors:0});}
