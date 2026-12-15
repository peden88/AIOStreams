/** Pure decisions shared by the Hybrid Home lifecycle and its idle warmup. */
export function nativeHomeEligible(tv: boolean, hybrid: boolean, playback: boolean, failed: boolean) {
  return tv && hybrid && !playback && !failed;
}

export function canResumeNativeHome(guideOpen: boolean, hidden: boolean, overlay: boolean) {
  return !guideOpen && !hidden && !overlay;
}

export interface NativeSnapshotState {
  fetching: boolean;
  pages: number;
  updatedAt: number;
  invalidated: boolean;
  refreshAt: number;
}

/** Never replace an expanded row during speculative work. A stale snapshot
 * is displayed immediately and refreshed when the row gets foreground focus. */
export function shouldWarmNativeSnapshot(state: NativeSnapshotState) {
  if (state.fetching || state.pages > 1) return false;
  return state.pages === 0 || state.invalidated || state.refreshAt > state.updatedAt;
}
