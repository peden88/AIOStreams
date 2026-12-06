/**
 * A loading row may defer movement only inside the page that owns focus.
 * Kept pages are inert, but remain descendants of the global navigation root.
 * Do not treat aria-hidden as inert here: visible loading skeletons are
 * intentionally hidden from assistive technology.
 */
export function navigationWaitApplies(
  root: Pick<Element, 'contains'>,
  from: Pick<Element, 'closest'>,
  box: Element
): boolean {
  if (!root.contains(box) || box.closest('[inert], [hidden]')) return false;
  return from.closest('[data-page]') === box.closest('[data-page]');
}
