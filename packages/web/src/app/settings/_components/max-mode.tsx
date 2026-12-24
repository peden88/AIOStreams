import React from 'react';

/** True only inside AIOS Max's Simple settings view. Other apps are unchanged. */
export const MaxSimpleMode = React.createContext(false);

/** Render no element in Simple mode: hidden controls cannot receive focus or
 * appear in settings search. Never changes the setting's stored value. */
export function MaxAdvancedOnly({ children }: { children: React.ReactNode }) {
  return React.useContext(MaxSimpleMode) ? null : <>{children}</>;
}
