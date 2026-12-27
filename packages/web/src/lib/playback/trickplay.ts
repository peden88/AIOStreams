import type { JellyfinClient } from '@/lib/jellyfin/client';
import type { BaseItemDto, SourceInfo } from '@/lib/jellyfin/types';
import type { Thumbnail } from './engine';
import type { Chapter } from './chapters';
import { parseChapters } from './chapters';
import { TICKS_PER_MS } from '@/lib/format';

import { previewCache } from '../performance/preview-cache';

interface Sheet {
  Width?: number;
  Height?: number;
  TileWidth?: number;
  TileHeight?: number;
  ThumbnailCount?: number;
  Interval?: number;
}

/** The server's chapters for a title, as the player lists them. */
export function serverChapters(item: BaseItemDto): Chapter[] {
  return parseChapters(
    (item.Chapters ?? []).map((c) => ({
      title: c.Name ?? undefined,
      startMs: (c.StartPositionTicks ?? 0) / TICKS_PER_MS,
    }))
  );
}

/**
 * Seek bar pictures from the server's trickplay sheets for the version, the
 * narrowest at least 320 pixels wide; null where it has none.
 */
export function trickplayFeed(
  client: JellyfinClient,
  item: BaseItemDto,
  source: SourceInfo,
  constrained?: () => boolean
) {
  const widths = (
    item.Trickplay as Record<string, Record<string, Sheet>> | null | undefined
  )?.[source.Id ?? ''];
  const sheets = Object.values(widths ?? {}).sort(
    (a, b) => (a.Width ?? 0) - (b.Width ?? 0)
  );
  const sheet = sheets.find((s) => (s.Width ?? 0) >= 320) ?? sheets.at(-1);
  const {
    Width: width = 0,
    Height: height = 0,
    TileWidth: across = 0,
    TileHeight: down = 0,
    ThumbnailCount: count = 0,
    Interval: interval = 0,
  } = sheet ?? {};
  if (!width || !height || !across || !down || !count || !interval) return null;
  const perSheet = across * down;

  return (onThumbnail: (thumbnail: Thumbnail | null) => void) => {
    const images = new Map<number, Promise<ImageBitmap>>();
    const pictures = new Map<number, string>();
    let stopped = false;
    let wanted = -1;
    let generation = 0;
    const urlFor = (at: number) => client.url(
      `/Videos/${item.Id}/Trickplay/${width}/${at}.jpg`,
      { MediaSourceId: source.Id, ApiKey: client.token }
    );
    const bounded = constrained
      ? previewCache(urlFor, width * across, height * down, constrained)
      : undefined;
    const image = (index: number) => {
      const at = Math.floor(index / perSheet);
      if (bounded) return bounded.read(at);
      let loading = images.get(at);
      if (!loading) {
        loading = fetch(urlFor(at))
          .then((res) => {
            if (!res.ok) throw new Error(String(res.status));
            return res.blob();
          })
          .then((blob) => createImageBitmap(blob));
        images.set(at, loading);
      }
      return loading;
    };
    const picture = async (index: number): Promise<string> => {
      const made = pictures.get(index);
      if (made) return made;
      const sheet = await image(index);
      if (stopped || wanted !== index) throw new Error('superseded');
      const at = index % perSheet;
      const w = sheet.width / across;
      const h = sheet.height / down;
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(w));
      canvas.height = Math.max(1, Math.round(h));
      canvas
        .getContext('2d')
        ?.drawImage(
          sheet,
          (at % across) * w,
          Math.floor(at / across) * h,
          w,
          h,
          0,
          0,
          canvas.width,
          canvas.height
        );
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/jpeg', 0.85)
      );
      if (!blob || stopped || wanted !== index) throw new Error('no picture');
      // The existing thumbnail feed owns the current preview and a small row.
      // A self-contained JPEG expires with those references, without URL leases.
      if (bounded) return new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
      });
      const cached = pictures.get(index);
      if (cached) return cached;
      const src = URL.createObjectURL(blob);
      pictures.set(index, src);
      return src;
    };
    return {
      want(ms: number, showingMs?: number) {
        const index = Math.min(
          count - 1,
          Math.max(0, Math.floor(ms / interval))
        );
        const positionMs = index * interval;
        const request = ++generation;
        wanted = index;
        if (positionMs === showingMs) return;
        picture(index).then(
          (src) => {
            if (!stopped && request === generation) onThumbnail({ positionMs, src });
          },
          () => {
            if (!stopped && request === generation) onThumbnail(null);
          }
        );
      },
      prepare() {
        if (bounded && wanted !== -1) return;
        void image(0).catch(() => {});
      },
      stop() {
        stopped = true;
        bounded?.stop();
        for (const src of pictures.values()) URL.revokeObjectURL(src);
        pictures.clear();
        for (const loading of images.values())
          void loading.then(
            (bitmap) => bitmap.close(),
            () => {}
          );
        images.clear();
      },
    };
  };
}
