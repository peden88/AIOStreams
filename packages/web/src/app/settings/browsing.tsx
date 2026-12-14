import { SmartRowsSettings } from './_components/smart-rows';
import { TRAILER_VOLUME_STEPS } from '@/lib/performance/v413';
import { HomeRows } from './_components/home-rows';
import { supportsVisualPolish, type HomeDensity } from '@/lib/performance/visual-polish';
import { supportsHomeRows } from '@/lib/home-rows';
import type { PinnedSort } from '@/lib/jellyfin/pinned-shows';
import { useHiddenTitles } from '@/lib/jellyfin/use-hidden-titles';
import { Button } from '@aiostreams/ui/button';
import { openReleaseOffset } from '@/components/media/release-offset-dialog';
import { useReleaseOffsets } from '@/lib/jellyfin/use-release-offsets';
import {
  premierePlacement, type ContinueAction, type PremierePlacement,
  type PremiereType, type PremiereWindow, type PremiereLimit,
} from '@/lib/jellyfin/continue-watching';
import { t } from '@lingui/core/macro';
import { Select } from '@aiostreams/ui/select';
import { Combobox } from '@aiostreams/ui/combobox';
import { Switch } from '@aiostreams/ui/switch';
import { useLiveTvView, useViews } from '@/lib/jellyfin/queries';
import { libraryLabel } from '@/lib/format';
import { currentHost } from '@/lib/hosts';
import { appBridge } from '@/lib/hosts/shell/bridge';
import { openLiveGuide } from '@/features/live-tv/open-guide';
import {
  settings,
  useSetting,
  MAX_FEATURED,
  HERO_SECONDS,
  TRAILER_SPOTS,
  type EpisodeLayout,
  type HeroMode,
  type LiveTvPlace,
  type PosterLine,
  type PosterSize,
} from '@/lib/settings';
import { SettingsCard } from './_components/settings-card';
import { seconds, deviceOnly, DeviceOnly } from './_components/common';

const NOTHING = 'none';

const option = (value: string, label: string) => ({
  value,
  label,
  textValue: label,
});

