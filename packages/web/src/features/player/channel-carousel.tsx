import React from 'react';
import { Trans } from '@lingui/react/macro';
import { cn } from '@aiostreams/ui/core/styling';
import { CachedImage } from '@/components/cached-image';
import { airingAt, airedShare, useNow, useSchedules } from '@/features/live-tv/live-tv';
import { useLatest } from '@/hooks/use-latest';
import { posterUrl } from '@/lib/artwork/urls';
import { airTime } from '@/lib/format';
import { useSession } from '@/lib/jellyfin/session';
import type { BaseItemDto } from '@/lib/jellyfin/types';
import { settings, useSetting } from '@/lib/settings';
import { channelStep, carouselIndices } from './channel-carousel-policy';
import type { LiveChannel } from './live';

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
  return (
    <div data-ui="live-channel-carousel" role="region"
      className="absolute inset-x-0 bottom-0 z-30 bg-gradient-to-t from-black via-black/85 to-transparent px-6 pb-6 pt-12 text-white">
      <div className="mb-3 flex items-center justify-between text-sm font-semibold">
        {selection.mode === 'browse' ? <Trans>Browse channels</Trans> : <Trans>Switching channel</Trans>}
        {selection.mode === 'browse' && <span className="text-white/70"><Trans>Left / right to browse · OK to tune · Back to close</Trans></span>}
      </div>
      <div className="flex justify-center gap-3">
        {window.map((c) => {
          const programme = airingAt(schedules.get(c.Id!) ?? [], now) ??
            (c.CurrentProgram && airingAt([c.CurrentProgram], now));
          const logo = posterUrl(client, c, { maxWidth: 160 });
          const active = c.Id === selection.id;
          return (
            <button key={c.Id} type="button" tabIndex={-1} aria-pressed={active}
              onClick={() => onSelect(c)}
              className={cn('min-w-0 max-w-72 flex-1 rounded-xl border-2 bg-black/80 p-3 text-start', active ? 'border-white' : 'border-white/20')}>
              <div className="flex items-center gap-2">
                {logo && <CachedImage src={logo} alt="" className="size-10 shrink-0 object-contain" />}
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold">{c.ChannelNumber} {c.Name}</div>
                  {c.Id === playingId && <div className="text-xs text-green-400"><Trans>Now playing</Trans></div>}
                </div>
              </div>
              <div className="mt-2 truncate text-sm">{programme?.Name ?? <Trans>No programme information</Trans>}</div>
              <div className="mt-1 text-xs text-white/60">
                {programme?.StartDate && programme.EndDate ? `${airTime(programme.StartDate)} – ${airTime(programme.EndDate)}` : ' '}
              </div>
              <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/20">
                <div className="h-full bg-white" style={{ width: `${programme ? airedShare(programme, now) * 100 : 0}%` }} />
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
