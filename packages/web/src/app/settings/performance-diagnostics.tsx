import { clearPlaybackSample, playbackSample } from '@/lib/performance/playback-sample';
import { settings, useSetting } from '@/lib/settings';
import React from 'react';
import { t } from '@lingui/core/macro';
import { Button } from '@aiostreams/ui/button';
import { appBridge } from '@/lib/hosts/shell/bridge';
import { usePageShown } from '@/lib/page-shown';
import { captureStats, startCapture, stopCapture } from '@/lib/performance/capture';
import { playerTimings } from '@/lib/performance/player-input';
import { background } from '@/lib/performance';
import { homeQueueStats } from '@/lib/performance/home-idle';
import type { MemorySample } from '@/lib/performance/policy';
import { drawnUsage } from '@/lib/artwork/drawn';
import { artworkJobs } from '@/lib/artwork/shrink';
import { imageLookups } from '@/lib/cache/images';
import { SettingsCard } from './_components/settings-card';

const ms = (value?: number | null) => value == null ? '—' : value + ' ms';
const mib = (bytes?: number) => bytes == null ? '—' : Math.round(bytes / 1048576) + ' MiB';

export function PerformanceDiagnostics() {
  const page = usePageShown();
  const [memory, setMemory] = React.useState<MemorySample>();
  const [, refresh] = React.useReducer((i: number) => i + 1, 0);
  const stats = captureStats();
  const active = !!stats?.active;
  React.useEffect(() => {
    if (!page) return;
    const bridge = appBridge();
    const unsubscribe = bridge?.subscribe(message => {
      if (message.type === 'performance-memory') setMemory(message);
    });
    const sample = () => bridge?.send({ type: 'performance-memory' });
    sample();
    const timer = setInterval(sample, 5000);
    return () => { clearInterval(timer); unsubscribe?.(); };
  }, [page]);
  React.useEffect(() => {
    if (!active || !page) return;
    const timer = setInterval(refresh, 1000);
    return () => clearInterval(timer);
  }, [active, page]);
  const jobs = background.stats();
  const home = homeQueueStats();
  const [metrics] = useSetting(settings.performance.playbackMetrics);
  React.useEffect(() => { if (!metrics) clearPlaybackSample(); }, [metrics]);
  const video = metrics && playbackSample();
  const entries = [
    [t`Focus to next frame (median / p95)`, [ms(stats?.focusToFrame.p50Ms), ms(stats?.focusToFrame.p95Ms)].join(' / ')],
    [t`Title ready (median)`, ms(stats?.titleToFrame.p50Ms)],
    [t`Episodes ready (median)`, ms(stats?.episodesToFrame.p50Ms)],
    [t`Encoded artwork in use / budget`, mib(drawnUsage().bytes) + ' / ' + mib(drawnUsage().budget)],
    [t`Browsing frames over 33.4 ms`, stats?.slowFrameShare == null ? '—' : stats.slowFrameShare + '%'],
    [t`Artwork cache hits / sampled lookups`, stats ? stats.artworkHits + ' / ' + stats.artworkLookups : '—'],
    [t`Artwork jobs now / peak per queue`, (artworkJobs() + imageLookups()) + ' / ' + (stats?.peakArtwork ?? '—')],
    [t`Background tasks waiting / running`, (home.pending + jobs.pending) + ' / ' + (Number(home.active) + jobs.running)],
    [t`Android heap in use`, mib(memory?.heap)],
    [t`Device memory available`, mib(memory?.available)],
    [t`Player focus / open / close (session medians)`, (['focus', 'open', 'close'] as const)
      .map(phase => ms((playerTimings(false, phase) ?? playerTimings(true, phase))?.frame)).join(' / ')],
    ...(video ? [
      [t`Play to version ready`, ms(video.source)],
      [t`Play to player load`, ms(video.load)],
      [t`Play to tracks / file ready`, ms(video.tracks) + ' / ' + ms(video.loaded)],
      [t`Play to first frame`, ms(video.frame)],
      [t`Next episode to first frame`, ms(video.transition)],
      ...(video.reusedStream === undefined ? [] : [
        [t`Prepared episode source`, video.reusedStream ? t`Reused engine stream` : t`Direct link`],
        [t`Prepared video data reused`, video.episodeBytes == null ? '—' : Math.round(video.episodeBytes / 1024) + ' KiB'],
        [t`Video vs audio clock (estimated median)`, ms(video.episodeClockMs)],
      ]),
      [t`Video / audio decoder initialisation`, ms(video.videoDecoder) + ' / ' + ms(video.audioDecoder)],
      [t`Subtitle setup (synchronous)`, ms(video.subtitleSetup)],
      [t`Rebuffers / time waiting`, video.stalls + ' / ' + ms(video.stalledMs)],
      [t`Peak sampled Android heap`, mib(video.peakHeap)],
    ] : []),
  ];
  return (
    <SettingsCard name="tv-diagnostics" title={t`Performance diagnostics`} holds="local"
      description={t`Start a 60-second sample, browse and return here. Timings use frame callbacks. Only numbers are kept in memory.`}>
      <Button size="sm" intent="gray-subtle" onClick={() => {
        if (active) stopCapture();
        else startCapture();
        refresh();
      }}>
        {active ? t`Stop sample` : t`Start performance sample`}
        {active && ' (' + stats?.secondsRemaining + ' s)'}
      </Button>
      <dl className="space-y-2 text-sm">
        {entries.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-3">
            <dt>{label}</dt><dd className="shrink-0 tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
    </SettingsCard>
  );
}
