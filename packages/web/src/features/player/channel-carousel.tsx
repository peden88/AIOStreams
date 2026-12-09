import React from 'react';
import { Trans } from '@lingui/react/macro';
import { t } from '@lingui/core/macro';
import { LuStar } from 'react-icons/lu';
import { cn } from '@aiostreams/ui/core/styling';
import { CachedImage } from '@/components/cached-image';
import { airingAt, airedShare, useNow, useSchedules } from '@/features/live-tv/live-tv';
import { useLatest } from '@/hooks/use-latest';
import { posterUrl } from '@/lib/artwork/urls';
import { airTime } from '@/lib/format';
import { useSession } from '@/lib/jellyfin/session';
import type { BaseItemDto } from '@/lib/jellyfin/types';
import { settings, useSetting } from '@/lib/settings';
import { channelStep, carouselIndices, carouselProgrammeInfo } from './channel-carousel-policy';
import type { LiveChannel } from './live';
import { currentHost } from '@/lib/hosts';
import { supportsEpisodeCarousel } from '@/lib/performance/episode-carousel';
import { LIVE_HEIGHT, LIVE_GRADIENT } from './carousel-layout';

type Selection = { id: string; mode: 'browse' | 'zap' };

/** Highlight and tune are separate actions. Rapid channel steps only tune the final target. */
export function useChannelCarousel(itemId: string, channel: LiveChannel | undefined, enabled: boolean) {
  const [carousel] = useSetting(settings.controls.channelCarousel);
  const [delay] = useSetting(settings.controls.channelDelay);
  const [timeout] = useSetting(settings.controls.channelTimeout);
  const [banner] = useSetting(settings.controls.channelBanner);
  const [selection, setSelection] = React.useState<Selection | null>(null);
  const pending = React.useRef<Selection | null>(null);
  const timer = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const latest = useLatest({ itemId, channel, enabled });
  const cancel = React.useCallback(() => {
    clearTimeout(timer.current);
    pending.current = null;
    setSelection(null);
  }, []);
  React.useEffect(() => () => {
    clearTimeout(timer.current);
    pending.current = null;
  }, [itemId, enabled]);
  const choose = (sign: number, mode: Selection['mode']) => {
    if (!enabled || !channel?.step || (mode === 'browse' && !carousel)) return false;
    const lineup = channel.lineup;
    const from = pending.current?.id ?? itemId;
    const index = lineup.findIndex((c) => c.Id === from);
    if (index < 0) return false;
    const target = lineup[channelStep(index, sign, lineup.length)];
    if (!target?.Id) return false;
    clearTimeout(timer.current);
    const next = { id: target.Id, mode };
    pending.current = next;
    setSelection(next);
    const commit = () => {
      const current = latest.current;
      if (pending.current !== next || !current.enabled || current.itemId !== itemId) return;
      const picked = current.channel?.lineup.find((c) => c.Id === next.id);
      cancel();
      if (picked) current.channel?.play(picked);
    };
    if (mode === 'zap') {
      if (delay === 0) commit();
      else timer.current = setTimeout(commit, delay);
    } else if (timeout > 0) {
      timer.current = setTimeout(cancel, timeout * 1000);
    }
    return true;
  };
  const selected = enabled && pending.current === selection ? selection : null;
  return {
    selection: selected && (selected.mode === 'browse' || banner) ? selected : null,
    active: !!selected,
    browse: (sign: number) => choose(sign, 'browse'),
    step: (sign: number) => choose(sign, 'zap'),
    close: () => {
      if (!pending.current) return false;
      cancel();
      return true;
    },
    confirm: () => {
      const picked = channel?.lineup.find((c) => c.Id === pending.current?.id);
      if (!picked) return false;
      cancel();
      channel?.play(picked);
      return true;
    },
  };
}

