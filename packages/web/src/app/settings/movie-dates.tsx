import React from 'react';
import { t } from '@lingui/core/macro';
import { Button } from '@aiostreams/ui/button';
import { Select } from '@aiostreams/ui/select';
import { TextInput } from '@aiostreams/ui/text-input';
import { Switch } from '@/components/switch';
import { settings, useSetting, type Setting } from '@/lib/settings';
import { useMovieCredential } from '@/lib/jellyfin/use-movie-dates';
import { SettingsCard } from './_components/settings-card';

function Toggle({ pref, label }: { pref: Setting<boolean>; label: string }) {
  const [value, set] = useSetting(pref);
  return (
    <Switch side="right" label={label} value={value} onValueChange={set} />
  );
}

export function MovieDateSettings() {
  const { configured, update } = useMovieCredential();
  const [entry, setEntry] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [notice, setNotice] = React.useState('');
  const prefs = settings.interface;
  const [feedUrl, setFeedUrl] = useSetting(prefs.liveChartFeedUrl);
  const [region, setRegion] = useSetting(prefs.movieDatesRegion);
  const [preferred, setPreferred] = useSetting(prefs.movieDatesPreferred);
  async function change(value: string | null) {
    if (busy) return;
    setBusy(true);
    setEntry('');
    setNotice('');
    try {
      const status = await update(value);
      setNotice(
        status === 200
          ? value
            ? t`TMDB key verified and saved`
            : t`TMDB key removed`
          : status === 401 || status === 403
            ? t`Check your TMDB API key or read token`
            : status === 429
              ? t`TMDB is busy. Try again later.`
              : t`Could not update the TMDB key`
      );
    } catch {
      setNotice(t`Could not update the TMDB key`);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <SettingsCard name="anime-airtimes" title={t`Anime airtimes`} holds="profile">
        <Toggle pref={prefs.liveChartFallback} label={t`Look up missing airtimes using the LiveChart feed`} />
        <TextInput aria-label={t`LiveChart HTTPS feed URL`} placeholder="https://livechart.peden88.stream/schedule.json" value={feedUrl} onValueChange={setFeedUrl} />
      </SettingsCard>
      <SettingsCard
        name="tmdb"
        title={t`TMDB API key`}
        holds="local"
        description={t`Encrypted on this device and shared by its profiles. Excluded from backups in App Sync. Movie IDs are sent to TMDB to check dates.`}
      >
        <div className="space-y-3">
          <TextInput
            type="password"
            autoComplete="off"
            aria-label={t`TMDB API key or read token`}
            placeholder={
              configured
                ? t`Key saved. Enter a replacement here.`
                : t`TMDB API key or read token`
            }
            value={entry}
            onValueChange={setEntry}
          />
          <div className="flex gap-3">
            <Button
              size="sm"
              intent="white-outline"
              disabled={busy || !entry.trim()}
              onClick={() => void change(entry)}
            >
              {busy ? t`Please wait` : t`Verify and save`}
            </Button>
            {configured && (
              <Button
                size="sm"
                intent="gray-subtle"
                disabled={busy}
                onClick={() => void change(null)}
              >{t`Remove key`}</Button>
            )}
          </div>
          {notice && <p role="status">{notice}</p>}
        </div>
      </SettingsCard>
      <SettingsCard
        name="movie-dates"
        title={t`Movie release dates`}
        holds="profile"
        description={t`Requires a TMDB key on each device. Dates refresh daily. A release date does not guarantee a playable stream.`}
      >
        <Toggle
          pref={prefs.movieDatesEnabled}
          label={t`Track movie releases with TMDB`}
        />
        <Select
          label={t`Preferred release`}
          value={preferred}
          options={[
            { value: 'digital', label: t`Digital` },
            { value: 'cinema', label: t`Cinema` },
          ]}
          onValueChange={(value) =>
            setPreferred(value === 'cinema' ? 'cinema' : 'digital')
          }
        />
        <Select
          label={t`Release region`}
          value={region}
          options={[
            { value: 'world', label: t`Worldwide` },
            { value: 'GB', label: t`United Kingdom` },
          ]}
          onValueChange={(value) => setRegion(value === 'GB' ? 'GB' : 'world')}
        />
        {preferred === 'digital' && (
          <Toggle
            pref={prefs.movieDatesDisc}
            label={t`Include disc releases when earlier`}
          />
        )}
        {preferred === 'digital' && (
          <Toggle
            pref={prefs.movieDatesTv}
            label={t`Include TV releases when earlier`}
          />
        )}
        <Toggle
          pref={prefs.movieDatesCinema}
          label={t`Show cinema dates on movie pages`}
        />
        <Toggle
          pref={prefs.movieDatesHide}
          label={t`Hide movies without a confirmed date from Upcoming and Calendar`}
        />
        <Toggle
          pref={prefs.movieDatesCalendar}
          label={t`Use movie release dates in Calendar and smart rows`}
        />
        <Toggle
          pref={prefs.movieDatesRows}
          label={t`Show upcoming and recent favourite movie rows`}
        />
        <Toggle
          pref={prefs.movieDatesAlerts}
          label={t`Notify me on Home when a favourite movie is released`}
        />
      </SettingsCard>
    </>
  );
}
