/** Warm the frame during a hold, then paint it before dispatching the real
 * context menu. Keep the dialog interactive if capture or decode fails. */
export function menuBackdrop(cover: (open: boolean) => void) {
  let phase: 'idle' | 'loading' | 'decoded' | 'painting' | 'ready' | 'failed' = 'idle';
  let visible = false;
  let image: HTMLImageElement | undefined;
  let show: (() => void) | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let paint = 0;
  let restoring = false;

  function dispose() {
    clearTimeout(timer);
    if (paint) cancelAnimationFrame(paint);
    paint = 0;
    phase = 'idle';
    visible = false;
    restoring = false;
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
    if (paint) cancelAnimationFrame(paint);
    paint = 0;
    image?.remove();
    image?.removeAttribute('src');
    image = undefined;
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
      // A stalled capture must not delay input indefinitely or pop in
      // behind an already visible menu. Discard late decode/copy results.
      timer = setTimeout(failed, 300);
      if (phase === 'decoded' && image) mount(image);
    },
    overlay(open: boolean) {
      if (!open) {
        if (visible && phase === 'ready' && image) {
          // Android restores its window asynchronously. Leave the already
          // painted still below it until the native surface is drawn again.
          visible = false;
          restoring = true;
          clearTimeout(timer);
          timer = setTimeout(dispose, 500);
        } else dispose();
      } else {
        if (restoring) dispose();
        clearTimeout(timer);
        visible = true;
        show = undefined;
      }
      cover(open);
    },
    restored() {
      if (restoring) dispose();
    },
    dispose,
  };
}
