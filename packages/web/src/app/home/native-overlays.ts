// Portals are siblings of the app root. Ignore mutations in the hero and
// virtualised rows, which can run every frame during navigation.
const overlay = '[role="menu"],[role="dialog"],[role="alertdialog"],[aria-modal="true"],[data-ui="dialog"],[role="listbox"][data-state="open"]';

export function nativeOverlayOpen() {
  return !!document.querySelector(overlay);
}

/** Keep the same native dialog across menus and their follow-up sheets.
 * Give a replacement portal time to mount before returning window focus. */
export function watchNativeOverlays(initial: boolean, change: (open: boolean) => void, delay = 100) {
  let covered = initial;
  let timer: ReturnType<typeof setTimeout> | undefined;
  function check() {
    if (nativeOverlayOpen()) {
      clearTimeout(timer);
      timer = undefined;
      if (!covered) {
        covered = true;
        change(true);
      }
    } else if (covered && timer === undefined && !document.hidden) {
      timer = setTimeout(() => {
        timer = undefined;
        if (document.hidden || nativeOverlayOpen()) return;
        covered = false;
        change(false);
      }, delay);
    }
  }
  const observer = new MutationObserver(records => {
    if (records.some(record => record.target === document.body ||
        !(record.target instanceof Element && record.target.closest('#root')))) check();
  });
  observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-state'] });
  document.addEventListener('visibilitychange', check);
  check();
  return () => {
    observer.disconnect();
    clearTimeout(timer);
    document.removeEventListener('visibilitychange', check);
  };
}
