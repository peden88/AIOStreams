/** Keep low-priority work out of overlapping compositor scroll animations. */
let movingUntil = 0;
export const noteCatalogMotion = (duration: number) => {
  movingUntil = Math.max(movingUntil, performance.now() + duration);
};
export const catalogMoving = () => performance.now() < movingUntil;

/** A continuous held key must not retain offscreen rows without a bound. */
export function afterCatalogMotion(work: () => void, maxWait = 750) {
  const deadline = performance.now() + maxWait;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const check = () => {
    const now = performance.now();
    const wait = Math.min(movingUntil, deadline) - now;
    if (wait <= 0) work();
    else timer = setTimeout(check, wait);
  };
  check();
  return () => clearTimeout(timer);
}

interface Artwork {
  work(): void;
  priority(): boolean;
  budget: number;
}
const artwork = new Set<Artwork>();
let frame = 0;
function flush() {
  frame = 0;
  const pending = [...artwork];
  const budget = Math.min(...pending.map((job) => job.budget));
  let count = 0;
  for (const job of pending) {
    if (!job.priority() && count >= budget) continue;
    artwork.delete(job);
    count++;
    job.work();
  }
  if (artwork.size) frame = requestAnimationFrame(flush);
}

/** Publish resolved images in small bursts, with the focused card first. */
export function paceArtwork(work: () => void, priority: () => boolean, budget: number) {
  if (priority()) { work(); return () => {}; }
  const job = { work, priority, budget };
  artwork.add(job);
  if (!frame) frame = requestAnimationFrame(flush);
  return () => {
    artwork.delete(job);
    if (!artwork.size && frame) {
      cancelAnimationFrame(frame);
      frame = 0;
    }
  };
}
