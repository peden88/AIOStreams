/** Packaged Android TV uses fewer compositor layers and bounded visual lag. */
export function glidePlan(moved: number, remaining: number, repeat: boolean) {
  const cap = Math.abs(moved) * 1.25;
  return { offset: Math.max(-cap, Math.min(cap, moved + remaining)),
    duration: repeat ? 110 : 180 };
}
export function artworkFrameBudget(budget: number, moving: boolean) {
  return moving ? Math.min(1, Math.max(1, budget)) : Math.max(1, budget);
}
/** A trailer which was interrupted is eligible again; a completed one is not. */
export function trailerAfterMove(state: 'waiting' | 'playing' | 'ended') {
  return state === 'ended' ? 'ended' : 'waiting';
}