function HomeCard() {
  const views = useViews();
  const [featured, setFeatured] = useSetting(settings.interface.featured);
  const [heroMode, setHeroMode] = useSetting(settings.interface.heroMode);
  const [heroSeconds, setHeroSeconds] = useSetting(
    settings.interface.heroSeconds
  );
  const [mergeNextUp, setMergeNextUp] = useSetting(
    settings.interface.mergeNextUp
  );
  const [launcher, setLauncher] = useSetting(settings.interface.launcher);
  const [hideLive, setHideLive] = useSetting(settings.interface.continueHideLive);
  const [continueAction, setContinueAction] = useSetting(settings.interface.continueAction);
  const [legacyPremieres] = useSetting(settings.interface.continuePremieres);
  const [storedPlacement, setPlacement] = useSetting(settings.interface.premierePlacement);
  const [premiereWindow, setPremiereWindow] = useSetting(settings.interface.premiereWindow);
  const [premiereTypes, setPremiereTypes] = useSetting(settings.interface.premiereTypes);
  const [premiereLimit, setPremiereLimit] = useSetting(settings.interface.premiereLimit);
  const [premiereUpcoming, setPremiereUpcoming] = useSetting(settings.interface.premiereUpcoming);
  const [premiereAction, setPremiereAction] = useSetting(settings.interface.premiereAction);
  const placement = premierePlacement(storedPlacement, legacyPremieres);
  const [liveTv, setLiveTv] = useSetting(settings.interface.liveTv);
  const hasLiveTv = !!useLiveTvView().data;
  const embedded = !!appBridge()?.tiviate;
  const [nativeGuide, setNativeGuide] = useSetting(settings.interface.nativeLiveGuide);

  const featuredOptions = [
    option('resume', t`Continue watching`),
    option('next-up', t`Next up`),
    ...(views.data?.Items ?? []).map((v) =>
      option(
        `view:${v.Id}`,
        [v.Name, libraryLabel(v)].filter(Boolean).join(' · ')
      )
    ),
    option(NOTHING, t`Nothing`),
  ];
  // Catalogs since removed would count towards the limit without showing.
  const known = new Set(featuredOptions.map((o) => o.value));
  const featuredValue =
    featured === 'auto'
      ? []
      : !featured.length
        ? [NOTHING]
        : views.data
          ? featured.filter((s) => known.has(s))
          : featured;
  // Nothing excludes every other choice.
  const changeFeatured = (next: string[]) => {
    const added = next.filter((v) => !featuredValue.includes(v));
    if (added.includes(NOTHING)) setFeatured([]);
    else {
      const sources = next.filter((v) => v !== NOTHING);
      setFeatured(sources.length ? sources : 'auto');
    }
  };

  return (
    <SettingsCard name="home" title={t`Home`} holds="profile">
      <Combobox
        multiple
        label={t`Featured on home`}
        help={t`Up to ${MAX_FEATURED}, mixed together. Left empty, your first movie and show libraries are featured.`}
        placeholder={t`Automatic`}
        emptyMessage={t`Nothing matches.`}
        options={featuredOptions}
        maxItems={MAX_FEATURED}
        value={featuredValue}
        onValueChange={changeFeatured}
      />
      <Select
        label={t`Hero`}
        help={t`Following pins it above the rows and shows the card the pointer, keyboard or remote is on, starting with a featured title, behind the whole page or in its top corner. Touch screens and narrow windows keep it rotating.`}
        options={[
          { value: 'rotate', label: t`Rotates through featured titles` },
          { value: 'follow', label: t`Follows the selected card` },
          {
            value: 'corner',
            label: t`Follows the selected card, in the corner`,
          },
        ]}
        value={heroMode}
        onValueChange={(value) => setHeroMode(value as HeroMode)}
      />
      <Select
        label={t`Time on each title`}
        help={t`How long the hero stays on a featured title while it rotates.`}
        options={HERO_SECONDS.map((s) => ({
          value: String(s),
          label: seconds(s),
        }))}
        value={String(heroSeconds)}
        onValueChange={(v) => setHeroSeconds(Number(v))}
      />
      <Switch
        side="right"
        label={t`Merge continue watching and next up`}
        help={t`Shows next episodes in the continue watching row, after what you are partway through.`}
        value={mergeNextUp}
        onValueChange={setMergeNextUp}
      />
      {currentHost().watchNext && <DeviceOnly><Switch side="right"
        label={t`Show Continue Watching on the Android TV home screen`}
        help={t`Kept on this device.`} value={launcher} onValueChange={setLauncher} /></DeviceOnly>}
      <Switch side="right" label={t`Exclude Live TV from Continue Watching`}
        value={hideLive} onValueChange={setHideLive} />
      <Select
        label={t`Continue watching card action`}
        help={t`Choose what happens when you select a card in Continue Watching.`}
        options={[
          option('auto', t`Automatic (existing behaviour)`),
          option('resume', t`Resume playback`),
          option('versions', t`Open versions`),
          option('details', t`Open title page`),
        ]}
        value={continueAction}
        onValueChange={(value) => setContinueAction(value as ContinueAction)}
      />
      <Select
        label={t`Premiere placement`}
        help={t`Show unstarted premieres of followed series in Continue Watching or in their own row.`}
        options={[
          option('off', t`Disabled`),
          option('continue', t`Continue watching`),
          option('row', t`Dedicated row`),
        ]}
        value={placement}
        onValueChange={(value) => setPlacement(value as PremierePlacement)}
      />
      {placement !== 'off' && (
        <>
          <Select
            label={t`Premiere visibility window`}
            help={t`How long after airing to show premieres, and how far ahead when upcoming premieres are enabled.`}
            options={[
              option('7', t`7 days`), option('14', t`14 days`),
              option('30', t`30 days`), option('60', t`60 days`),
            ]}
            value={String(premiereWindow)}
            onValueChange={(value) => setPremiereWindow(Number(value) as PremiereWindow)}
          />
          <Select
            label={t`Premiere types`}
            options={[
              option('new', t`New series`), option('returning', t`Returning seasons`),
              option('both', t`New series and returning seasons`),
            ]}
            value={premiereTypes}
            onValueChange={(value) => setPremiereTypes(value as PremiereType)}
          />
          <Select
            label={t`Premiere card action`}
            help={t`Upcoming premieres always open their title page.`}
            options={[
              option('auto', t`Same as Continue Watching`),
              option('resume', t`Play`),
              option('versions', t`Open versions`),
              option('details', t`Open title page`),
            ]}
            value={premiereAction}
            onValueChange={(value) => setPremiereAction(value as ContinueAction)}
          />
          <Select
            label={t`Maximum premiere titles`}
            options={[
              option('12', '12'), option('24', '24'), option('48', '48'),
            ]}
            value={String(premiereLimit)}
            onValueChange={(value) => setPremiereLimit(Number(value) as PremiereLimit)}
          />
          <Switch
            side="right"
            label={t`Show upcoming premieres`}
            help={t`Include scheduled first episodes that have not aired yet.`}
            value={premiereUpcoming}
            onValueChange={setPremiereUpcoming}
          />
        </>
      )}
      {embedded && (
        <>
          <Switch
            side="right"
            label={t`Use Tiviate for Live TV`}
            help={hasLiveTv
              ? t`Tiviate uses a separate playlist on this device. Turn this off to open the AIOStreams guide by default. Home channel cards still use AIOStreams.`
              : t`Add a playlist in Tiviate. The AIOStreams guide becomes available when your server provides channels.`}
            value={nativeGuide || !hasLiveTv}
            disabled={!hasLiveTv}
            onValueChange={setNativeGuide}
          />
          {hasLiveTv && (
            <Button
              intent="gray-outline"
              onClick={() => openLiveGuide(true, !nativeGuide)}
            >
              {nativeGuide ? t`Open AIOStreams guide` : t`Open Tiviate`}
            </Button>
          )}
        </>
      )}
      {(hasLiveTv || embedded) && (
        <Select
          label={t`Live TV`}
          help={t`Hidden, channels also leave search and favourites.`}
          options={[
            { value: 'home', label: t`On home and in the navigation` },
            { value: 'nav', label: t`In the navigation only` },
            { value: 'off', label: t`Hidden` },
          ]}
          value={liveTv}
          onValueChange={(value) => setLiveTv(value as LiveTvPlace)}
        />
      )}
    </SettingsCard>
  );
}

