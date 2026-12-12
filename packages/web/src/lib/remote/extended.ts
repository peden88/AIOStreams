/** App-only extensions to the existing Jellyfin GeneralCommand relay.
 * The relay supplies ControllingUserId; never trust a sender-supplied user argument. */
export const EXTENDED_REMOTE='AIOStreamsRemoteV426';
export const QUEUE_REMOTE='AIOStreamsQueue';
/** SDK GeneralCommandType is a closed union, but the existing relay carries
 * arbitrary string capability names. Widen only at this wire-format boundary. */
export function supportsRemoteCommand(commands:readonly string[]|null|undefined,command:string):boolean {
  return commands?.includes(command) ?? false;
}
export const REMOTE_ACTIONS=['nav.up','nav.down','nav.left','nav.right','nav.select','nav.menu','back','home','search','player.volumeUp','player.volumeDown','player.mute','player.skipSegment','player.subtitlesEarlier','player.subtitlesLater','player.speedUp','player.stats'] as const;
export type ExtendedAction=typeof REMOTE_ACTIONS[number];
export type ExtendedRemote={kind:'action';action:ExtendedAction}|{kind:'search';text:string};
export function parseExtendedRemote(type:unknown,data:unknown,user:string,enabled:boolean):ExtendedRemote|undefined{
  if(!enabled||type!=='GeneralCommand'||!data||typeof data!=='object')return;
  const d=data as Record<string,unknown>;
  if(d.Name!==EXTENDED_REMOTE||d.ControllingUserId!==user||!d.Arguments||typeof d.Arguments!=='object')return;
  const args=d.Arguments as Record<string,unknown>;
  if(typeof args.Action==='string'&&REMOTE_ACTIONS.includes(args.Action as ExtendedAction))return {kind:'action',action:args.Action as ExtendedAction};
  if(args.Action==='search-text'&&typeof args.Text==='string'){
    const text=args.Text.trim();
    if(text.length>0&&text.length<=120&&!/[\x00-\x1f\x7f]/.test(text)&&!/(?:[a-z][a-z0-9+.-]*:\/\/|\bmagnet:)/i.test(text))return {kind:'search',text};
  }
}
