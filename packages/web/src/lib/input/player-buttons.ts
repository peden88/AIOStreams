/** Player controls can be reordered, wrapped or stacked by the user's theme. */
type Box = Pick<DOMRect, 'top' | 'bottom' | 'left' | 'right'>;
type Direction = 'up' | 'down' | 'left' | 'right';

export function nextPlayerButton<T>(
  buttons: Iterable<T>, from: T, direction: Direction,
  bounds: (button: T) => Box, enabled: (button: T, box: Box) => boolean
): T | null {
  const vertical = direction === 'up' || direction === 'down';
  const forward = direction === 'down' || direction === 'right';
  const axis = vertical ? 'top' : 'left';
  const end = vertical ? 'bottom' : 'right';
  const cross = vertical ? 'left' : 'top';
  const other = vertical ? 'right' : 'bottom';
  const origin = bounds(from);
  let best: T | null = null;
  let score = Infinity;
  for (const button of buttons) {
    if (button === from) continue;
    const box = bounds(button);
    if (box.right <= box.left || box.bottom <= box.top) continue;
    // Only take unambiguous neighbours. Let spatial navigation reach the
    // timeline, other control groups and the rest of the screen at an edge.
    const overlap = Math.min(origin[other], box[other]) - Math.max(origin[cross], box[cross]);
    if (overlap <= 0) continue;
    const gap = forward ? box[axis] - origin[end] : origin[axis] - box[end];
    if (gap < -1) continue;
    const offset = Math.abs(box[cross] + box[other] - origin[cross] - origin[other]) / 2;
    const cost = Math.max(0, gap) + offset;
    if (cost >= score || !enabled(button, box)) continue;
    score = cost;
    best = button;
  }
  return best;
}

export const playerMenus = ['audio-subtitles', 'chapters', 'episodes', 'versions'] as const;
export type PlayerMenu = typeof playerMenus[number];

export function isPlayerMenu(name: string | undefined): name is PlayerMenu {
  return playerMenus.some(menu => menu === name);
}

/** Only standard OK on a drawer opener. Preserve user-defined shortcuts. */
export function selectOnPress(name: string | undefined, tap: readonly string[], hold: readonly string[]) {
  return isPlayerMenu(name) && tap.includes('player.controls') &&
    tap.every(id => id === 'player.controls' || id === 'nav.select') &&
    hold.every(id => id === 'player.speedUp' || id === 'nav.menu');
}

/** Own one physical Select press across the focus change into the sheet. */
export function menuPressGuard() {
  let pressed: string | null = null;
  return {
    begin(key: string) { pressed = key; },
    repeat(key: string, repeated: boolean) {
      if (key !== pressed) return false;
      if (repeated) return true;
      pressed = null;
      return false;
    },
    release(key: string) {
      if (key !== pressed) return false;
      pressed = null;
      return true;
    },
    reset() { pressed = null; },
  };
}
