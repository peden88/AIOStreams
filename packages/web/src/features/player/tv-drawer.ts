import React from 'react';
import { flushSync } from 'react-dom';
import { currentHost } from '@/lib/hosts';
import { onAction } from '@/lib/input/dispatch';
import { topOverlay } from '@/lib/input/focus';
import type { PlayerMenu } from '@/lib/input/player-buttons';
import { beginPlayerInput, commitPlayerInput } from '@/lib/performance/player-input';
import { useLatest } from '@/hooks/use-latest';

/** Only the top player sheet owns remote Back. Nested menus keep their own Back. */
export function useTvDrawer(name: PlayerMenu, open: boolean, close: () => void) {
  const latest = useLatest(close);
  React.useLayoutEffect(() => {
    if (!open || !document.documentElement.hasAttribute('data-tv-player')) return;
    const opener = document.activeElement;
    const stop = onAction('back', () => {
      beginPlayerInput('close');
      flushSync(() => latest.current());
      // Radix also restores focus later. Resume remote input in this turn if
      // the opener survived and no other panel took over.
      if (opener instanceof HTMLElement && opener.isConnected &&
          opener.matches('[data-ui=player-button]') && !topOverlay()) {
        opener.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
      }
      commitPlayerInput('close');
      return true;
    }, { overlay: '.UI-Drawer__content[data-name="' + name + '"]' });
    return stop;
  }, [name, open, latest]);
}

// Mount a lightweight panel first. Both callbacks are cancelled on dismissal,
// including when the same show is reopened before the first frame.
export function useDrawerBody(open: boolean) {
  const [ready, setReady] = React.useState(false);
  const host = currentHost();
  const defer = host.name === 'android-app' && !!host.tv;
  React.useLayoutEffect(() => {
    if (!defer || !open) {
      setReady(false);
      return;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const frame = requestAnimationFrame(() => {
      timer = setTimeout(() => setReady(true), 0);
    });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, [defer, open]);
  return !defer || ready;
}
