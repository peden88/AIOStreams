import type { Direction } from './focus';

/** Data refreshes can change card content without changing navigation order. */
export function rowOrderChanged<T>(before: readonly T[], after: readonly T[]): boolean {
  return before.length !== after.length || before.some((key, index) => key !== after[index]);
}

/** A reverse move is only useful while its source and target keep their places. */
export function forgetRowMove<T>(
  move: { from: T; to: T; dir: Direction } | null,
  contains: (el: T) => boolean
) {
  return move && (contains(move.from) || contains(move.to)) ? null : move;
}

/** Draw the retained title's neighbours even before the scroll window catches up. */
export function nearRetainedCard(index: number, retained: number, margin: number): boolean {
  return retained >= 0 && Math.abs(index - retained) <= margin;
}
