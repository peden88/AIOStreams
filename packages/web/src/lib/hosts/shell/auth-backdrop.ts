import { appBridge, appRenderer } from './bridge';

// The native renderer lays the page out above the keyboard but draws into a
// full-window translucent surface. Cover the rest of that surface during auth,
// where neither the player nor its last frame should ever be visible.
let screens = 0;

export function mountAuthBackdrop(): (() => void) | undefined {
  const bridge = appBridge();
  if (bridge?.platform !== 'android' || !appRenderer().active) return;

  const root = document.documentElement;
  if (screens++ === 0) {
    root.setAttribute('data-auth-screen', '');
    bridge.send({ type: 'auth-backdrop', shown: true });
  }
  let mounted = true;
  return () => {
    if (!mounted) return;
    mounted = false;
    // Auth screens can overlap during an animated handoff.
    if (--screens === 0) {
      root.removeAttribute('data-auth-screen');
      bridge.send({ type: 'auth-backdrop', shown: false });
    }
  };
}
