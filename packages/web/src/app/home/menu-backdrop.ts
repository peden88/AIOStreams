/** Warm the frame during a hold, then paint it before dispatching the real
 * context menu. Keep the dialog interactive if capture or decode fails. */
export function menuBackdrop(cover: (open: boolean) => void) {
  let phase: 'idle' | 'loading' | 'decoded' | 'painting' | 'ready' | 'failed' = 'idle';
  let visible = false;
  let image: HTMLImageElement | undefined;
  let show: (() => void) | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let paint = 0;

  function dispose() {
    clearTimeout(timer);
    if (paint) cancelAnimationFrame(paint);
    paint = 0;
    phase = 'idle';
    visible = false;
    show = undefined;
    image?.remove();
    image?.removeAttribute('src');
    image = undefined;
  }

  function dispatch() {
    if (!show) return;
    clearTimeout(timer);
    const open = show;
    show = undefined;
    // A row refresh may have removed the target during decoding.
    timer = setTimeout(dispose, 1500);
    open();
  }

  function failed() {
    phase = 'failed';
    dispatch();
  }

  function mount(still: HTMLImageElement) {
    // Menus and dialogs are body portals. Keep the still inside the app.
    const root = document.getElementById('root');
    if (!root || document.hidden) { failed(); return; }
    root.append(still);
    phase = 'painting';
    // The first callback runs before paint. Leave one full frame between
    // inserting the image and opening the menu in the WebView.
    paint = requestAnimationFrame(() => {
      paint = requestAnimationFrame(() => {
        paint = 0;
        if (image !== still) return;
        phase = 'ready';
        dispatch();
      });
    });
  }

  return {
    prepare() {
      if (visible) return;
      dispose();
      phase = 'loading';
      timer = setTimeout(dispose, 2000);
    },
    frame(data: string) {
      if (phase !== 'loading' || image) return;
      if (!data || data.length > 524288) { failed(); return; }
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
        if (image !== still) return;
        phase = 'decoded';
        if (show || visible) mount(still);
      }, () => { if (image === still) failed(); });
    },
    open(callback: () => void) {
      if (visible || show) return;
      show = callback;
      clearTimeout(timer);
      if (phase === 'idle' || phase === 'failed' || phase === 'ready') {
        dispatch();
        return;
      }
      // Only a stalled capture uses this escape hatch. A late frame may
      // still fill in behind the menu until the user dismisses it.
      timer = setTimeout(dispatch, 300);
      if (phase === 'decoded' && image) mount(image);
    },
    overlay(open: boolean) {
      if (!open) dispose();
      else {
        clearTimeout(timer);
        visible = true;
        show = undefined;
        if (phase === 'decoded' && image) mount(image);
      }
      cover(open);
    },
    dispose,
  };
}
