import { PerformanceDiagnostics } from './performance-diagnostics';
import { t } from '@lingui/core/macro';
import { Switch } from '@aiostreams/ui/switch';
import { supportsTvVisuals } from '@/lib/performance/tv-visuals';
import { Select } from '@aiostreams/ui/select';
import { phone, touchScreen, tvLayout } from '@/lib/device';
import { dateFormat } from '@/lib/format';
import { HIDDEN_LOCALES, LOCALES, localeName, systemLocale } from '@/lib/i18n';
import {
  settings,
  useSetting,
  type DesktopNavigation,
  type RailNames,
  type RailShape,
  type StartPage,
  type TopBar,
  type TabNames,
  type TimeFormat,
  type TouchNavigation,
  type TvLayout,
  type TvNavigation,
} from '@/lib/settings';
import { SettingsCard } from './_components/settings-card';
import { startPages } from '@/lib/start-page';
import { NavigationItems } from './_components/navigation-items';

function startPageName(page: StartPage): string {
  switch (page) {
    case 'home':
      return t`Home`;
    case 'discover':
      return t`Discover`;
    case 'live':
      return t`Live TV`;
    case 'favourites':
      return t`Favourites`;
    case 'calendar':
      return t`Calendar`;
    case 'activity':
      return t`Activity`;
    case 'downloads':
      return t`Downloads`;
  }
}