/** Only the small channel window fetches EPG data; the playing video is untouched. */
export function ChannelCarousel({ lineup, selection, playingId, onSelect }: {
  lineup: BaseItemDto[];
  selection: Selection;
  playingId: string;
  onSelect(channel: BaseItemDto): void;
}) {
  const { client } = useSession();
  const selected = lineup.findIndex((c) => c.Id === selection.id);
  const window = carouselIndices(selected, lineup.length, selection.mode === 'zap' ? 1 : 5)
    .map((index) => lineup[index]);
  const now = useNow();
  const batches = [...new Set(carouselIndices(selected, lineup.length, selection.mode === 'zap' ? 1 : 5)
    .map(index => Math.floor(index / 20)))].sort((a, b) => a - b)
    .map(batch => lineup.slice(batch * 20, (batch + 1) * 20).map(c => c.Id!));
  const schedules = useSchedules(batches);
  // Keep the quick zap banner and other hosts as they were. The richer
  // browse view reuses this very same EPG response, including Overview.
  const [bannerDetails] = useSetting(settings.controls.channelBannerDetails);
  const zapDetails = selection.mode === 'zap' && supportsEpisodeCarousel(currentHost().name) && bannerDetails;
  const [storedHeight] = useSetting(settings.controls.liveCarouselHeight);
  const [storedOpacity] = useSetting(settings.controls.liveCarouselOpacity);
  const enhanced = selection.mode === 'browse' && supportsEpisodeCarousel(currentHost().name);
  const height = enhanced ? storedHeight : 0;
  const opacity = enhanced ? storedOpacity : 0;
  const compact = !!height && height <= 30;
  const information = window.map(c => carouselProgrammeInfo(schedules.get(c.Id!) ?? [], c.CurrentProgram, now));
  const selectedInfo = information[window.findIndex(c => c.Id === selection.id)];
  const preview = selectedInfo?.current ?? selectedInfo?.next;
  const minutes = selectedInfo?.remainingMinutes;
  return (
    <div data-ui="live-channel-carousel" role="region"
      className={cn('absolute inset-x-0 bottom-0 z-30 bg-gradient-to-t px-6 text-white',
        LIVE_GRADIENT[opacity], LIVE_HEIGHT[height],
        height && 'flex flex-col justify-end', enhanced ? compact ? 'pb-2 pt-2' : 'pb-3 pt-8' : 'pb-6 pt-12')}>
      <div className={cn("flex items-center justify-between text-sm font-semibold", enhanced ? compact ? "mb-1" : "mb-2" : "mb-3")}>
        {selection.mode === 'browse' ? <Trans>Browse channels</Trans> : <Trans>Switching channel</Trans>}
        {selection.mode === 'browse' && <span className="text-white/70"><Trans>Left / right to browse · OK to tune · Back to close</Trans></span>}
      </div>
      <div className={cn("flex justify-center gap-3", height && "flex-1 items-stretch", compact && "gap-2")}>
        {window.map((c, i) => {
          const info = information[i];
          const programme = enhanced || zapDetails ? info.current : airingAt(schedules.get(c.Id!) ?? [], now) ??
            (c.CurrentProgram && airingAt([c.CurrentProgram], now));
          const logo = posterUrl(client, c, { maxWidth: 160 });
          const active = c.Id === selection.id;
          const playing = c.Id === playingId;
          return (
            <button key={c.Id} type="button" tabIndex={-1} aria-pressed={active}
              onClick={() => onSelect(c)}
              data-current={enhanced && playing || undefined}
              className={cn('min-w-0 max-w-72 flex-1 rounded-xl border-2 bg-black/80 text-start',
                height && 'flex flex-col justify-center', enhanced ? compact ? 'p-1.5' : 'p-2' : 'p-3', active ? 'border-white' : enhanced && playing ? 'border-green-500' : 'border-white/20',
                enhanced && playing && active && 'ring-2 ring-green-500 ring-inset')}>
              <div className={cn("flex items-center gap-2", enhanced && (compact ? "min-h-9" : height >= 40 ? "min-h-12" : "min-h-10"))}>
                {logo && <CachedImage src={logo} alt="" className={cn("shrink-0 object-contain", compact ? "size-7" : height >= 40 ? "size-12" : "size-10")} />}
                <div className="min-w-0">
                  <div className="flex min-w-0 items-center gap-1">
                    <div className="min-w-0 truncate text-sm font-semibold">{c.ChannelNumber} {c.Name}</div>
                    {(enhanced || zapDetails) && c.UserData?.IsFavorite && <LuStar className="size-3 shrink-0 fill-amber-400 text-amber-400" aria-label={t`Favourite`} />}
                  </div>
                  {enhanced ? <div data-ui="channel-carousel-playing" className="h-4 truncate text-xs leading-4 text-green-400" aria-hidden={!playing}>
                    {playing ? <Trans>Now playing</Trans> : '\u00a0'}
                  </div> : playing && <div className="text-xs text-green-400"><Trans>Now playing</Trans></div>}
                </div>
              </div>
              <div className={cn("truncate text-sm", compact ? "mt-1" : "mt-2")}>{programme?.Name ?? <Trans>No programme information</Trans>}</div>
              <div className="mt-1 text-xs text-white/60">
                {programme?.StartDate && programme.EndDate ? `${airTime(programme.StartDate)} – ${airTime(programme.EndDate)}` : ' '}
              </div>
              {(enhanced || zapDetails) && (
                <div data-ui="channel-carousel-next" className="mt-1 truncate text-xs text-white/85" title={info.next?.Name ?? undefined}>
                  <span className="text-white/60"><Trans>Next</Trans>{': '}</span>
                  {info.next?.StartDate ? <>{airTime(info.next.StartDate)}{' · '}{info.next.Name}</> : <Trans>No programme information</Trans>}
                </div>
              )}
              {zapDetails && info.remainingMinutes !== undefined && <div data-ui="channel-zap-remaining" className="mt-1 text-xs tabular-nums text-white/70">{t`${info.remainingMinutes} min remaining`}</div>}
              <div className={cn("h-1 overflow-hidden rounded-full bg-white/20", height && "w-full", compact ? "mt-1" : "mt-2")}>
                <div className={cn("h-full", enhanced && playing ? "bg-green-500" : "bg-white")} style={{ width: `${programme ? airedShare(programme, now) * 100 : 0}%` }} />
              </div>
            </button>
          );
        })}
      </div>
      {enhanced && (
        <div data-ui="channel-carousel-synopsis" className={cn("mx-auto w-full max-w-[90rem] flex-none border-t border-white/15", compact ? "mt-1 pt-1" : "mt-2 pt-2")}>
          <div className="flex items-center justify-between gap-2 text-sm font-semibold">
            <p className="min-w-0 truncate">
              {!selectedInfo?.current && selectedInfo?.next && <><Trans>Next</Trans>{' · '}</>}
              {preview?.Name ?? <Trans>No programme information</Trans>}
            </p>
            {minutes !== undefined && (
              <span className="shrink-0 text-xs tabular-nums text-white/70">
                {t`${minutes} min remaining`}
              </span>
            )}
          </div>
          {/* Two full 1.375em lines, even for short or missing EPG descriptions.
              A min-height below this would resize the entire anchored carousel. */}
          <p className="mt-0.5 line-clamp-2 h-[2.75em] overflow-hidden text-xs leading-snug text-white/85">
            {preview?.Overview?.trim() || <Trans>No synopsis available.</Trans>}
          </p>
        </div>
      )}
    </div>
  );
}
