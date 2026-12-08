import React from 'react';
import { t } from '@lingui/core/macro';
import { StableMediaRow } from './stable-media-row';
import { ReleaseStatusBadge } from '@/components/media/release-status-badge';
import { settings, useSetting } from '@/lib/settings';
import { WideCard } from '@/components/media/cards';
import { ItemMenu } from '@/components/media/item-menu';
import { useSession } from '@/lib/jellyfin/session';
import { usePinnedSchedules } from '@/lib/jellyfin/use-pinned-shows';
import { pinnedStatus, sortPinnedShows } from '@/lib/jellyfin/pinned-shows';
import { useReleaseOffsets } from '@/lib/jellyfin/use-release-offsets';
import { useNow } from '@/features/live-tv/live-tv';
import { usePageShown } from '@/lib/page-shown';
import { landscapeUrls } from '@/lib/artwork/urls';
import { itemSubtitle, itemTitle, progressOf, ticksToMs } from '@/lib/format';
import { itemPath, navigate, versionsPath } from '@/lib/paths';
import { useStraightPlay, useVersionPicker } from '@/features/versions/version-picker';

/** Isolated clock and subscriptions: countdown ticks don't redraw Home or
 * its unrelated catalogues. A series keeps its key as episodes change. */
export function PinnedShowsRow() {
  const shown = usePageShown();
  const [sort] = useSetting(settings.interface.pinnedSort);
  const { client } = useSession();
  const { pins, schedules, loading } = usePinnedSchedules(shown);
  const { offsets } = useReleaseOffsets();
  const now = useNow(30_000, shown && pins.length > 0);
  const picker = useVersionPicker();
  const straight = useStraightPlay();
  const byId = React.useMemo(() => new Map(schedules?.map(s => [s.offset.series.Id, s])), [schedules]);
  const cards = React.useMemo(() => pins.map(pin => {
    const schedule = byId.get(pin.Id);
    return { pin, schedule, series: schedule?.series ?? pin, status: pinnedStatus(schedule, offsets, now) };
  }), [pins, byId, offsets, now]);
  const ordered = React.useMemo(() => sortPinnedShows(cards, sort), [cards, sort]);
  const ready = cards.filter(card => card.status.kind === 'ready').length;
  if (!pins.length) return null;
  return (
    <StableMediaRow id="pinned-shows" shown={shown} shape="wide" stableCards title={
      <>
        {t`Pinned Shows`}
        {(ready > 0 || (!loading && schedules?.length === pins.length)) && <span className={ready > 0 ? "ms-2 text-sm font-medium text-green-400" : "ms-2 text-sm font-medium text-[--muted]"} data-ui="pinned-ready-count">{t`${ready} ready`}</span>}
      </>
    }>
      {ordered.map(({ pin, schedule, series, status }) => (
        <ItemMenu key={pin.Id} item={series}>
          <WideCard
            focusAddress={`pinned:${pin.Id}`}
            unavailable={status.kind !== 'ready'}
            image={width => landscapeUrls(client, series, { maxWidth: width })}
            title={itemTitle(series)}
            subtitle={status.episode ? itemSubtitle(status.episode) : itemSubtitle(series)}
            badgeSide="end"
            badge={<ReleaseStatusBadge pinned status={status} loading={loading} />}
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
      ))}
    </StableMediaRow>
  );
}
