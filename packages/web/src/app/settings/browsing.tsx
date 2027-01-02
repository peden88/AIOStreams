import { MovieDateSettings } from './movie-dates';
import { SmartHomeBuilder } from './smart-home';
import { Button } from '@aiostreams/ui/button';
import { TRAILER_VOLUME_STEPS } from '@/lib/performance/v413';
import { supportsVisualPolish } from '@/lib/performance/visual-polish';
import { supportsPinnedShows, type PinnedSort } from '@/lib/jellyfin/pinned-shows';
import { openReleaseOffset } from '@/components/media/release-offset-dialog';
import { useReleaseOffsets } from '@/lib/jellyfin/use-release-offsets';
import { premierePlacement, type ContinueAction, type PremierePlacement, type PremiereWindow, type PremiereType, type PremiereLimit } from '@/lib/jellyfin/continue-watching';
import { t } from '@lingui/core/macro';
import { Select } from '@aiostreams/ui/select';
import { Combobox } from '@aiostreams/ui/combobox';
import { Switch } from '@/components/switch';
import { phone, touchScreen, tvLayout } from '@/lib/device';
import type { CardScale } from '@/lib/performance/card-scale';
import { WIDE_DELAYS, type WideDelay, type WideLayout } from '@/lib/performance/adaptive-wide';
import { currentHost } from '@/lib/hosts';
import { useLiveTvView, useViews } from '@/lib/jellyfin/queries';
import { libraryLabel } from '@/lib/format';
import {
  settings,
  useSetting,
  MAX_FEATURED,
  HERO_SECONDS,
  ROW_LENGTHS,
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
  const [sort, setSort] = useSetting(settings.interface.pinnedSort);
  const [legacyPremieres] = useSetting(settings.interface.continuePremieres);
  const [storedPlacement, setPlacement] = useSetting(settings.interface.premierePlacement);
  const [premiereWindow, setPremiereWindow] = useSetting(settings.interface.premiereWindow);
  const [premiereTypes, setPremiereTypes] = useSetting(settings.interface.premiereTypes);
  const [premiereLimit, setPremiereLimit] = useSetting(settings.interface.premiereLimit);
  const [premiereUpcoming, setPremiereUpcoming] = useSetting(settings.interface.premiereUpcoming);
  const [premiereAction, setPremiereAction] = useSetting(settings.interface.premiereAction);
  const placement = premierePlacement(storedPlacement, legacyPremieres);
  const views = useViews();
  const [featured, setFeatured] = useSetting(settings.interface.featured);
  const [heroMode, setHeroMode] = useSetting(settings.interface.heroMode);
  const [heroSeconds, setHeroSeconds] = useSetting(
    settings.interface.heroSeconds
  );
  const [mergeNextUp, setMergeNextUp] = useSetting(
    settings.interface.mergeNextUp
  );
  const [liveTv, setLiveTv] = useSetting(settings.interface.liveTv);
  const [rowLength, setRowLength] = useSetting(settings.interface.rowLength);
  const hasLiveTv = !!useLiveTvView().data;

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
      <Select
        label={t`Titles in each library row`}
        help={t`A row with more ends with a card that opens the whole library in Discover.`}
        options={ROW_LENGTHS.map((length) => ({
          value: String(length),
          label: length === 'all' ? t`All` : String(length),
        }))}
        value={String(rowLength)}
        onValueChange={(value) =>
          setRowLength(
            ROW_LENGTHS.find((length) => String(length) === value) ?? 'all'
          )
        }
      />
      <Switch
        side="right"
        label={t`Merge continue watching and next up`}
        help={t`Shows next episodes in the continue watching row, after what you are partway through.`}
        value={mergeNextUp}
        onValueChange={setMergeNextUp}
      />
      {hasLiveTv && (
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
      {supportsPinnedShows(currentHost().name) && <Select label={t`Pinned Shows order`}
        options={[option('pin', t`Pinned order`), option('ready', t`Ready first`), option('release', t`Next release`)]}
        value={sort} onValueChange={value => setSort(value as PinnedSort)} />}

    </SettingsCard>
  );
}

export function BrowsingSection() {
  const [combineSearch, setCombineSearch] = useSetting(
    settings.interface.combineSearch
  );
  const [posterSize, setPosterSize] = useSetting(settings.interface.posterSize);
  const [cardScale, setCardScale] = useSetting(settings.interface.cardScale);
  const [wideLayout, setWideLayout] = useSetting(settings.interface.wideHomeLayout);
  const [wideDelay, setWideDelay] = useSetting(settings.interface.wideHomeDelay);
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
  const touch = touchScreen();

  return (
    <>
      <HomeCard />
      <SmartHomeBuilder />
      <ReleaseOffsetsCard />
      {currentHost().name === "android-app" && <MovieDateSettings />}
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
        {currentHost().name === 'android-app' && tvLayout() && <>
          <DeviceOnly><Select label={t`Card scale`} help={t`Scales title cards in Home, browsing grids and episode rows. Live TV and player controls are unchanged.`}
            options={[option('100', t`Standard 100%`), option('130', t`Medium 130%`), option('150', t`Large 150%`), option('180', t`Extra Large 180%`)]}
            value={String(cardScale)} onValueChange={value => setCardScale(Number(value) as CardScale)} /></DeviceOnly>
          <DeviceOnly><Select label={t`Landscape row layout`} help={t`Home media rows only. Live TV keeps its current layout.`}
            options={[option('landscape', t`Landscape`), option('portrait', t`Portrait`), option('adaptive', t`Adaptive — expand on focus`)]}
            value={wideLayout} onValueChange={value => setWideLayout(value as WideLayout)} /></DeviceOnly>
          {wideLayout === 'adaptive' && <DeviceOnly><Select label={t`Expansion delay`}
            options={WIDE_DELAYS.map(value => option(String(value), t`${value} ms`))}
            value={String(wideDelay)} onValueChange={value => setWideDelay(Number(value) as WideDelay)} /></DeviceOnly>}
        </>}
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
      {!phone() && (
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
      )}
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
