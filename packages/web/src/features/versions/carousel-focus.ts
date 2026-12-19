type Direction = 'up' | 'down' | 'left' | 'right';

const toolbar = '[data-version-carousel-toolbar]';
const control = `${toolbar} button, [data-version-carousel-close]`;
const quickFilter = '[data-ui=versions-quick-filter]';
const version = '[data-carousel-index]';

function available(el: HTMLElement): boolean {
  if (el.matches(':disabled, [aria-disabled=true]') ||
      el.closest('[hidden], [inert], [aria-hidden=true], [data-nav=skip]')) return false;
  const { width, height } = el.getBoundingClientRect();
  const style = getComputedStyle(el);
  return !!width && !!height && style.visibility === 'visible' && style.pointerEvents !== 'none';
}

function nearestControl(controls: HTMLElement[], from: HTMLElement) {
  const bounds = from.getBoundingClientRect();
  const x = (bounds.left + bounds.right) / 2;
  return controls.reduce<{ el: HTMLElement; distance: number } | null>((best, el) => {
    const rect = el.getBoundingClientRect();
    const distance = Math.abs((rect.left + rect.right) / 2 - x);
    return !best || distance < best.distance ? { el, distance } : best;
  }, null)?.el ?? null;
}

/** The Quick Filters tablist only leaves vertically for aligned targets in
 * normal spatial navigation. This drawer has left-aligned filters but
 * right-aligned actions, so give its three rows explicit navigation paths. */
export function moveVersionCarouselFocus(
  list: HTMLElement | null,
  from: Element | null,
  direction: Direction,
  focus: (el: HTMLElement) => void,
): boolean {
  const drawer = list?.closest('[role=dialog][data-version-carousel][data-state=open]');
  if (!drawer || !from || from.closest('[role=dialog]') !== drawer) return false;

  let target: HTMLElement | null = null;
  const fromToolbar = from.matches(control);
  const fromFilter = from.matches(quickFilter);
  const fromCard = !!list?.contains(from) && from.matches(version);
  const controls = () => [...drawer.querySelectorAll<HTMLElement>(control)].filter(available);
  const selected = (selector: string, preferred: string) => {
    const items = [...drawer.querySelectorAll<HTMLElement>(selector)].filter(available);
    return items.find(el => el.matches(preferred)) ?? items[0] ?? null;
  };

  if (direction === 'left' || direction === 'right') {
    if (!fromToolbar) return false;
    const buttons = controls();
    const at = buttons.findIndex(el => el === from);
    if (at < 0) return false;
    const forward = (direction === 'right') !== (getComputedStyle(drawer).direction === 'rtl');
    target = buttons[at + (forward ? 1 : -1)] ?? null;
    // Stay in the toolbar at its ends; card and filter arrows are unchanged.
    if (!target) return true;
  } else if (direction === 'up') {
    if (fromCard) target = selected(quickFilter, '[aria-selected=true]');
    if (!target && (fromFilter || fromCard) && from instanceof HTMLElement) {
      target = nearestControl(controls(), from);
    }
  } else if (fromToolbar || fromFilter) {
    if (fromToolbar) target = selected(quickFilter, '[aria-selected=true]');
    if (!target) target = selected(version, '[data-nav-start]');
  }

  if (!target) return false;
  focus(target);
  return true;
}
