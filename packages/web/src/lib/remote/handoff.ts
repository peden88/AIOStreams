/** Confirm only an advancing fresh report for the requested item. No URLs or tokens. */
type Session={NowPlayingItem?:{Id?:string|null}|null;LastPlaybackCheckIn?:string|null;PlayState?:{PositionTicks?:number|null;IsPaused?:boolean|null}|null};
export type HandoffSample={at:number;position:number};
export function handoffSample(session:Session|undefined,itemId:string,started:number):HandoffSample|undefined{
  const at=Date.parse(session?.LastPlaybackCheckIn??'');
  const ticks=session?.PlayState?.PositionTicks;
  if(session?.NowPlayingItem?.Id!==itemId||session.PlayState?.IsPaused!==false||!Number.isFinite(at)||at<started||typeof ticks!=='number'||!Number.isFinite(ticks)||ticks<0)return;
  return {at,position:ticks/10000};
}
export function confirmedHandoff(previous:HandoffSample|undefined,next:HandoffSample|undefined,position:number){
  return !!previous&&!!next&&next.at>previous.at&&next.position>=previous.position+500&&Math.abs(next.position-position)<=90_000;
}
