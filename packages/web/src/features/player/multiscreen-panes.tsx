import React from 'react';
import {t} from '@lingui/core/macro';
import {LuVolume2} from 'react-icons/lu';
import {focusOn,onAction} from '@/lib/input';
import {dialogOpen} from '@/lib/input/focus';
import type {BaseItemDto} from '@/lib/jellyfin/types';
import {ChannelsSheet,type LiveChannel} from './live';

export function MultiscreenPanes({primary,secondary,channel,audioRight,pending,pendingName,onAudio,onReplaceLeft,onReplaceRight}:{
 primary:BaseItemDto;secondary:BaseItemDto;channel:LiveChannel;audioRight:boolean;pending:boolean;pendingName?:string;
 onAudio:(right:boolean)=>void;onReplaceLeft:(picked:BaseItemDto)=>void;onReplaceRight:(picked:BaseItemDto)=>void;
}){
 const left=React.useRef<HTMLButtonElement>(null),right=React.useRef<HTMLButtonElement>(null);
 const [picker,setPicker]=React.useState<'left'|'right'|null>(null);
 const close=()=>{const el=picker==='right'?right.current:left.current;setPicker(null);requestAnimationFrame(()=>{if(el?.isConnected&&!dialogOpen())focusOn(el);});};
 React.useLayoutEffect(()=>{const frame=requestAnimationFrame(()=>{const el=audioRight?right.current:left.current;if(el)focusOn(el);});return()=>cancelAnimationFrame(frame);},[]);
 React.useEffect(()=>{
   const move=(side:'left'|'right')=>{if(dialogOpen())return false;const el=side==='right'?right.current:left.current;if(el)focusOn(el);return true;};
   const consume=()=>dialogOpen()?false:true;
   const handlers=[onAction('nav.left',()=>move('left')),onAction('nav.right',()=>move('right')),onAction('nav.up',consume),onAction('nav.down',consume)];
   return()=>handlers.forEach(stop=>stop());
 },[]);
 const pane=(side:'left'|'right',item:BaseItemDto,ref:React.RefObject<HTMLButtonElement|null>)=>{
   const selected=audioRight===(side==='right');
   const name=item.Name??'';
   return <button type="button" ref={ref} data-ui="multiscreen-pane" data-side={side} aria-pressed={selected}
     aria-label={side==='right'?t`Right video: ${name}`:t`Left video: ${name}`}
     className="group relative flex h-full w-1/2 min-w-0 items-center justify-center bg-transparent p-0 outline-none"
     onClick={()=>onAudio(side==='right')}
     onContextMenu={e=>{e.preventDefault();e.stopPropagation();if(!pending)setPicker(side);}}>
     <span className="pointer-events-none relative block aspect-video w-full border-2 border-transparent group-focus:border-white">
       {selected&&<span className="absolute start-2 top-2 rounded-full bg-black/75 p-1.5 text-white"><LuVolume2 className="size-5"/></span>}
       {side==='right'&&pending&&<span role="status" className="absolute inset-0 flex items-center justify-center"><span className="rounded-lg bg-black/80 px-3 py-2 text-white">{pendingName} · {t`Loading…`}</span></span>}
     </span>
   </button>;
 };
 return <div data-ui="multiscreen" className="fixed inset-0 z-20 flex select-none" dir="ltr">
   {pane('left',primary,left)}{pane('right',secondary,right)}
   {picker&&<ChannelsSheet item={picker==='left'?primary:secondary} channel={channel} open onClose={close} onBack={close} replacePane={picker}
     onReplace={picked=>{if(picked.Id!==primary.Id&&picked.Id!==secondary.Id)(picker==='left'?onReplaceLeft:onReplaceRight)(picked);}}/>}
 </div>;
}
