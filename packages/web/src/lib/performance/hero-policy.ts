/** A held D-pad key should not start a new artwork fetch at every repeat. */
export function heroDelay(now: number, previous: number, standard: number) {
  return now - previous < 250 ? standard : 140;
}

/** Preserve the decoded element by key. Unmounting obsolete candidates also
 * lets the shared image cache abort a lookup once its last user leaves. */
export function heroSources(shown: string | undefined, current: string) {
  return shown && shown !== current ? [shown, current] : [current];
}
