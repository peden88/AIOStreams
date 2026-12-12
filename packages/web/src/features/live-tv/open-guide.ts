import React from 'react';
import { t } from '@lingui/core/macro';
import { toast } from 'sonner';
import { appBridge } from '@/lib/hosts/shell/bridge';
import { navigate, to } from '@/lib/paths';
import { closePlayback } from '@/lib/playback/session';
import { settings } from '@/lib/settings';
import { shouldOpenTiviate } from './guide-policy';

/** Stay on the current route so finishing the Android activity restores focus. */
export function openLiveGuide(
  server: boolean,
  preferNative = settings.interface.nativeLiveGuide.read()
) {
  const bridge = appBridge();
  if (bridge && shouldOpenTiviate(!!bridge.tiviate, server, preferNative)) {
    closePlayback();
    bridge.send({ type: 'tiviate-open' });
    return;
  }
  navigate(to.live());
}

export function useGuideFallback() {
  React.useEffect(() => {
    const bridge = appBridge();
    if (!bridge?.tiviate) return;
    return bridge.subscribe((message) => {
      if (message.type !== 'tiviate-unavailable') return;
      toast.error(t`Tiviate could not open. Opening the AIOStreams guide.`);
      navigate(to.live());
    });
  }, []);
}

/** Replace the launch route before opening, so returning cannot relaunch it. */
export function StartTiviate() {
  const launched = React.useRef(false);
  React.useEffect(() => {
    if (launched.current) return;
    launched.current = true;
    if (!appBridge()?.tiviate) {
      navigate(to.live(), { replace: true });
      return;
    }
    navigate(to.home, { replace: true });
    openLiveGuide(false);
  }, []);
  return null;
}
