/** Retain native shelves under the standard item menu and any follow-up
 * picker. A slow or failed capture must never trap input in the TV dialog. */
export function menuBackdrop(cover: (open: boolean) => void) {
  let pending = false;
  let visible = false;
  let requested = false;
  let decoded = false;
  let image: HTMLImageElement | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let paint = 0;

  function reveal() {
    clearTimeout(timer);
    pending = false;
    if (visible) cover(true);
  }

  function dispose() {
    clearTimeout(timer);
    if (paint) cancelAnimationFrame(paint);
    paint = 0;
    pending = visible = requested = decoded = false;
    image?.remove();
    image?.removeAttribute('src');
    image = undefined;
  }

  function mount(still: HTMLImageElement) {
    // The menu and dialogs are body portals. Keep this decorative layer
    // inside the app, below the portals, independent of scrolling rows.
    const root = document.getElementById('root');
    if (!root || document.hidden) { if (pending) reveal(); return; }
    root.append(still);
    if (!pending) return;
    paint = requestAnimationFrame(() => {
      paint = requestAnimationFrame(() => {
        paint = 0;
        if (pending && image === still) reveal();
      });
    });
  }

  return {
    prepare() {
      if (visible) return;
      dispose();
      pending = requested = true;
      // A stale card may be rejected before the standard menu mounts.
      timer = setTimeout(dispose, 1500);
    },
    frame(data: string) {
      if (!requested || image) return;
      if (!data || data.length > 524288) { if (pending) reveal(); return; }
      const still = new Image();
      image = still;
      still.alt = '';
      still.setAttribute('aria-hidden', 'true');
      Object.assign(still.style, {
        position:'fixed', inset:'0', width:'100vw', height:'100dvh',
        maxWidth:'none', pointerEvents:'none', background:'rgba(0,0,0,.42)',
        opacity:'.72', willChange:'opacity', zIndex:'10',
      });
      still.src = 'data:image/webp;base64,' + data;
      void still.decode().then(() => {
        if (image !== still || !requested) return;
        decoded = true;
        if (visible) mount(still);
      }, () => { if (image === still && pending) reveal(); });
    },
    overlay(open: boolean) {
      if (!open) {
        dispose();
        cover(false);
        return;
      }
      visible = true;
      clearTimeout(timer);
      if (!pending) { cover(true); return; }
      timer = setTimeout(reveal, 140);
      if (decoded && image) mount(image);
    },
    dispose,
  };
}
