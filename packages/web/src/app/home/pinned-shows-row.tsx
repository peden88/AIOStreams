import React from 'react';
import { t } from '@lingui/core/macro';
import { BiPlay } from 'react-icons/bi';
import { MediaRow } from '@/components/media/media-row';
import { WideCard } from '@/components/media/cards';
import { ItemMenu } from '@/components/media/item-menu';
import { useSession } from '@/lib/jellyfin/session';
import { usePinnedSchedules } from '@/lib/jellyfin/use-pinned-shows';
import { pinnedStatus, type PinnedStatus } from '@/lib/jellyfin/pinned-shows';
import { useReleaseOffsets } from '@/lib/jellyfin/use-release-offsets';
import { useNow } from '@/features/live-tv/live-tv';
import { usePageShown } from '@/lib/page-shown';
import { landscapeUrls } from '@/lib/artwork/urls';
import { itemSubtitle, itemTitle, progressOf, ticksToMs } from '@/lib/format';
import { itemPath, navigate, versionsPath } from '@/lib/paths';
import { useStraightPlay, useVersionPicker } from '@/features/versions/version-picker';

function StatusBadge({ status, loading }: { status: PinnedStatus; loading: boolean }) {
  const days = status.kind === 'countdown' ? status.days : 0;
  const label = status.kind === 'ready' ? t`Episode available`
    : status.kind === 'waiting' ? t`Awaiting release`
    : status.kind === 'countdown' ? (status.days === 0 ? t`Today` : t`${days}D`)
    : loading ? t`Loading` : t`TBA`;
  return (
    <span data-ui="pinned-show-status" data-status={status.kind} aria-label={label} title={label}
      className={`flex min-w-10 items-center justify-center rounded-md px-2 py-1 text-sm font-bold text-white shadow-sm ${status.kind === 'ready' ? 'bg-green-700/90' : 'bg-black/70'}`}>
      {status.kind === 'ready' ? <BiPlay className="text-2xl" aria-hidden /> : label}
    </span>
  );
}

/** Isolated clock and subscriptions: countdown ticks don't redraw Home or
 * its unrelated catalogues. A series keeps its key as episodes change. */
export function PinnedShowsRow() {
  const shown = usePageShown();
  const { client } = useSession();
  const { pins, schedules, loading } = usePinnedSchedules(shown);
  const { offsets } = useReleaseOffsets();
  const now = useNow(30_000, shown && pins.length > 0);
  const picker = useVersionPicker();
  const straight = useStraightPlay();
  const byId = React.useMemo(() => new Map(schedules?.map(s => [s.offset.series.Id, s])), [schedules]);
  if (!pins.length) return null;
  return (
    <MediaRow id="pinned-shows" title={t`Pinned Shows`} shape="wide" stableCards>
      {pins.map(pin => {
        const schedule = byId.get(pin.Id);
        const series = schedule?.series ?? pin;
        const status = pinnedStatus(schedule, offsets, now);
        return (
          <ItemMenu key={pin.Id} item={series}>
            <WideCard
              focusAddress={`pinned:${pin.Id}`}
              unavailable={status.kind !== 'ready'}
              image={width => landscapeUrls(client, series, { maxWidth: width })}
              title={itemTitle(series)}
              subtitle={status.episode ? itemSubtitle(status.episode) : itemSubtitle(series)}
              badgeSide="end"
              badge={<StatusBadge status={status} loading={loading} />}
              progress={status.episode && progressOf(status.episode)}
              onClick={() => {
                const fresh = pinnedStatus(schedule, offsets, Date.now());
                if (fresh.kind !== 'ready') return navigate(itemPath(series));
                const { episode } = fresh;
                const startMs = ticksToMs(episode.UserData?.PlaybackPositionTicks);
                if (straight(episode, startMs)) picker.play(episode, { startMs });
                else navigate(versionsPath(episode));
              }}
            />
          </ItemMenu>
        );
      })}
    </MediaRow>
  );
}
