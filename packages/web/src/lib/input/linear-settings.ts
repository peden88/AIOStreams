/** Move in visual form order without depending on control size or position. */
export function nextLinearControl<T>(
  controls: readonly T[],
  from: T,
  direction: 'up' | 'down',
  enabled: (control: T) => boolean
): T | null {
  const at = controls.indexOf(from);
  if (at < 0) return null;
  const step = direction === 'down' ? 1 : -1;
  for (let i = at + step; i >= 0 && i < controls.length; i += step) {
    if (enabled(controls[i])) return controls[i];
  }
  return null;
}
