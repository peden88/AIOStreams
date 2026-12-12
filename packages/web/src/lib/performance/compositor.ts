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
  if (!pending.length) return;
  // Promote cards which became focused after their artwork was queued.
  const urgent = pending.filter(job => job.priority());
  const ordinary = pending.filter(job => !urgent.includes(job));
  const budget = Math.max(1, Math.min(...pending.map(job => job.budget)));
  const batch = [...urgent, ...ordinary.slice(0, Math.max(0, budget - urgent.length))];
  for (const job of batch) {
    if (artwork.delete(job)) job.work();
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
