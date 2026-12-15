import React from 'react';
import { t } from '@lingui/core/macro';
import { Button } from '@aiostreams/ui/button';
import { currentHost } from '@/lib/hosts';
import { ShortcutSettings } from './_components/shortcut-settings';
import { openRemote } from '@/features/remote/remote-sheet';
import { appBridge } from '@/lib/hosts/shell/bridge';
import { captureStats, startCapture } from '@/lib/performance/capture';
import { snapshotSizes, snapshotHours, snapshotBudgets, restDelays, windowRows } from '@/lib/performance/snapshot-policy';
import { useSession } from '@/lib/jellyfin/session';
import { refreshSnapshots,snapshotStats } from '@/lib/performance/use-snapshot';
import { homeQueueStats } from '@/lib/performance/home-idle';
import { pruneCache } from '@/lib/cache';
import { startupStats } from '@/lib/performance/startup-metrics';
import { getLimits, getMemory } from '@/lib/performance/resources';
import { drawnCacheStats } from '@/lib/artwork/drawn';
import { imageCacheStats } from '@/lib/cache/images';
import { Select } from '@aiostreams/ui/select';
import { Switch } from '@aiostreams/ui/switch';
import { background, usePerformance } from '@/lib/performance';
import {
  matchingProfile,
  PRESETS,
  PERFORMANCE_CHOICES,
  type Effects,
  type Profile,
} from '@/lib/performance/policy';
import { SettingsCard } from './_components/settings-card';
import { settings, useSetting } from '@/lib/settings';

const numbers = (values: readonly number[]) =>
  values.map((n) => ({ value: String(n), label: String(n) }));

function SnapshotCard() {
  const {client,user} = useSession();
  const [queued,setQueued] = React.useState(false);
  const [cache] = useSetting(settings.cache.enabled);
  const [home] = useSetting(settings.cache.categories.home);
  const [art] = useSetting(settings.cache.categories.artwork);
  const p = settings.performance;
  const [compactPages,setCompactPages] = useSetting(p.compactNativePages);
  const [nativeHome,setNativeHome] = useSetting(p.nativeHome);
  const [hybrid,setHybrid] = useSetting(p.hybridBrowse);
  const [enabled,setEnabled] = useSetting(p.snapshots);
  const [pause,setPause] = useSetting(p.pauseHomeTasks);
  const [freeze,setFreeze] = useSetting(p.freezeHomeHero);
  const [size,setSize] = useSetting(p.snapshotCount);
  const [rest,setRest] = useSetting(p.snapshotRest);
  const [hours,setHours] = useSetting(p.snapshotHours);
  const [budget,setBudget] = useSetting(p.snapshotBudget);
  const [rows,setRows] = useSetting(p.snapshotWindow);
  return <SettingsCard name="home-snapshot" title={t`Home snapshot`} holds="local">
    {appBridge()?.version.includes('-nightly.hybrid.') && (
      <>
      <Switch side="right" label={t`Native Home`}
        help={t`Use native TV rows on Home. Change this setting to switch Home layouts. Back opens the navigation menu.`}
        value={nativeHome} onValueChange={setNativeHome}/>
      <Switch side="right" label={t`Compact native pages`}
        help={t`Use simplified title, search, Discover and library screens from Native Home. Leave off for full controls, seasons and filters.`}
        value={compactPages} onValueChange={setCompactPages}/>
      <Switch side="right" label={t`Native quick browse`}
        help={t`Show a native poster grid for up to 100 loaded titles in Continue Watching and Home catalogues.`}
        value={hybrid} onValueChange={setHybrid}/>
      </>
    )}
    <Switch side="right" label={t`Keep the first titles of every catalogue on this TV`}
      help={t`Uses the Home and artwork caches. Missing rows load while idle. Turn off to use normal catalogue loading.`}
      value={enabled} onValueChange={setEnabled}/>
    {enabled && (!cache || !home) && <p>{t`Enable the Home cache to save snapshots.`}</p>}
    {enabled && cache && home && !art && <p>{t`Artwork saving is off. Only titles will be saved.`}</p>}
    {enabled && cache && home && <Button data-performance-action onClick={()=>{
      refreshSnapshots(client.base,user.Id!); setQueued(true);
    }}>{queued ? t`Refresh queued for Home` : t`Refresh Home snapshots`}</Button>}
    {enabled && <Switch side="right" label={t`Pause background tasks during navigation`} value={pause} onValueChange={setPause}/>}
    {enabled && <Switch side="right" label={t`Freeze the hero while scrolling`} value={freeze} onValueChange={setFreeze}/>}
    {enabled && <Select label={t`Titles per snapshot row`} value={String(size)} options={numbers(snapshotSizes)} onValueChange={v=>setSize(Number(v))}/>}
    {enabled && <Select label={t`Navigation rest delay (ms)`} value={String(rest)} options={numbers(restDelays)} onValueChange={v=>setRest(Number(v))}/>}
    {enabled && <Select label={t`Refresh interval (hours)`} value={String(hours)} options={numbers(snapshotHours)} onValueChange={v=>setHours(Number(v))}/>}
    {enabled && <Select label={t`Snapshot storage budget (MB)`} value={String(budget)} options={numbers(snapshotBudgets)} onValueChange={v=>{setBudget(Number(v));void pruneCache();}}/>}
    {enabled && <Select label={t`Nearby rows in each direction`} value={String(rows)} options={numbers(windowRows)} onValueChange={v=>setRows(Number(v))}/>}
  </SettingsCard>;
}