/** How the navigation looks, with only what this device shows. */
function NavigationCard() {
  const tv = tvLayout();
  const touch = touchScreen();
  const [touchNavigation, setTouchNavigation] = useSetting(
    settings.interface.touchNavigation
  );
  const [tvNavigation, setTvNavigation] = useSetting(
    settings.interface.tvNavigation
  );
  const [desktopNavigation, setDesktopNavigation] = useSetting(
    settings.interface.desktopNavigation
  );
  const [topBar, setTopBar] = useSetting(settings.interface.topBar);
  const [tabNames, setTabNames] = useSetting(settings.interface.tabNames);
  const [railShape, setRailShape] = useSetting(settings.interface.railShape);
  const [railNames, setRailNames] = useSetting(settings.interface.railNames);
  const [startPage, setStartPage] = useSetting(settings.interface.startPage);
  const [layout, setLayout] = useSetting(settings.interface.tvLayout);
  const rail = tv
    ? tvNavigation === 'rail'
    : touch && touchNavigation === 'rail';
  const topTabs =
    (tv ? tvNavigation : touch ? touchNavigation : desktopNavigation) === 'top';
  return (
    <SettingsCard name="navigation" title={t`Navigation`} holds="device">
      {!phone() && (
        <Select
          label={t`TV layout`}
          help={t`Larger, for reading from across the room and moving around with a remote or controller. Automatic uses it on TVs and games consoles. The app reloads to change it.`}
          options={[
            { value: 'auto', label: t`Automatic` },
            { value: 'on', label: t`On` },
            { value: 'off', label: t`Off` },
          ]}
          value={layout}
          onValueChange={(value) => {
            setLayout(value as TvLayout);
            location.reload();
          }}
        />
      )}
      <Select
        label={t`Start on`}
        help={t`The page the app opens on. A link still opens what it points to.`}
        options={startPages().map((page) => ({
          value: page,
          label: startPageName(page),
        }))}
        value={startPage}
        onValueChange={(value) => setStartPage(value as StartPage)}
      />
      {tv && (
        <Select
          label={t`Style`}
          help={t`Side rail runs down the side of the screen; Top tabs sit along the top of each page.`}
          options={[
            { value: 'rail', label: t`Side rail` },
            { value: 'top', label: t`Top tabs` },
          ]}
          value={tvNavigation}
          onValueChange={(value) => setTvNavigation(value as TvNavigation)}
        />
      )}
      {!tv && touch && (
        <Select
          label={t`On wide screens`}
          help={t`Where the navigation goes when the screen is wide enough for a sidebar, such as a tablet held sideways.`}
          options={[
            { value: 'rail', label: t`Side rail` },
            { value: 'bar', label: t`Bottom bar` },
            { value: 'top', label: t`Top tabs` },
          ]}
          value={touchNavigation}
          onValueChange={(value) =>
            setTouchNavigation(value as TouchNavigation)
          }
        />
      )}
      {!tv && !touch && (
        <Select
          label={t`On wide screens`}
          help={t`Where the navigation goes when the window is wide enough for a sidebar.`}
          options={[
            { value: 'sidebar', label: t`Sidebar` },
            { value: 'top', label: t`Top tabs` },
          ]}
          value={desktopNavigation}
          onValueChange={(value) =>
            setDesktopNavigation(value as DesktopNavigation)
          }
        />
      )}
      <NavigationItems />
      {rail && (
        <Select
          label={t`Rail`}
          help={t`Docked keeps it in a column of its own. Floating hovers it over the page, a little in from the edge. Corner button shrinks it to the current page's button in the top corner, which opens into the whole menu.`}
          options={[
            { value: 'docked', label: t`Docked` },
            { value: 'floating', label: t`Floating` },
            { value: 'corner', label: t`Corner button` },
            ...(tv ? [{ value: 'auto-hide', label: t`Auto-hide` }] : []),
          ]}
          value={!tv && railShape === 'auto-hide' ? 'docked' : railShape}
          onValueChange={(value) => setRailShape(value as RailShape)}
        />
      )}
      {rail && railShape !== 'corner' && (
        <Select
          label={t`Page names`}
          help={
            tv
              ? t`Whether the rail names each page only while you're in it, all the time, or not at all.`
              : t`Whether the rail names each page under its icon.`
          }
          options={
            tv
              ? [
                  { value: 'auto', label: t`While you're in it` },
                  { value: 'always', label: t`Always` },
                  { value: 'never', label: t`Hidden` },
                ]
              : [
                  { value: 'auto', label: t`Shown` },
                  { value: 'never', label: t`Hidden` },
                ]
          }
          value={railNames}
          onValueChange={(value) => setRailNames(value as RailNames)}
        />
      )}
      {topTabs && (
        <Select
          label={t`Top bar`}
          help={t`How the tabs sit over the page: as floating pills, on a bar across the top, or on nothing but a fade down from the top edge.`}
          options={[
            { value: 'pill', label: t`Floating pills` },
            { value: 'bar', label: t`Bar` },
            { value: 'fade', label: t`Fade` },
          ]}
          value={topBar}
          onValueChange={(value) => setTopBar(value as TopBar)}
        />
      )}
      {/* Narrow screens other than a TV always have the bottom bar. */}
      {(!tv || topTabs) && (
        <Select
          label={t`Tab names`}
          help={
            tv
              ? t`Whether the tabs name each page beside its icon.`
              : t`Whether the bar at the bottom, and tabs along the top, name each page.`
          }
          options={[
            { value: 'shown', label: t`Shown` },
            { value: 'hidden', label: t`Hidden` },
          ]}
          value={tabNames}
          onValueChange={(value) => setTabNames(value as TabNames)}
        />
      )}
    </SettingsCard>
  );
}

/** Half past seven in the evening, as `cycle` writes it. */
function sampleTime(cycle: 'h12' | 'h23'): string {
  const at = new Date();
  at.setHours(19, 30, 0, 0);
  return dateFormat({
    hour: 'numeric',
    minute: '2-digit',
    hourCycle: cycle,
  }).format(at);
}

