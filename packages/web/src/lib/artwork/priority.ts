/** A nearby image in an open player overlay is foreground UI, not the
 * catalogue's speculative work. Playback must not indefinitely park it. */
export function artworkIsAhead(inSight: boolean, foreground = false): boolean {
  return !inSight && !foreground;
}
