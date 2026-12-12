/** A server lineup is optional for the local IPTV guide. */
export const showLiveNavigation = (
  placement: 'home' | 'nav' | 'off',
  embedded: boolean,
  server: boolean
) => placement !== 'off' && (embedded || server);

export const shouldOpenTiviate = (
  embedded: boolean,
  server: boolean,
  preferNative: boolean
) => embedded && (preferNative || !server);