export function PerformanceSection() {
  const { values: v, setters: s } = usePerformance();
  const [compositor, setCompositor] = useSetting(settings.performance.compositor);
  const apply = (name: string) => {
    if (name === 'custom') return;
    const p = PRESETS[name as Profile];
    if (!p) return;
    s.rows(p.rows);
    s.artwork(p.artwork);
    s.concurrency(p.concurrency);
    s.ratio(p.ratio);
    s.effects(p.effects);
    s.virtualize(p.virtualize);
    s.focus(p.focus);
    s.delay(p.delay);
    s.adjacent(p.adjacent);
    s.cacheMb(p.cacheMb);
    s.renderMargin(p.renderMargin);
    s.homeTitles(p.homeTitles);
    s.fastNavigation(p.fastNavigation); s.compactRows(p.compactRows);
    s.progressiveDetails(p.progressiveDetails); s.predictiveTitles(p.predictiveTitles);
    s.metadataMinutes(p.metadataMinutes); s.adaptive(p.adaptive);
  };
  return (
    <>
      <SettingsCard
        name="performance-profile"
        title={t`Performance profile`}
        holds="local"
        description={t`These settings apply to this TV only. Select a preset, then adjust any setting to make it your own.`}
      >
        <Select
          label={t`Profile`}
          value={matchingProfile(v)}
          onValueChange={apply}
          options={[
            { value: 'quality', label: t`Quality` },
            { value: 'balanced', label: t`Balanced` },
            { value: 'performance', label: t`Performance` },
            { value: 'ultra', label: t`Ultra` },
            { value: 'adaptive', label: t`Adaptive performance` },
            { value: 'custom', label: t`Custom` },
          ]}
        />
      </SettingsCard>
      {currentHost().name === 'android-app' && currentHost().tv && <SnapshotCard />}
      <SettingsCard
        name="performance-catalogs"
        title={t`Catalogs and artwork`}
        holds="local"
      >
        <Select
          label={t`Catalog lookahead (approximate rows)`}
          help={t`Fetch upcoming rows in the direction you browse. Zero disables speculative row requests.`}
          options={numbers(PERFORMANCE_CHOICES.rows)}
          value={String(v.rows)}
          onValueChange={(n) => s.rows(Number(n))}
        />
        <Select
          label={t`Artwork to preload per row`}
          options={numbers(PERFORMANCE_CHOICES.artwork)}
          value={String(v.artwork)}
          onValueChange={(n) => s.artwork(Number(n))}
        />
        <Select
          label={t`Background request limit`}
          help={t`Maximum simultaneous speculative tasks. Visible requests are not delayed.`}
          options={numbers([1, 2, 3, 4, 5, 6])}
          value={String(v.concurrency)}
          onValueChange={(n) => s.concurrency(Number(n))}
        />
        <Switch
          side="right"
          label={t`Virtualise distant rows`}
          help={t`Release rows far from the screen while retaining their data and position.`}
          value={v.virtualize}
          onValueChange={s.virtualize}
        />
        <Select
          label={t`Artwork quality`}
          options={[
            { value: '2', label: t`High` },
            { value: '1.5', label: t`Adaptive` },
            { value: '1', label: t`Optimised` },
          ]}
          value={String(v.ratio)}
          onValueChange={(n) => s.ratio(Number(n))}
        />
        <Select
          label={t`Browsing effects`}
          options={[
            { value: 'full', label: t`Full` },
            { value: 'reduced', label: t`Reduced` },
            { value: 'minimal', label: t`Minimal` },
          ]}
          value={v.effects}
          onValueChange={(n) => s.effects(n as Effects)}
        />
        <Select
          label={t`Artwork cache budget per cache (MB)`}
          help={t`Limits encoded artwork and saved image URLs separately; decoded image memory is additional.`}
          options={numbers(PERFORMANCE_CHOICES.cacheMb)}
          value={String(v.cacheMb)}
          onValueChange={(n) => s.cacheMb(Number(n))}
        />
        <Select
          label={t`Rendered row margin (percent of viewport width)`}
          options={numbers(PERFORMANCE_CHOICES.renderMargin)}
          value={String(v.renderMargin)}
          onValueChange={(n) => s.renderMargin(Number(n))}
        />
      </SettingsCard>
      <SettingsCard
        name="performance-titles"
        title={t`Titles and episodes`}
        holds="local"
      >
        <Switch
          side="right"
          label={t`Prefetch focused titles`}
          help={t`Load details and the opening season after resting on a title, never stream versions.`}
          value={v.focus}
          onValueChange={s.focus}
        />
        <Select
          label={t`Focus delay (ms)`}
          options={numbers(PERFORMANCE_CHOICES.delay)}
          value={String(v.delay)}
          onValueChange={(n) => s.delay(Number(n))}
          disabled={!v.focus}
        />
        <Select
          label={t`Adjacent seasons per direction`}
          options={numbers(PERFORMANCE_CHOICES.adjacent)}
          value={String(v.adjacent)}
          onValueChange={(n) => s.adjacent(Number(n))}
        />
        <Select
          label={t`Watched titles to prepare on Home`}
          options={numbers(PERFORMANCE_CHOICES.homeTitles)}
          value={String(v.homeTitles)}
          onValueChange={(n) => s.homeTitles(Number(n))}
        />
      </SettingsCard>
      <SettingsCard name="performance-v3" title={t`Low-latency browsing`} holds="local">
        <Switch side="right" label={t`Fast directional navigation`}
          value={v.fastNavigation} onValueChange={s.fastNavigation} />
        <Switch side="right" label={t`Compact long rows`}
          help={t`Keep fewer offscreen elements while preserving scroll position.`}
          value={v.compactRows} onValueChange={s.compactRows} />
        <Switch side="right" label={t`Progressive title rendering`}
          value={v.progressiveDetails} onValueChange={s.progressiveDetails} />
        <Select label={t`Predictive titles ahead`} value={String(v.predictiveTitles)}
          options={numbers(PERFORMANCE_CHOICES.predictiveTitles)} onValueChange={(n) => s.predictiveTitles(Number(n))} />
        <Select label={t`Metadata freshness (minutes)`}
          help={t`Reuse cached details while fresh. Watch-state changes still invalidate cached data. Zero uses the original policy.`}
          value={String(v.metadataMinutes)} options={numbers(PERFORMANCE_CHOICES.metadataMinutes)}
          onValueChange={(n) => s.metadataMinutes(Number(n))} />
        <Switch side="right" label={t`Adapt to frame pressure`}
          help={t`Temporarily reduce speculative work and artwork processing when browsing is under load.`}
          value={v.adaptive} onValueChange={s.adaptive} />
      </SettingsCard>
      <SettingsCard name="performance-v44" title={t`Compositor catalog rendering`} holds="local">
        <Select label={t`Catalog rendering mode`} value={compositor}
          help={t`Keep scrolling smooth by pacing artwork updates and delaying offscreen row removal. Visible and focused rows are always prioritised.`}
          options={[
            { value: 'standard', label: t`Standard (compatibility)` },
            { value: 'adaptive', label: t`Adaptive compositor` },
            { value: 'compositor', label: t`Compositor preferred` },
          ]}
          onValueChange={(v) => setCompositor(v as typeof compositor)} />
      </SettingsCard>
      <ExperimentalFeatures />
      <PerformanceDiagnostics />
    </>
  );
}

