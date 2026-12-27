/** At most one fetch/decode at a time. Keep up to two sheets within the byte
 * budget. A late decode must never repopulate a stopped or superseded feed. */
export function previewCache(url: (sheet: number) => string, width: number, height: number,
  constrained: () => boolean) {
  const sheets = new Map<number, ImageBitmap>();
  let bytes = 0;
  let closed = false;
  let pending: { index: number; abort: AbortController; ready: Promise<ImageBitmap> } | undefined;
  const size = (bitmap: ImageBitmap) => bitmap.width * bitmap.height * 4;
  function trim(limit: number, count: number) {
    for (const [key, bitmap] of sheets) {
      if (bytes <= limit && sheets.size <= count) break;
      sheets.delete(key);
      bytes -= size(bitmap);
      bitmap.close();
    }
  }
  function read(index: number): Promise<ImageBitmap> {
    if (closed) return Promise.reject(new Error('closed'));
    if (pending?.index === index && !pending.abort.signal.aborted) return pending.ready;
    const prior = pending;
    prior?.abort.abort();
    const low = constrained();
    const limit = (low ? 6 : 32) * 1024 ** 2;
    const hit = sheets.get(index);
    if (hit && size(hit) <= limit) {
      sheets.delete(index);
      sheets.set(index, hit);
      trim(limit, low ? 1 : 2);
      return Promise.resolve(hit);
    }
    const abort = new AbortController();
    const signal = abort.signal;
    const scale = Math.min(low ? 0.5 : 1, Math.sqrt(limit / (4 * width * height)));
    const resizeWidth = Math.max(1, Math.floor(width * scale));
    const resizeHeight = Math.max(1, Math.floor(height * scale));
    const ready = (async () => {
      if (prior) await prior.ready.catch(() => {});
      if (signal.aborted) throw new Error('superseded');
      trim(limit - resizeWidth * resizeHeight * 4, low ? 0 : 1);
      const response = await fetch(url(index), { signal });
      if (!response.ok) throw new Error(String(response.status));
      const blob = await response.blob();
      if (signal.aborted) throw new Error('superseded');
      const bitmap = await createImageBitmap(blob, { resizeWidth, resizeHeight });
      if (signal.aborted || size(bitmap) > limit) {
        bitmap.close();
        throw new Error('discarded');
      }
      trim(limit - size(bitmap), 1);
      sheets.set(index, bitmap);
      bytes += size(bitmap);
      return bitmap;
    })().finally(() => {
      if (pending?.abort === abort) pending = undefined;
    });
    pending = { index, abort, ready };
    return ready;
  }
  return {
    read,
    stop() {
      closed = true;
      pending?.abort.abort();
      trim(0, 0);
    },
  };
}
