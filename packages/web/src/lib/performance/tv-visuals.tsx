import React from 'react';
import { currentHost } from '@/lib/hosts';
import { tvLayout } from '@/lib/device';
import { settings, useSetting } from '@/lib/settings';
import { setStaticBackground } from '@/lib/artwork/background';

export function supportsTvVisuals() {
  const host = currentHost();
  return host.name === 'android-app' && !!host.tv && tvLayout();
}

// One setting subscription per option, independent of the number of cards.
export const StaticPosters = React.createContext(false);
export const StaticBackground = React.createContext(false);
export const LeanBackdrops = React.createContext(false);
export const AdaptiveFollow = React.createContext(false);

export function TvVisuals({ children }: { children: React.ReactNode }) {
  if (!supportsTvVisuals()) return <>{children}</>;
  return <TvOptions>{children}</TvOptions>;
}

function TvOptions({ children }: { children: React.ReactNode }) {
  const options = settings.performance;
  const [background] = useSetting(options.staticBackground);
  const [posters] = useSetting(options.staticPosters);
  const [blur] = useSetting(options.skipMenuBlur);
  const [motion] = useSetting(options.reduceTransitions);
  const [lean] = useSetting(options.leanBackdrops);
  const [adaptive] = useSetting(options.adaptiveHero);

  React.useLayoutEffect(() => {
    setStaticBackground(background);
  }, [background]);
  React.useLayoutEffect(() => {
    const root = document.documentElement;
    root.toggleAttribute('data-tv-no-blur', blur);
    root.toggleAttribute('data-tv-less-motion', motion);
    return () => {
      root.removeAttribute('data-tv-no-blur');
      root.removeAttribute('data-tv-less-motion');
    };
  }, [blur, motion]);

  return (
    <StaticBackground.Provider value={background}>
      <StaticPosters.Provider value={posters}>
        <LeanBackdrops.Provider value={lean}>
          <AdaptiveFollow.Provider value={adaptive}>{children}</AdaptiveFollow.Provider>
        </LeanBackdrops.Provider>
      </StaticPosters.Provider>
    </StaticBackground.Provider>
  );
}