function snapshot() {
  return {
    at: new Date().toISOString(),
    memory: getMemory(),
    limits: getLimits(),
    queue: background.stats(),
    artwork: drawnCacheStats(),
    savedImages: imageCacheStats(),
    capture: captureStats(),
    startup: startupStats(),
    snapshots: {...snapshotStats(),...homeQueueStats()},
  };
}

function PerformanceDiagnostics() {
  const [data, setData] = React.useState(snapshot);
  React.useEffect(() => {
    const timer = setInterval(() => setData(snapshot()), 1500);
    return () => clearInterval(timer);
  }, []);
  const labels = { unknown: t`Unknown`, normal: t`Normal`, elevated: t`Elevated`, pressure: t`Pressure` };
  const mb = (bytes: number) => (bytes / 1_000_000).toFixed(1);
  return (
    <SettingsCard name="performance-diagnostics" title={t`Performance diagnostics`} holds="local">
      <div className="space-y-2 text-sm">
        <p>{t`WebView to first Home frame (ms)`}: {data.startup.webviewHomeFirstFrameMs ?? '—'}</p>
        <p>{t`WebView to Home data (ms)`}: {data.startup.webviewHomeDataFrameMs ?? '—'}</p>
        <p>{t`Horizontal scroll p95 (ms)`}: {data.capture?.horizontalGlides.p95Ms ?? '—'}</p>
        <p>{t`Vertical scroll p95 (ms)`}: {data.capture?.verticalGlides.p95Ms ?? '—'}</p>
        <p>{t`Snapshot rows restored this session`}: {data.snapshots.restored}</p>
        <p>{t`Snapshot jobs waiting`}: {data.snapshots.pending}</p>
        <p>{t`Memory pressure`}: {labels[data.memory.level]}</p>
        <p>{t`Available system memory (MB)`}: {data.memory.sample ? mb(data.memory.sample.available) : '—'}</p>
        <p>{t`Active background tasks`}: {data.queue.running} / {data.limits.concurrency}</p>
        <p>{t`Pending background tasks`}: {data.queue.pending} / {data.limits.pending}</p>
        <p>{t`Processed artwork (MB)`}: {mb(data.artwork.bytes)} / {data.limits.cacheMb}</p>
        <p>{t`Saved image URLs`}: {data.savedImages.entries} / {data.limits.urlLimit}</p>
        <p>{t`Browsing capture`}: {data.capture?.active ? t`Recording` : data.capture ? t`Finished` : t`Not started`}</p>
        <p>{t`Peak rendered catalog rows`}: {data.capture?.peakRows ?? '—'}</p>
        <p>{t`Frame interval p95 (ms)`}: {data.capture?.frameIntervals.p95Ms ?? '—'}</p>
        <p>{t`Slow frames (over 33 ms)`}: {data.capture?.slowFrameShare == null ? '—' : `${data.capture.slowFrameShare}%`}</p>
        <p>{t`Catalog request p95 (ms)`}: {data.capture?.catalog.p95Ms ?? '—'}</p>
        <p>{t`Title request p95 (ms)`}: {data.capture?.title.p95Ms ?? '—'}</p>
        <p>{t`Season request p95 (ms)`}: {data.capture?.seasons.p95Ms ?? '—'}</p>
        <p>{t`Episode request p95 (ms)`}: {data.capture?.episodes.p95Ms ?? '—'}</p>
        <p>{t`Peak rendered elements`}: {data.capture?.peakElements ?? '—'}</p>
        <p>{t`Focus to frame p95 (ms)`}: {data.capture?.focusToFrame.p95Ms ?? '—'}</p>
        <p>{t`Title to frame p95 (ms)`}: {data.capture?.titleToFrame.p95Ms ?? '—'}</p>
        <p>{t`Episodes to frame p95 (ms)`}: {data.capture?.episodesToFrame.p95Ms ?? '—'}</p>
        <p>{t`Long tasks`}: {data.capture?.longTasks.count ?? '—'}</p>
        <p>{t`Frame pressure`}: {data.memory.busy ? t`Elevated` : t`Normal`}</p>
        <p>{t`Effective catalog lookahead`}: {data.limits.rows}</p>
      </div>
      <Button data-performance-action onClick={() => { startCapture(); setData(snapshot()); }}>
        {t`Start 60-second browsing capture`}
      </Button>
      <Button data-performance-action onClick={() => appBridge()?.send({
        type: 'save-file', name: 'aiostreams-performance.json', mime: 'application/json',
        text: JSON.stringify(snapshot(), null, 2),
      })} disabled={!appBridge()}>
        {t`Export performance diagnostics`}
      </Button>
    </SettingsCard>
  );
}

