import React from 'react';
import { t } from '@lingui/core/macro';
import { LoadingOverlay } from '@aiostreams/ui/loading-spinner';

/** The same 28px ring for the title cover and foreground loading states. */
export function LoadingRing(props: React.ComponentPropsWithoutRef<'span'>) {
  return (
    <span
      {...props}
      aria-hidden="true"
      className="h-7 w-7 flex-none animate-spin rounded-full border-[3px] border-white/30 border-t-white drop-shadow-md"
    />
  );
}

/** Match the bottom-left TV episode cover, without blocking focus or input. */
export function FloatingLoadingSpinner({ name }: { name: string }) {
  return (
    <div
      data-ui={name}
      role="status"
      aria-label={t`Loading`}
      className="pointer-events-none fixed z-30 flex"
      style={{
        left: 'max(56px, calc(env(safe-area-inset-left) + 16px))',
        bottom: 'max(72px, calc(env(safe-area-inset-bottom) + 16px))',
      }}
    >
      <LoadingRing />
    </div>
  );
}

export function AppLoadingOverlay() {
  return (
    <LoadingOverlay showSpinner={false}>
      <FloatingLoadingSpinner name="app-loading-spinner" />
    </LoadingOverlay>
  );
}