function HomePersonalisationCard() {
  const [sort, setSort] = useSetting(settings.interface.pinnedSort);
  const [density, setDensity] = useSetting(settings.interface.homeDensity);
  const [recommendations, setRecommendations] = useSetting(settings.interface.personalRecommendations);
  if (!supportsHomeRows(currentHost().name)) return null;
  return (
    <SettingsCard name="home-personalisation" title={t`Home personalisation`} holds="local">
      <HomeRows />
      <Switch side="right" label={t`Personalised recommendations`} help={t`Show similar titles based on your recent viewing history. Uses metadata only.`} value={recommendations} onValueChange={setRecommendations} />
      <SmartRowsSettings />
      <Select
        label={t`Home row density`}
        help={t`Adjust card sizes and spacing on Home without changing other pages or player carousels.`}
        options={[
          option('compact', t`Compact`),
          option('standard', t`Standard`),
          option('large', t`Large`),
        ]}
        value={density}
        onValueChange={value => setDensity(value as HomeDensity)}
      />
      <Select
        label={t`Pinned Shows order`}
        help={t`Sort pinned shows without changing your pins or watch history. Move to front changes pin order within the chosen sort.`}
        options={[
          option('pin', t`Pin order`),
          option('ready', t`Ready to watch first`),
          option('release', t`Soonest upcoming release first`),
        ]}
        value={sort}
        onValueChange={value => setSort(value as PinnedSort)}
      />
    </SettingsCard>
  );
}

