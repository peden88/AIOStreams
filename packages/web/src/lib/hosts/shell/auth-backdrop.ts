import { appBridge, appRenderer } from './bridge';

// Auth screens can overlap during navigation. Keep the opaque Android backing
// until the last screen leaves, without changing the player's transparent page.
let mounted = 0;

export function mountAuthBackdrop(): (() => void) | undefined {
  const bridge = appBridge();
  if (bridge?.platform !== 'android' || !appRenderer().active) return;
  if (++mounted === 1) {
    document.documentElement.setAttribute('data-auth-screen', '');
    bridge.send({ type: 'auth-backdrop', shown: true });
  }
  let live = true;
  return () => {
    if (!live) return;
    live = false;
    if (--mounted === 0) {
      document.documentElement.removeAttribute('data-auth-screen');
      bridge.send({ type: 'auth-backdrop', shown: false });
    }
  };
}
