import React from 'react';
import { imageAccept, noteRead, refused } from '@/lib/artwork/reads';
import { blobAddress, type BlobAddress } from '@/lib/artwork/shrink';
import { isReachable } from '@/lib/jellyfin/connection';
import { settings, useSetting } from '@/lib/settings';
import { alreadySaved, homeEpoch, maybeSaved, noteSaved, schedulePrune } from '.';
import { readImage, writeImage } from './store';
import { getLimits, subscribeResources, tvResourcesActive } from '@/lib/performance/resources';

const urls = new Map<string, BlobAddress & { bytes: number }>();
let urlBytes = 0;
const held = new Map<string, number>();
const retired = new Map<string, BlobAddress>();
function retire(address: BlobAddress) {
  if (held.has(address.src)) retired.set(address.src, address);
  else address.revoke();
}
function hold(src: string) {
  held.set(src, (held.get(src) ?? 0) + 1);
  return () => {
    const count = (held.get(src) ?? 1) - 1;
    if (count > 0) { held.set(src, count); return; }
    held.delete(src);
    retired.get(src)?.revoke();
    retired.delete(src);
  };
}
const byteLimit = () => tvResourcesActive() ? getLimits().cacheMb * 1_000_000 : Infinity;
export const imageCacheStats = () => ({ bytes: urlBytes, entries: urls.size, limit: byteLimit(), urlLimit: getLimits().urlLimit });
function trimUrls(protect?: string) {
  for (const [key, old] of urls) {
    if (urls.size <= getLimits().urlLimit && urlBytes <= byteLimit()) break;
    if (key === protect) continue;
    urls.delete(key);
    urlBytes -= old.bytes;
    retire(old);
  }
}
subscribeResources(() => trimUrls());
function cachedUrl(src: string) {
  const hit = urls.get(src);
  if (hit) {
    urls.delete(src);
    urls.set(src, hit);
  }
  return hit;
}

interface Lookup {
  url: Promise<string>;
  users: number;
  controller: AbortController;
}

const lookups = new Map<string, Lookup>();
/** Images whose host refused to let the page read them, so they load plainly. */
const unreadable = new Set<string>();

async function keep(src: string, blob: Blob): Promise<string> {
  const address = await blobAddress(blob);
  const old = urls.get(src);
  if (old) {
    urlBytes -= old.bytes;
    retire(old);
  }
  urls.set(src, { ...address, bytes: blob.size });
  urlBytes += blob.size;
  trimUrls(src);
  return address.src;
}

/*
 * Fetched here, not by the `<img>`: the browser caches a fetch and an image
 * load apart, so saving after a load would download it twice.
 */
async function fetchAndSave(src: string, signal: AbortSignal, snapshot=false): Promise<string> {
  const epoch = homeEpoch();
  if (unreadable.has(src) || refused(src)) return src;
  let res: Response;
  try {
    res = await fetch(src, { headers: { Accept: imageAccept() }, signal });
  } catch {
    if (signal.aborted) return src;
    noteRead(src, false);
    if (isReachable()) unreadable.add(src);
    return src;
  }
  // The `<img>` gets the failure to show, and moves on to the next source.
  if (!res.ok) return src;
  noteRead(src, true);
  const blob = await res.blob();
  if (signal.aborted || epoch !== homeEpoch()) return src;
  void writeImage(src, blob.type, blob,snapshot)
    .then((bytes) => {
      noteSaved(src);
      schedulePrune(bytes);
    })
    .catch(() => undefined);
  // Far-away posters are disk-only. A visible subscriber joining this
  // request can use the same object URL without downloading twice.
  if (snapshot && (lookups.get(src)?.users ?? 0) <= 1) return src;
  return keep(src, blob);
}

function lookUp(src: string, snapshot=false): Lookup {
  const found = lookups.get(src);
  if (found) return found;
  const controller = new AbortController();
  const lookup: Lookup = {
    url: (maybeSaved(src) ? readImage(src) : Promise.resolve(null))
      .then((saved) =>
        saved ? keep(src, saved.blob) : fetchAndSave(src, controller.signal,snapshot)
      )
      .catch(() => src)
      .finally(() => {
        if (lookups.get(src) === lookup) lookups.delete(src);
      }),
    users: 0,
    controller,
  };
  lookups.set(src, lookup);
  return lookup;
}

/** Best-effort background artwork warming; no extra fetch when already cached. */
export async function preloadImage(src: string, signal?: AbortSignal, snapshot=false): Promise<void> {
  if (
    signal?.aborted || (snapshot && alreadySaved(src)) ||
    !settings.cache.enabled.read() ||
    !settings.cache.categories.artwork.read() ||
    urls.has(src)
  )
    return;
  const lookup = lookUp(src,snapshot);
  lookup.users++;
  let abort: (() => void) | undefined;
  try {
    if (signal) {
      const cancelled = new Promise<void>(resolve => {
        abort = () => resolve();
        signal.addEventListener('abort', abort, { once: true });
      });
      await Promise.race([lookup.url, cancelled]);
    } else await lookup.url;
  } finally {
    if (abort) signal?.removeEventListener('abort', abort);
    if (--lookup.users === 0 && lookups.get(src) === lookup) {
      lookup.controller.abort();
      lookups.delete(src);
    }
  }
}

function useArtworkSaved(): boolean {
  const [enabled] = useSetting(settings.cache.enabled);
  const [artwork] = useSetting(settings.cache.categories.artwork);
  return enabled && artwork;
}

/**
 * What an `<img>` should load for `src`, or undefined while it is looked up.
 * Nothing is looked up until `wanted`.
 */
export function useSavedSrc(
  src: string | undefined,
  wanted: boolean
): string | undefined {
  const on = useArtworkSaved();
  const known = src && on ? cachedUrl(src)?.src : undefined;
  const [found, setFound] = React.useState<{ src: string; url: string }>();
  React.useEffect(() => {
    if (!src || !on || known || !wanted) return;
    let live = true;
    const lookup = lookUp(src);
    lookup.users++;
    void lookup.url.then((url) => {
      if (live) setFound({ src, url });
    });
    return () => {
      live = false;
      // Unwanted now, so it frees one of the server's few connections.
      if (--lookup.users) return;
      lookup.controller.abort();
      if (lookups.get(src) === lookup) lookups.delete(src);
    };
  }, [src, on, known, wanted]);
  const resolved = !src || !on ? src : known ?? (found?.src === src ? found.url : undefined);
  React.useLayoutEffect(() => {
    if (resolved && resolved !== src && resolved.startsWith('blob:')) return hold(resolved);
  }, [resolved, src]);
  return resolved;
}