function ExperimentalFeatures() {
  const [calendar, setCalendar] = useSetting(settings.experimental.releaseCalendar);
  const [completion, setCompletion] = useSetting(settings.experimental.completion);
  const [stats, setStats] = useSetting(settings.experimental.localStatistics);
  const [dimming, setDimming] = useSetting(settings.experimental.watchedDimming);
  const [seriesSound,setSeriesSound]=useSetting(settings.experimental.seriesSound);
  const [mappings,setMappings]=useSetting(settings.experimental.remoteMappings);
  const [handoff,setHandoff]=useSetting(settings.experimental.deviceHandoff);
  const [remote,setRemote]=useSetting(settings.experimental.connectedRemote);
  const [multi,setMulti]=useSetting(settings.experimental.multiscreen);
  const [quality,setQuality]=useSetting(settings.experimental.playbackQualityStats);
  const android=appBridge()?.platform==='android';
  const tv=!!currentHost().tv;
  const [editKeys,setEditKeys]=React.useState(false);
  return <><SettingsCard name="experimental-features" title={t`Experimental features`} holds="local"
    description={t`These switches apply only to this installation and are excluded from App Sync.`}>
    <Switch side="right" label={t`Release calendar enhancements`} value={calendar} onValueChange={setCalendar} />
    <Switch side="right" label={t`Series completion indicators`} value={completion} onValueChange={setCompletion} />
    <Switch side="right" label={t`Local playback statistics`} help={t`Record approximate active viewing time on this device only. No title names or stream URLs are recorded.`} value={stats} onValueChange={setStats} />
    <Switch side="right" label={t`Dim watched posters`} value={dimming} onValueChange={setDimming} />
    {android&&<Switch side="right" label={t`Per-series sound processing`} help={t`Save independent audio boost, dialogue boost and night mode for a series without changing global defaults.`} value={seriesSound} onValueChange={setSeriesSound}/>}
    {tv&&<Switch side="right" label={t`Custom remote mappings`} help={t`Remap keys received by the app. System-reserved buttons cannot be intercepted.`} value={mappings} onValueChange={setMappings}/>}
    {tv&&mappings&&<Button size="sm" intent="gray-outline" onClick={()=>setEditKeys(!editKeys)}>{editKeys?t`Close remote mappings`:t`Edit remote mappings`}</Button>}
    <Switch side="right" label={t`Device handoff`} help={t`Stop local playback only when the destination reports that playback is advancing.`} value={handoff} onValueChange={setHandoff}/>
    <Switch side="right" label={t`Connected-device controls`} value={remote} onValueChange={setRemote}/>
    {remote&&<Button size="sm" intent="gray-outline" onClick={()=>openRemote()}>{t`Open device controls`}</Button>}
    {android&&tv&&<Switch side="right" label={t`Dual-stream Live TV`} help={t`Use the current channel and a second direct stream. Requires two provider connections and compatible hardware decoders.`} value={multi} onValueChange={setMulti}/>}
    <Switch side="right" label={t`Playback quality statistics`} help={t`Record local aggregate playback starts, buffering and errors without title names or URLs.`} value={quality} onValueChange={setQuality}/>
  </SettingsCard>{tv&&mappings&&editKeys&&<ShortcutSettings/>}</>;
}
