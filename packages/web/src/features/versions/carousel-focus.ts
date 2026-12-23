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

// The classic TV picker has the same tablist alignment restriction as the
// carousel. Keep its explicit transitions local: regular list scrolling and
// sideways filter navigation still use the normal spatial engine.
const classicControl = '[data-ui=versions-action], [data-ui=version-carousel-toggle], [data-version-picker-close]';
const classicGroup = '[data-ui=versions-start], [data-ui=versions-quick]';
const listEntry = '[data-ui=version-play], [data-ui=version-notice-text], button';

export function classicVersionRowTarget<T>(
  rows: T[][], from: T, direction: 'up' | 'down',
  choose: (row: T[]) => T | null,
): T | null {
  const at = rows.findIndex(row => row.includes(from));
  if (at < 0) return null;
  const step = direction === 'up' ? -1 : 1;
  for (let i = at + step; i >= 0 && i < rows.length; i += step) {
    if (rows[i].length) return choose(rows[i]);
  }
  return null;
}

export function moveClassicVersionFocus(
  list: HTMLElement | null,
  from: Element | null,
  direction: Direction,
  focus: (el: HTMLElement) => void,
): boolean {
  const drawer = list?.closest('[role=dialog][data-name=versions][data-state=open]');
  if (!list || !drawer || drawer.hasAttribute('data-version-carousel') ||
      !(from instanceof HTMLElement) || from.closest('[role=dialog]') !== drawer) return false;

  const visible = (root: Element, selector: string) =>
    [...root.querySelectorAll<HTMLElement>(selector)].filter(available);
  const controls = visible(drawer, classicControl);
  if (direction === 'left' || direction === 'right') {
    const at = controls.indexOf(from);
    if (at < 0) return false;
    const forward = (direction === 'right') !== (getComputedStyle(drawer).direction === 'rtl');
    const target = controls[at + (forward ? 1 : -1)];
    if (target) focus(target);
    return true;
  }

  // The modal puts resume above the filters; the compact drawer puts it below.
  // Read DOM order rather than assuming either layout, and omit empty rows.
  const groups = [...drawer.querySelectorAll<HTMLElement>(classicGroup)]
    .map(group => visible(group, group.matches('[data-ui=versions-quick]') ? quickFilter : 'button'));
  const rows = [controls, ...groups];

  // Do not scan or measure the full virtualised list on every arrow press.
  // Only the first available row participates in the header boundary.
  let first: HTMLElement[] = [];
  for (const child of list.children) {
    first = visible(child, listEntry);
    if (first.length) break;
  }
  rows.push(first);
  if (first.includes(from) && direction === 'down') return false;

  const target = classicVersionRowTarget(rows, from, direction, row => {
    if (row === first) return row.find(el => el.matches('[data-ui=version-play]')) ?? row[0] ?? null;
    if (row.some(el => el.matches(quickFilter))) {
      return row.find(el => el.matches('[aria-selected=true]')) ?? row[0] ?? null;
    }
    return nearestControl(row, from);
  });
  if (!target) return false;
  focus(target);
  return true;
}
