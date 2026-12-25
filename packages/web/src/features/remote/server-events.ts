import { addChanges, type Changes } from '@/lib/jellyfin/watch-changes';
import React from 'react';
import { inBrowser } from '@/lib/hosts';
import { useRefreshWatchState } from '@/lib/jellyfin/watch-state';
import { REMOTE_CAPABILITIES } from '@/lib/remote/capabilities';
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
  inBrowser() &&
  document.hidden &&
  (command.kind === 'show' || command.kind === 'play');

/**
 * Refreshes watch state when the server pushes a change made elsewhere, once
 * nothing plays, and hands on what other devices send.
 */
export function useServerEvents(playing: boolean): void {
  const { client, user } = useSession();
  const refresh = useLatest(useRefreshWatchState());
  const isPlaying = useLatest(playing);
  const pending = React.useRef<Changes | null>(new Map());
  const flush = React.useCallback(() => {
    if (isPlaying.current || pending.current?.size === 0) return;
    const changes = pending.current;
    pending.current = new Map();
    void refresh.current(changes);
  }, [refresh, isPlaying]);
  React.useEffect(() => {
    const token = client.token;
    if (!token) return;
    let socket: WebSocket | undefined;
    let closed = false;
    let failures = 0;
    let connected = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let settle: ReturnType<typeof setTimeout> | undefined;
    let keepAlive: ReturnType<typeof setInterval> | undefined;

    const connect = () => {
      const ws = new WebSocket(socketUrl(client.base, token, client.deviceId));
      socket = ws;
      ws.onopen = () => {
        if (closed) return;
        if (connected) {
          pending.current = null;
          flush();
        }
        connected = true;
        failures = 0;
        // Servers keep what a device can do only while its socket is open.
        void client
          .post('/Sessions/Capabilities/Full', REMOTE_CAPABILITIES)
          .catch(() => {});
      };
      ws.onmessage = (event) => {
        if (closed) return;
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
          pending.current = addChanges(pending.current, message.Data, user.Id);
          if (isPlaying.current) return;
          clearTimeout(settle);
          settle = setTimeout(flush, SETTLE_MS);
        } else {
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
    connect();
    return () => {
      closed = true;
      pending.current = new Map();
      clearTimeout(retry);
      clearTimeout(settle);
      clearInterval(keepAlive);
      socket?.close();
    };
  }, [client, user.Id, flush, isPlaying]);

  React.useEffect(() => {
    if (!playing) flush();
  }, [playing, flush]);
}
