import { EXTENDED_REMOTE,QUEUE_REMOTE } from './extended';
export const REMOTE_CAPABILITIES = {
  PlayableMediaTypes: ['Video'],
  SupportedCommands: [
    'DisplayContent',
    'SetAudioStreamIndex',
    'SetSubtitleStreamIndex',
  ],
  SupportsMediaControl: true,
};

let queueOwners=0;
export const remoteCapabilities=(extended:boolean)=>({...REMOTE_CAPABILITIES,SupportedCommands:[...REMOTE_CAPABILITIES.SupportedCommands,...(extended?[EXTENDED_REMOTE]:[]),...(queueOwners>0?[QUEUE_REMOTE]:[])]});
export const holdQueueCapability=()=>{queueOwners++;return()=>{queueOwners=Math.max(0,queueOwners-1);};};
