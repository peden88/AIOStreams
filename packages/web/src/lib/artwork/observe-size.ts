/** A single observer batches simultaneous poster mounts and size changes. */
const callbacks = new WeakMap<Element, (entry: ResizeObserverEntry) => void>();
let observer: ResizeObserver | undefined;
let devicePixels = true;

export function observeArtworkSize(el: Element, update: (entry: ResizeObserverEntry) => void) {
  const shared = observer ??= new ResizeObserver(entries => {
    for (const entry of entries) callbacks.get(entry.target)?.(entry);
  });
  callbacks.set(el, update);
  if (devicePixels) {
    try {
      shared.observe(el, { box: 'device-pixel-content-box' });
    } catch {
      devicePixels = false;
    }
  }
  if (!devicePixels) shared.observe(el);
  return () => {
    if (callbacks.get(el) !== update) return;
    callbacks.delete(el);
    shared.unobserve(el);
  };
}