/** The app's own language and clock, each user's. */
function LanguageCard() {
  const [timeFormat, setTimeFormat] = useSetting(settings.interface.timeFormat);
  const [language, setLanguage] = useSetting(settings.interface.language);
  const twelve = sampleTime('h12');
  const twentyFour = sampleTime('h23');
  const listed = LOCALES.filter(
    (l) => !HIDDEN_LOCALES.includes(l) || import.meta.env.DEV || l === language
  )
    .map((l) => ({ value: l, label: localeName(l) }))
    .sort((a, b) => a.label.localeCompare(b.label));
  const system = localeName(systemLocale());
  return (
    <SettingsCard name="language" title={t`Language`} holds="profile">
      <Select
        label={t`App language`}
        help={t`Titles, synopses and version names stay in the language the server sends.`}
        options={[{ value: 'auto', label: t`System (${system})` }, ...listed]}
        value={LOCALES.includes(language) ? language : 'auto'}
        onValueChange={setLanguage}
      />
      <Select
        label={t`Time format`}
        help={t`For clocks and times of day, such as the player's clock and the TV guide.`}
        options={[
          { value: 'auto', label: t`Automatic` },
          { value: '12', label: t`12-hour (${twelve})` },
          { value: '24', label: t`24-hour (${twentyFour})` },
        ]}
        value={timeFormat}
        onValueChange={(value) => setTimeFormat(value as TimeFormat)}
      />
    </SettingsCard>
  );
}

