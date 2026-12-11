import type {BaseItemDto} from '@/lib/jellyfin/types';
export type PrimaryHandoff={
 scope:string;target:string;request:string;second:BaseItemDto;rightAudio:boolean;
 muted:boolean;volume:number;expires:number;
};
let pending:PrimaryHandoff|undefined;
export function beginPrimaryHandoff(next:Omit<PrimaryHandoff,'expires'>,now=Date.now()){
 pending={...next,expires:now+60_000};
 return pending;
}
export function primaryHandoff(now=Date.now()){
 if(pending&&pending.expires<=now)pending=undefined;
 return pending;
}
export function primaryHandoffToken(itemId:string|undefined,now=Date.now()){
 const handoff=primaryHandoff(now);
 return itemId&&handoff?.target===itemId?handoff.request:undefined;
}
export function takePrimaryHandoff(scope:string,itemId:string|undefined,now=Date.now()){
 const handoff=primaryHandoff(now);
 if(!handoff||handoff.scope!==scope||handoff.target!==itemId)return;
 pending=undefined;
 return handoff;
}
export function clearPrimaryHandoff(request:string){
 if(pending?.request===request)pending=undefined;
}