export function BrowsingSection() {
  const [combineSearch, setCombineSearch] = useSetting(
    settings.interface.combineSearch
  );
  const [posterFavourite, setPosterFavourite] = useSetting(settings.interface.posterFavourite);
  const [posterPinned, setPosterPinned] = useSetting(settings.interface.posterPinned);
  const [focusNextEpisode, setFocusNextEpisode] = useSetting(settings.interface.focusNextEpisode);
  const [hideWatchedLibrary, setHideWatchedLibrary] = useSetting(settings.interface.hideWatchedLibrary);
  const [libraryLayout, setLibraryLayout] = useSetting(settings.interface.libraryLayout);
  const [posterWatched, setPosterWatched] = useSetting(settings.interface.posterWatched);
  const [posterUnwatched, setPosterUnwatched] = useSetting(settings.interface.posterUnwatched);
  const [posterProgress, setPosterProgress] = useSetting(settings.interface.posterProgress);
  const [posterSize, setPosterSize] = useSetting(settings.interface.posterSize);
  const [posterLines, setPosterLines] = useSetting(
    settings.interface.posterLines
  );
  const [episodeLayout, setEpisodeLayout] = useSetting(
    settings.interface.episodeLayout
  );
  const [cardPreview, setCardPreview] = useSetting(
    settings.interface.cardPreview
  );
  const [trailers, setTrailers] = useSetting(settings.interface.trailers);
  const [trailerVolume, setTrailerVolume] = useSetting(settings.interface.trailerVolume);
  const [trailerSound, setTrailerSound] = useSetting(
    settings.interface.trailerSound
  );
  const [blurSpoilers, setBlurSpoilers] = useSetting(
    settings.interface.blurSpoilers
  );
  const [markUnaired, setMarkUnaired] = useSetting(settings.next.markUnaired);
  const touch = !currentHost().tv && matchMedia('(pointer: coarse)').matches;

  return (
    <>
      <HomeCard />
      <HomePersonalisationCard />
      <ReleaseOffsetsCard />
      <HiddenTitlesCard />
      <SettingsCard name="poster-overlays" title={t`Poster overlays`} holds="local">
        <Switch side="right" label={t`Favourite indicator`} value={posterFavourite} onValueChange={setPosterFavourite} />
        {supportsVisualPolish(currentHost().name) && <Switch side="right" label={t`Pinned show indicator`} value={posterPinned} onValueChange={setPosterPinned} />}
        <Switch side="right" label={t`Watched indicator`} value={posterWatched} onValueChange={setPosterWatched} />
        <Switch side="right" label={t`Unwatched episode count`} value={posterUnwatched} onValueChange={setPosterUnwatched} />
        <Switch side="right" label={t`Playback progress indicator`} value={posterProgress} onValueChange={setPosterProgress} />
      </SettingsCard>
      {supportsVisualPolish(currentHost().name) && (
        <SettingsCard name="library-refinements" title={t`Library refinements`} holds="local">
          <Select label={t`Library view`} help={t`Choose posters or a compact list for favourites, catalogs and collections.`} value={libraryLayout} options={[option('grid', t`Poster grid`), option('list', t`List view`)]} onValueChange={v => setLibraryLayout(v as 'grid' | 'list')} />
          <Switch side="right" label={t`Focus the selected episode on TV`} help={t`When opening show details from a specific episode, focus that episode if it is playable.`} value={focusNextEpisode} onValueChange={setFocusNextEpisode} />
          <Switch side="right" label={t`Hide watched titles in favourites and collections`} help={t`Only titles explicitly marked watched are hidden. Home rows are unchanged.`} value={hideWatchedLibrary} onValueChange={setHideWatchedLibrary} />
        </SettingsCard>
      )}
      <SettingsCard
        name="posters-and-grids"
        title={t`Posters and grids`}
        holds="profile"
      >
        <Select
          label={t`Poster size`}
          help={t`How large cards are in a grid.`}
          options={[
            { value: 'small', label: t`Small` },
            { value: 'medium', label: t`Medium` },
            { value: 'large', label: t`Large` },
          ]}
          value={posterSize}
          onValueChange={(value) => setPosterSize(value as PosterSize)}
        />
        <Combobox
          multiple
          label={t`Under posters`}
          help={t`Left empty, posters stand alone. A poster without artwork still shows its title.`}
          placeholder={t`Nothing`}
          emptyMessage={t`Nothing matches.`}
          options={[option('title', t`Title`), option('year', t`Year`)]}
          value={posterLines}
          onValueChange={(value) => setPosterLines(value as PosterLine[])}
        />
        <Switch
          side="right"
          label={t`Combine movie and show results`}
          help={t`Shows search results in one grid instead of a row each for movies and shows.`}
          value={combineSearch}
          onValueChange={setCombineSearch}
        />
        {!touch && (
          <DeviceOnly>
            <Switch
              side="right"
              label={t`Preview the card you rest on`}
              help={deviceOnly(
                t`On home while the hero rotates, in search and in grids. Under a mouse a card pops out; with a keyboard or remote it opens out to its details.`
              )}
              value={cardPreview}
              onValueChange={setCardPreview}
            />
          </DeviceOnly>
        )}
      </SettingsCard>
      <SettingsCard name="trailers" title={t`Trailers`} holds="device">
        <Combobox
          multiple
          label={t`Play by themselves`}
          help={t`Once you rest on a title for a moment. In the hero, only one you went to.`}
          placeholder={t`Nowhere`}
          emptyMessage={t`Nothing matches.`}
          options={[
            ...(touch ? [] : [option('cards', t`Cards`)]),
            option('hero', t`Hero`),
            option('item', t`Title pages`),
          ]}
          value={TRAILER_SPOTS.filter((spot) => trailers[spot])}
          onValueChange={(value) =>
            setTrailers(
              Object.fromEntries(
                TRAILER_SPOTS.map((spot) => [spot, value.includes(spot)])
              ) as typeof trailers
            )
          }
        />
        <Switch
          side="right"
          label={t`Sound`}
          help={t`Off, a trailer still plays with sound once you open it whole.`}
          value={trailerSound}
          onValueChange={setTrailerSound}
        />
        {supportsVisualPolish(currentHost().name) && (
          <Select label={t`Automatic trailer volume`} help={t`Percentage of normal playback volume for automatic previews. Full-screen trailers use normal volume.`}
            options={TRAILER_VOLUME_STEPS.map(s => ({ value: String(s), label: t`${s}%` }))}
            value={String(trailerVolume)} onValueChange={v => setTrailerVolume(Number(v))} />
        )}
      </SettingsCard>
      <SettingsCard name="episodes" title={t`Episodes`} holds="profile">
        <DeviceOnly>
          <Select
            label={t`Episode layout`}
            help={deviceOnly(
              t`Automatic lists episodes on narrow screens and puts them in a row on wide ones.`
            )}
            options={[
              { value: 'auto', label: t`Automatic` },
              { value: 'row', label: t`Row` },
              { value: 'list', label: t`List` },
            ]}
            value={episodeLayout}
            onValueChange={(value) => setEpisodeLayout(value as EpisodeLayout)}
          />
        </DeviceOnly>
        <Switch
          side="right"
          label={t`Blur episodes you haven't started`}
          help={t`Blurs their pictures, titles and descriptions until the pointer, keyboard or remote is on one.`}
          value={blurSpoilers}
          onValueChange={setBlurSpoilers}
        />
        <Switch
          side="right"
          label={t`Mark unaired episodes`}
          help={t`Episodes that haven't aired yet show as unaired, ask before playing, and are passed over when playing on or downloading a season. Turn off if their air dates are often wrong.`}
          value={markUnaired}
          onValueChange={setMarkUnaired}
        />
      </SettingsCard>
    </>
  );
}