function PerformanceCard() {
  const [progressRecovery, setProgressRecovery] = useSetting(settings.performance.progressRecovery);
  const [boundTrickplay, setBoundTrickplay] = useSetting(settings.performance.boundTrickplay);
  const [gapless, setGapless] = useSetting(settings.performance.gaplessEpisodes);
  const [adaptiveNext, setAdaptiveNext] = useSetting(settings.performance.adaptiveNext);
  const [playbackMetrics, setPlaybackMetrics] = useSetting(settings.performance.playbackMetrics);
  const [cancelObsolete, setCancelObsolete] = useSetting(settings.performance.cancelObsolete);
  const [subtitlePriority, setSubtitlePriority] = useSetting(settings.performance.subtitlePriority);
  const [releasePlayback, setReleasePlayback] = useSetting(settings.performance.releasePlayback);
  const [playbackPriority, setPlaybackPriority] = useSetting(settings.performance.playbackPriority);
  const [prepareMenus, setPrepareMenus] = useSetting(settings.performance.prepareMenus);
  const [adaptiveArtwork, setAdaptiveArtwork] = useSetting(settings.performance.adaptiveArtwork);
  const [fastReturn, setFastReturn] = useSetting(settings.performance.fastReturn);
  const [fastSeasons, setFastSeasons] = useSetting(settings.performance.fastSeasons);
  const [predictDetails, setPredictDetails] = useSetting(settings.performance.predictDetails);
  const [filterIndex, setFilterIndex] = useSetting(settings.performance.filterIndex);
  const [artworkBatches, setArtworkBatches] = useSetting(settings.performance.artworkBatches);
  const [quietClock, setQuietClock] = useSetting(settings.performance.quietClock);
  const [transformTimeline, setTransformTimeline] = useSetting(settings.performance.transformTimeline);
  const [lazyVersionBadges, setLazyVersionBadges] = useSetting(settings.performance.lazyVersionBadges);
  const [hideEmptyFilters, setHideEmptyFilters] = useSetting(settings.performance.hideEmptyFilters);
  const [paceArtwork, setPaceArtwork] = useSetting(settings.performance.paceArtwork);
  const [wideOverlay, setWideOverlay] = useSetting(settings.performance.wideOverlay);
  const [compactHome, setCompactHome] = useSetting(settings.performance.compactHome);
  const [staticBackground, setStaticBackground] = useSetting(settings.performance.staticBackground);
  const [staticPosters, setStaticPosters] = useSetting(settings.performance.staticPosters);
  const [skipMenuBlur, setSkipMenuBlur] = useSetting(settings.performance.skipMenuBlur);
  const [prioritiseTitleMenu, setPrioritiseTitleMenu] = useSetting(settings.performance.prioritiseTitleMenu);
  const [reduceTransitions, setReduceTransitions] = useSetting(settings.performance.reduceTransitions);
  const [leanBackdrops, setLeanBackdrops] = useSetting(settings.performance.leanBackdrops);
  const [adaptiveHero, setAdaptiveHero] = useSetting(settings.performance.adaptiveHero);
  return (
    <>
    <SettingsCard name="performance" title={t`Performance · Home`} holds="local">
      <Switch
        side="right"
        label={t`Prioritise title menu actions`}
        help={t`Show frequently used title actions first in the context menu.`}
        value={prioritiseTitleMenu}
        onValueChange={setPrioritiseTitleMenu}
      />
      <Switch
        side="right"
        label={t`Predictive title details`}
        help={t`After focus rests for 400 ms, load title details, artwork and the opening season. No stream searches.`}
        value={predictDetails}
        onValueChange={setPredictDetails}
      />
      <Switch
        side="right"
        label={t`Compact home rows`}
        help={t`Fit eight posters or three wide cards across the home screen and centre each row below the hero.`}
        value={compactHome}
        onValueChange={setCompactHome}
      />
      <Switch
        side="right"
        label={t`Overlay wide card details`}
        help={t`Place titles, episode details and a thicker progress bar over the image on Home.`}
        value={wideOverlay}
        onValueChange={setWideOverlay}
      />
      <Switch
        side="right"
        label={t`Adaptive hero timing`}
        help={t`Update the hero after 140 ms on a single move or 300 ms during fast scrolling.`}
        value={adaptiveHero}
        onValueChange={setAdaptiveHero}
      />
    </SettingsCard>
    <SettingsCard name="tv-artwork" title={t`Artwork`} holds="local">
      <Switch
        side="right"
        label={t`Adaptive artwork memory`}
        help={t`Use Android memory reports to trim unused artwork during playback or memory pressure. Restore space gradually.`}
        value={adaptiveArtwork}
        onValueChange={setAdaptiveArtwork}
      />
      <Switch
        side="right"
        label={t`Stagger artwork after scrolling`}
        help={t`When scrolling is prioritised, check visible cards first and resume nearby artwork in small batches.`}
        value={artworkBatches}
        onValueChange={setArtworkBatches}
      />
      <Switch
        side="right"
        label={t`Use a static background`}
        help={t`Use the theme colour instead of generating a background from each title.`}
        value={staticBackground}
        onValueChange={setStaticBackground}
      />
      <Switch
        side="right"
        label={t`Use still posters`}
        help={t`Skip loading animated posters when a card receives focus.`}
        value={staticPosters}
        onValueChange={setStaticPosters}
      />
      <Switch
        side="right"
        label={t`Limit hero images`}
        help={t`Keep the current image visible until its replacement is decoded. Use at most two images per hero.`}
        value={leanBackdrops}
        onValueChange={setLeanBackdrops}
      />
      <Switch
        side="right"
        label={t`Prioritise artwork while scrolling`}
        help={t`Load the focused card first and wait for fast navigation to stop before fetching nearby artwork.`}
        value={paceArtwork}
        onValueChange={setPaceArtwork}
      />
    </SettingsCard>
    <SettingsCard name="tv-navigation" title={t`Navigation and versions`} holds="local">
      <Switch
        side="right"
        label={t`Fast screen return`}
        help={t`Restore the focused card and row positions on retained Home and title screens.`}
        value={fastReturn}
        onValueChange={setFastReturn}
      />
      <Switch
        side="right"
        label={t`Faster episodes and seasons`}
        help={t`Prepare neighbouring seasons, limit long episode lists and remember the last episode browsed.`}
        value={fastSeasons}
        onValueChange={setFastSeasons}
      />
      <Switch
        side="right"
        label={t`Reuse quick filter matches`}
        help={t`Keep matching versions ready until the results or filters change.`}
        value={filterIndex}
        onValueChange={setFilterIndex}
      />
      <Switch
        side="right"
        label={t`Remove menu blur`}
        help={t`Turn off background blur in settings, title menus and notifications.`}
        value={skipMenuBlur}
        onValueChange={setSkipMenuBlur}
      />
      <Switch
        side="right"
        label={t`Reduce interface transitions`}
        help={t`Remove settings transitions and shorten artwork fades.`}
        value={reduceTransitions}
        onValueChange={setReduceTransitions}
      />
      <Switch
        side="right"
        label={t`Hide empty quick filters`}
        help={t`Show only filters with matching versions. Return to All if a selected filter loses its matches.`}
        value={hideEmptyFilters}
        onValueChange={setHideEmptyFilters}
      />
      <Switch
        side="right"
        label={t`Load version badges on demand`}
        help={t`Match badges only for versions in the current page or carousel window.`}
        value={lazyVersionBadges}
        onValueChange={setLazyVersionBadges}
      />
    </SettingsCard>
    <SettingsCard name="tv-player" title={t`Player`} holds="local">
      <Switch
        side="right"
        label={t`Cancel unused version searches`}
        help={t`Stop a title preload after leaving its page. Keep searches needed by the player or version picker.`}
        value={cancelObsolete}
        onValueChange={setCancelObsolete}
      />
      <Switch
        side="right"
        label={t`Prioritise selected subtitles`}
        help={t`Load matching subtitles first and wait to read attached fonts until a styled track needs them.`}
        value={subtitlePriority}
        onValueChange={setSubtitlePriority}
      />
      <Switch
        side="right"
        label={t`Release previous playback resources`}
        help={t`Clear old preview images, subtitle data and unused streams when a video changes or stops.`}
        value={releasePlayback}
        onValueChange={setReleasePlayback}
      />
      <Switch
        side="right"
        label={t`Progress-aware recovery`}
        help={t`Allow more time for a seek or a growing video buffer. Keep a limit on each wait.`}
        value={progressRecovery}
        onValueChange={setProgressRecovery}
      />
      <Switch
        side="right"
        label={t`Limit seek preview memory`}
        help={t`Release older Jellyfin preview sheets and use smaller images under memory pressure.`}
        value={boundTrickplay}
        onValueChange={setBoundTrickplay}
      />
      <Switch
        side="right"
        label={t`Adaptive next episode loading`}
        help={t`Wait for a healthy buffer before opening the next stream. Release it if playback stalls.`}
        value={adaptiveNext}
        onValueChange={setAdaptiveNext}
      />
      <Switch
        side="right"
        label={t`Gapless episode playback (experimental)`}
        help={t`Prepare the first playable version in the server's list for the next episode. Uses extra data. Changes in video or audio format may still cause a pause.`}
        value={gapless}
        onValueChange={setGapless}
      />
      <Switch
        side="right"
        label={t`Measure playback performance`}
        help={t`Keep timings and sampled heap use for the latest video on this device until the app closes.`}
        value={playbackMetrics}
        onValueChange={setPlaybackMetrics}
      />
      <Switch
        side="right"
        label={t`Prioritise playback`}
        help={t`Pause background browsing, hidden Home artwork and guide updates during playback. Resume when you return.`}
        value={playbackPriority}
        onValueChange={setPlaybackPriority}
      />
      <Switch
        side="right"
        label={t`Prepare player menus`}
        help={t`Prepare tracks, chapters and episode details when playback settles. Reuse cached versions without new stream searches.`}
        value={prepareMenus}
        onValueChange={setPrepareMenus}
      />
      <Switch
        side="right"
        label={t`Optimise the seek bar`}
        help={t`Scale played and buffered ranges without changing their layout during playback.`}
        value={transformTimeline}
        onValueChange={setTransformTimeline}
      />
      <Switch
        side="right"
        label={t`Reduce player clock updates`}
        help={t`Pause the clock while controls are hidden and update the end time only when its displayed minute changes.`}
        value={quietClock}
        onValueChange={setQuietClock}
      />
    </SettingsCard>
    <PerformanceDiagnostics />
    </>
  );
}

export function InterfaceSection() {
  return (
    <>
      <LanguageCard />
      <NavigationCard />
      {supportsTvVisuals() && <PerformanceCard />}
    </>
  );
}
