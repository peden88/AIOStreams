import type { SourceInfo } from '../jellyfin/types';
import type { EngineStream } from '../streams';

export type PrepareEpisode = (token: string, url: string, headers?: Record<string, string>) => () => void;

export interface PreparedEpisode {
  token: string;
  source: SourceInfo;
  url: string;
  stream?: EngineStream;
}

// Only a confirmed Next action can put a stream here. The old screen's cleanup
// must release speculation, but never the new player's file.
let crossing: ReturnType<typeof prepareEpisode> | undefined;
let sequence = 0;
const prefix = Date.now().toString(36);

export function prepareEpisode(
  session: object, itemId: string, source: SourceInfo, stream: EngineStream | null,
  direct: string, headers: Record<string, string> | undefined, prepare: PrepareEpisode
) {
  const token = prefix + '-' + ++sequence;
  let phase: 'warming' | 'crossing' | 'claimed' | 'closed' = 'warming';
  let ready: PreparedEpisode | undefined;
  let cancel: (() => void) | undefined;
  let unlisten: (() => void) | undefined;
  let expiry = setTimeout(discard, 60_000);

  function discard() {
    if (phase === 'closed' || phase === 'claimed') return;
    phase = 'closed';
    if (crossing === entry) crossing = undefined;
    clearTimeout(expiry);
    unlisten?.();
    cancel?.();
    stream?.close();
  }

  const entry = {
    session, itemId, source, discard,
    release() {
      if (phase === 'warming') discard();
    },
    transfer(item: string, version: string) {
      if (phase !== 'warming' || item !== itemId || version !== source.Id || !ready) {
        entry.release();
        return false;
      }
      crossing?.discard();
      phase = 'crossing';
      crossing = entry;
      clearTimeout(expiry);
      expiry = setTimeout(discard, 8000);
      return true;
    },
    claim(): PreparedEpisode | undefined {
      if (crossing !== entry || phase !== 'crossing') return;
      crossing = undefined;
      phase = 'claimed';
      clearTimeout(expiry);
      unlisten?.();
      return ready;
    },
  };
  unlisten = stream?.onCorrupt(discard);
  void (stream?.ready ?? Promise.resolve(direct)).then(url => {
    if (phase !== 'warming' || !url) return;
    cancel = prepare(token, url, headers);
    ready = { token, url, source, stream: stream ?? undefined };
  }).catch(discard);
  return entry;
}

// Only reuse the exact named response from this session's query cache. A
// refreshed source can have the same ID but a new file, headers or account.
export function incomingEpisode(client: object, item: string, source: SourceInfo) {
  if (crossing?.session === client && crossing.itemId === item && crossing.source === source)
    return crossing;
}