function ReleaseOffsetsCard() {
  const { offsets, set } = useReleaseOffsets();
  return (
    <SettingsCard name="release-offsets" title={t`Release offsets`} holds="local"
      description={t`Manage the release-date adjustments saved on this device.`}>
      {!offsets.length && <p className="text-sm text-[--muted]">{t`No release offsets set`}</p>}
      {offsets.map(({ series, days }) => (
        <div key={series.Id} className="flex items-center gap-3">
          <div className="min-w-0 flex-1"><p className="truncate">{series.Name}</p><p className="text-sm text-[--muted]">{days > 0 ? '+' : ''}{days} {t`days`}</p></div>
          <Button size="sm" intent="white-outline" onClick={() => openReleaseOffset(series)}>{t`Edit`}</Button>
          <Button size="sm" intent="white-outline" onClick={() => set(series, 0)}>{t`Reset`}</Button>
        </div>
      ))}
    </SettingsCard>
  );
}

function HiddenTitlesCard() {
  const { hidden, setHidden } = useHiddenTitles();
  return (
    <SettingsCard name="hidden-titles" title={t`Hidden titles`} holds="local"
      description={t`Hide titles from catalog browsing and Home without changing watch history or favourites. Search still finds them.`}>
      {!hidden.length && <p className="text-sm text-[--muted]">{t`No hidden titles`}</p>}
      {hidden.map(item => (
        <div key={item.Id} className="flex items-center gap-3">
          <p className="min-w-0 flex-1 truncate">{item.Name}</p>
          <Button size="sm" intent="white-outline" onClick={() => setHidden(item, false)}>{t`Unhide title`}</Button>
        </div>
      ))}
    </SettingsCard>
  );
}
