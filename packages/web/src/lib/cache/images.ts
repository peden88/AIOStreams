import React from 'react';
import { recordArtwork } from '@/lib/performance/capture';
import { imageAccept, noteRead, refused } from '@/lib/artwork/reads';
import { blobAddress, type BlobAddress } from '@/lib/artwork/shrink';
import { isReachable } from '@/lib/jellyfin/connection';
import { settings, useSetting } from '@/lib/settings';
import { maybeSaved, noteSaved, schedulePrune } from '.';
import { readImage, writeImage } from './store';

export const ManageImages = React.createContext(false);
let managed = false;
let maxUrls = 400;
const held = new Map<string, number>();
export function setSavedImageLimit(limit: number, active: boolean) {
  if (limit === maxUrls && managed === active) return;
  managed = active;
  maxUrls = limit;
  trimUrls();
}

function trimUrls(incoming?: string) {
  if (urls.size <= maxUrls) return;
  for (const [key, address] of urls) {
    if (urls.size <= maxUrls || key === incoming) break;
    if (managed && (held.has(key) || lookups.has(key))) continue;
    urls.delete(key);
    address.revoke();
  }
}

const urls = new Map<string, BlobAddress>();

interface Lookup {
  url: Promise<string>;
  users: number;
  controller: AbortController;
}

const lookups = new Map<string, Lookup>();
export const imageLookups = () => lookups.size;
/** Images whose host refused to let the page read them, so they load plainly. */
const unreadable = new Set<string>();

async function keep(src: string, blob: Blob): Promise<string> {
  const address = await blobAddress(blob);
  urls.set(src, address);
  trimUrls(src);
  return address.src;
}

/*
 * Fetched here, not by the `<img>`: the browser caches a fetch and an image
 * load apart, so saving after a load would download it twice.
 */
async function fetchAndSave(src: string, signal: AbortSignal): Promise<string> {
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
  void writeImage(src, blob.type, blob)
    .then((bytes) => {
      noteSaved(src);
      schedulePrune(bytes);
    })
    .catch(() => undefined);
  return keep(src, blob);
}

function lookUp(src: string): Lookup {
  const found = lookups.get(src);
  if (found) return found;
  const controller = new AbortController();
  const lookup: Lookup = {
    url: (maybeSaved(src) ? readImage(src) : Promise.resolve(null))
      .then((saved) => {
        if (!controller.signal.aborted) recordArtwork(!!saved, lookups.size);
        return saved ? keep(src, saved.blob) : fetchAndSave(src, controller.signal);
      })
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
  const protect = React.useContext(ManageImages);
  const known = src && on ? urls.get(src)?.src : undefined;
  React.useLayoutEffect(() => {
    if (!protect || !src || !on || !wanted) return;
    held.set(src, (held.get(src) ?? 0) + 1);
    return () => {
      const remaining = (held.get(src) ?? 1) - 1;
      if (remaining > 0) held.set(src, remaining);
      else { held.delete(src); trimUrls(); }
    };
  }, [protect, src, on, wanted]);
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
  if (!src || !on) return src;
  return known ?? (found?.src === src ? found.url : undefined);
}
