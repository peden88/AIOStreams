import React from 'react';
import { currentHost } from '@/lib/hosts';
import { appBridge } from '@/lib/hosts/shell/bridge';
import { useRefreshWatchState } from '@/lib/jellyfin/watch-state';
import { remoteCapabilities } from '@/lib/remote/capabilities';
import { parseExtendedRemote } from '@/lib/remote/extended';
import { settings,useSetting } from '@/lib/settings';
import { runAction,noteInput } from '@/lib/input';
import { navigate,to } from '@/lib/paths';
import {
  commandOf,
  sendRemote,
  type RemoteCommand,
} from '@/lib/remote/commands';
import { useSession } from '@/lib/jellyfin/session';
import { useLatest } from '@/hooks/use-latest';

const RETRY_MS = [2_000, 5_000, 15_000, 60_000];
const SETTLE_MS = 1_000;

function socketUrl(base: string, token: string, deviceId: string): string {
  const url = new URL(`${base}/socket`);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  url.searchParams.set('ApiKey', token);
  url.searchParams.set('deviceId', deviceId);
  return url.toString();
}

/** Browser tabs share a device id, so only the one in view opens what is sent. */
const ignored = (command: RemoteCommand) =>
  currentHost().name === 'browser' &&
  document.hidden &&
  (command.kind === 'show' || command.kind === 'play');

/**
 * Refreshes watch state when the server pushes a change made elsewhere, once
 * nothing plays, and hands on what other devices send.
 */
export function useServerEvents(playing: boolean): void {
  const { client,user } = useSession();
  const [extended]=useSetting(settings.experimental.connectedRemote);
  const latestExtended=useLatest(extended);
  const refresh = useLatest(useRefreshWatchState());
  const isPlaying = useLatest(playing);
  const held = React.useRef(false);
  React.useEffect(() => {
    const token = client.token;
    if (!token) return;
    let socket: WebSocket | undefined;
    let closed = false;
    let failures = 0;
    let lastExtended=0;
    const register=()=>void client.post('/Sessions/Capabilities/Full',remoteCapabilities(latestExtended.current)).catch(()=>{});
    const capabilitiesChanged=()=>{if(socket?.readyState===WebSocket.OPEN)register();};
    window.addEventListener('aiostreams-remote-capabilities',capabilitiesChanged);
    let retry: ReturnType<typeof setTimeout> | undefined;
    let settle: ReturnType<typeof setTimeout> | undefined;
    let keepAlive: ReturnType<typeof setInterval> | undefined;

    const scheduleRefresh = () => {
      clearTimeout(settle);
      if (isPlaying.current) { held.current = true; return; }
      settle = setTimeout(() => {
        if (isPlaying.current) held.current = true;
        else void refresh.current();
      }, SETTLE_MS);
    };

    const connect = () => {
      const ws = new WebSocket(socketUrl(client.base, token, client.deviceId));
      socket = ws;
      ws.onopen = () => {
        failures = 0;
        // Servers keep what a device can do only while its socket is open.
        register();
      };
      ws.onmessage = (event) => {
        let message: { MessageType?: string; Data?: unknown };
        try {
          message = JSON.parse(String(event.data));
        } catch {
          return;
        }
        if (message.MessageType === 'ForceKeepAlive') {
          // The server closes a socket that stays quiet for longer than this.
          const seconds = Number(message.Data) || 60;
          clearInterval(keepAlive);
          keepAlive = setInterval(() => {
            if (ws.readyState === WebSocket.OPEN)
              ws.send(JSON.stringify({ MessageType: 'KeepAlive' }));
          }, seconds * 500);
        } else if (message.MessageType === 'UserDataChanged') {
          scheduleRefresh();
        } else {
          const extra=parseExtendedRemote(message.MessageType,message.Data,user.Id!,latestExtended.current);
          if(extra){
            if(document.hidden||Date.now()-lastExtended<100)return;
            lastExtended=Date.now();noteInput();
            if(extra.kind==='search'){if(!isPlaying.current)navigate(to.search(extra.text));}
            else if(extra.action.startsWith('player.')?isPlaying.current:true)runAction(extra.action);
            return;
          }
          const command = commandOf(message.MessageType, message.Data);
          if (command && !ignored(command)) sendRemote(command);
        }
      };
      ws.onclose = () => {
        clearInterval(keepAlive);
        if (closed) return;
        const wait = RETRY_MS[Math.min(failures++, RETRY_MS.length - 1)];
        retry = setTimeout(connect, wait);
      };
    };
    // Refetch even if a socket missed a watch-state change while Android was
    // backgrounded. Share the existing debounce and defer work during playback.
    let wasHidden = document.hidden;
    const onVisibility = () => {
      if (document.hidden) { wasHidden = true; return; }
      if (!wasHidden) return;
      wasHidden = false;
      scheduleRefresh();
    };
    document.addEventListener('visibilitychange', onVisibility);
    const unsubscribe = appBridge()?.subscribe((message) => {
      if (message.type === 'app-resumed') scheduleRefresh();
    });
    connect();
    return () => {
      window.removeEventListener('aiostreams-remote-capabilities',capabilitiesChanged);
      document.removeEventListener('visibilitychange', onVisibility);
      unsubscribe?.();
      closed = true;
      clearTimeout(retry);
      clearTimeout(settle);
      clearInterval(keepAlive);
      socket?.close();
    };
  }, [client, user.Id, refresh, isPlaying,latestExtended]);
  React.useEffect(()=>{window.dispatchEvent(new Event('aiostreams-remote-capabilities'));},[extended]);

  React.useEffect(() => {
    if (playing || !held.current) return;
    held.current = false;
    void refresh.current();
  }, [playing, refresh]);
}
