import React from 'react';
import { t } from '@lingui/core/macro';
import { StableMediaRow } from './stable-media-row';
import { ReleaseStatusBadge, releaseChip, useReleaseChecks } from '@/components/media/release-status-badge';
import { completionSummary } from '@/lib/performance/release-centre';
import { findOffset } from '@/lib/jellyfin/release-offsets';
import { settings, useSetting } from '@/lib/settings';
import { WideCard } from '@/components/media/cards';
import { ItemMenu } from '@/components/media/item-menu';
import { useSession } from '@/lib/jellyfin/session';
import { usePinnedSchedules } from '@/lib/jellyfin/use-pinned-shows';
import { pinnedReturnTarget, pinnedStatus, sortPinnedShows } from '@/lib/jellyfin/pinned-shows';
import { useReleaseOffsets } from '@/lib/jellyfin/use-release-offsets';
import { useNow } from '@/features/live-tv/live-tv';
import { usePageShown } from '@/lib/page-shown';
import { landscapeUrls } from '@/lib/artwork/urls';
import { itemSubtitle, itemTitle, progressOf, ticksToMs } from '@/lib/format';
import type { BaseItemDto } from '@/lib/jellyfin/types';
import { useLatest } from '@/hooks/use-latest';
import { itemPath, navigate, versionsPath } from '@/lib/paths';
import { focusOn, inputCount, usingKeys } from '@/lib/input';
import { overlayOpen, remember } from '@/lib/input/focus';
import { usePlayback } from '@/lib/playback/session';
import { useStraightPlay, useVersionPicker } from '@/features/versions/version-picker';

type PinnedLaunch = {
  pinId: string;
  episodeId: string;
  left: boolean;
  launched: boolean;
  returning?: { input: number; until: number };
};

/** Isolated clock and subscriptions: countdown ticks don't redraw Home or
 * its unrelated catalogues. A series keeps its key as episodes change. */
export function PinnedShowsRow() {
  const shown = usePageShown();
  const [sort] = useSetting(settings.interface.pinnedSort);
  const [completion] = useSetting(settings.experimental.completion);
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
  const playback = usePlayback();
  const launch = React.useRef<PinnedLaunch | null>(null);
  const row = React.useRef<HTMLElement | null>(null);
  React.useEffect(() => {
    const pending = launch.current;
    if (!pending) return;
    if (playback && 'itemId' in playback && playback.itemId === pending.episodeId)
      pending.launched = true;
    if (!shown) {
      // Leaving Home again must not leave a deferred focus jump armed.
      if (pending.returning) launch.current = null;
      else pending.left = true;
      return;
    }
    if (!pending.left) return;
    if (!pending.launched) { launch.current = null; return; }
    pending.returning ??= { input: inputCount(), until: Date.now() + 15_000 };
    const returning = pending.returning;
    if (!usingKeys() || returning.input !== inputCount() || Date.now() > returning.until) {
      launch.current = null;
      return;
    }
    if (!pins.some(pin => pin.Id === pending.pinId)) { launch.current = null; return; }

    // The pinned schedule is refreshed after playback reporting stops. Wait
    // for confirmed watch state rather than treating an old cache as caught up.
    const target = pinnedReturnTarget(byId.get(pending.pinId), pending.episodeId, offsets, Date.now());
    if (!target) return;
    if (target === 'same') { launch.current = null; return; }

    let frame = 0;
    const reset = () => {
      if (launch.current !== pending) return;
      if (!usingKeys() || inputCount() !== returning.input || Date.now() > returning.until) {
        launch.current = null;
        return;
      }
      const active = document.activeElement;
      const origin = 'pinned:' + pending.pinId;
      // Do not steal focus from a different row, menu or a user who has
      // already continued navigating while the schedules were refreshing.
      if (overlayOpen() || (active && active !== document.body && !active.closest('[inert]') &&
        active.getAttribute('data-href') !== origin)) {
        launch.current = null;
        return;
      }
      const first = row.current?.querySelector<HTMLElement>('[data-row-index="0"] [data-href^="pinned:"]');
      if (!first || first.closest('[inert]') || !first.getClientRects().length) {
        frame = requestAnimationFrame(reset);
        return;
      }
      launch.current = null;
      if (active === first) return;
      focusOn(first);
      remember(first);
    };
    reset();
    return () => cancelAnimationFrame(frame);
  }, [shown, playback, byId, offsets, pins, ordered]);
  const latest = useLatest({ byId, offsets, pins });
  const nextEpisode = (pin: BaseItemDto) => {
    const current = latest.current;
    if (!current.pins.some(saved => saved.Id === pin.Id)) return undefined;
    const status = pinnedStatus(current.byId.get(pin.Id), current.offsets, Date.now());
    return status.kind === 'ready' ? status.episode : undefined;
  };
  const playPin = (pin: BaseItemDto, episode: BaseItemDto, versions = false) => {
    launch.current = usingKeys() && pin.Id && episode.Id
      ? { pinId: pin.Id, episodeId: episode.Id, left: false, launched: false }
      : null;
    const startMs = ticksToMs(episode.UserData?.PlaybackPositionTicks);
    if (!versions && straight(episode, startMs)) picker.play(episode, { startMs });
    else navigate(versionsPath(episode));
  };
  const ready = cards.filter(card => card.status.kind === 'ready').length;
  if (!pins.length) return null;
  return (
    <StableMediaRow id="pinned-shows" shown={shown} shape="wide" stableCards retainFirstCard rowRef={row} title={
      <>
        {t`Pinned Shows`}
        {(ready > 0 || (!loading && schedules?.length === pins.length)) && <span className={ready > 0 ? "ms-2 text-sm font-medium text-green-400" : "ms-2 text-sm font-medium text-[--muted]"} data-ui="pinned-ready-count">{t`${ready} ready`}</span>}
      </>
    }>
      {ordered.map(({ pin, series, status, schedule }) => {
        const summary = completion && schedule ? completionSummary(series as BaseItemDto & {Status?:string|null}, schedule.episodes, (findOffset(offsets, series) ?? findOffset(offsets,pin))?.days ?? 0, now) : undefined;
        const remaining = summary?.remaining ?? 0;
        return (
        <ItemMenu key={pin.Id} item={series} pinnedActions={{
          pin,
          next: () => nextEpisode(pin),
          play: (episode, versions) => playPin(pin, episode, versions),
        }}>
          <WideCard
            focusAddress={`pinned:${pin.Id}`}
            unavailable={status.kind !== 'ready'}
            image={width => landscapeUrls(client, series, { maxWidth: width })}
            title={itemTitle(series)}
            subtitle={[status.episode ? itemSubtitle(status.episode) : itemSubtitle(series), summary?.kind === 'completed' ? t`Completed` : summary?.kind === 'caught-up' ? t`Caught up` : remaining > 0 ? t`${remaining} released unwatched` : undefined].filter(Boolean).join(' · ')}
            badgeSide="end"
            badge={<ReleaseStatusBadge pinned status={status} loading={loading} />}
            progress={status.episode && progressOf(status.episode)}
            onClick={() => {
              launch.current = null;
              const episode = nextEpisode(pin);
              if (!episode) return navigate(itemPath(series));
              playPin(pin, episode);
            }}
          />
        </ItemMenu>
      );})}
    </StableMediaRow>
  );
}

export function useNativePins(enabled: boolean) {
  const [sort] = useSetting(settings.interface.pinnedSort);
  const { pins, schedules, loading } = usePinnedSchedules(enabled);
  const [completion] = useSetting(settings.experimental.completion);
  const {app,checks} = useReleaseChecks();
  const { offsets } = useReleaseOffsets();
  const now = useNow(30_000, enabled && pins.length > 0);
  const picker = useVersionPicker();
  const straight = useStraightPlay();
  // The menu can outlive a schedule refresh or removal of the row.
  const latest = useLatest({ pins, schedules, offsets });
  return React.useMemo(() => {
    const byId = new Map(schedules?.map(s => [s.offset.series.Id, s]));
    const ordered = sortPinnedShows(pins.map(pin => {
      const schedule = byId.get(pin.Id);
      return {pin, schedule, series:schedule?.series ?? pin, status:pinnedStatus(schedule,offsets,now)};
    }), sort);
    const ready = ordered.filter(c=>c.status.kind==='ready').length;
    // The enriched series can have a different identifier from the persisted pin.
    const currentStatus = (series: BaseItemDto) => pinnedStatus(
      byId.get(ordered.find(entry => entry.series.Id === series.Id)?.pin.Id ?? series.Id), offsets, Date.now());
    return { id:'pinned-shows', title:t`Pinned Shows`, readyLabel: ready || (!loading && schedules?.length === pins.length) ? t`${ready} ready` : '',
      items: ordered.map(({series,status,schedule,pin}) => {
        const summary = completion && schedule ? completionSummary(series as BaseItemDto & {Status?:string|null}, schedule.episodes, (findOffset(offsets, series) ?? findOffset(offsets,pin))?.days ?? 0, now) : undefined;
        const remaining = summary?.remaining ?? 0;
        const chip = releaseChip(status,{app,checks},loading,true);
        return {...series, nativeBadge:chip.text, nativeGreen:chip.green, nativePlay:status.kind==='ready',
          nativeProgress:status.episode ? progressOf(status.episode) ?? 0 : 0,
          nativeDetail:[status.episode ? itemSubtitle(status.episode) : itemSubtitle(series),summary?.kind==='completed'?t`Completed`:summary?.kind==='caught-up'?t`Caught up`:remaining>0?t`${remaining} released unwatched`:undefined].filter(Boolean).join(' · ')};
      }),
      pinnedActions(series: BaseItemDto) {
        const pin = ordered.find(entry => entry.series.Id === series.Id)?.pin;
        if (!pin) return;
        return {
          pin,
          next() {
            const current = latest.current;
            if (!current.pins.some(saved => saved.Id === pin.Id)) return;
            const schedule = current.schedules?.find(s => s.offset.series.Id === pin.Id);
            const status = pinnedStatus(schedule, current.offsets, Date.now());
            return status.kind === 'ready' ? status.episode : undefined;
          },
          play(episode: BaseItemDto, versions = false) {
            const startMs = ticksToMs(episode.UserData?.PlaybackPositionTicks);
            if (!versions && straight(episode, startMs)) picker.play(episode, { startMs });
            else navigate(versionsPath(episode));
          },
        };
      },
      chooseVersion(series: BaseItemDto) {
        const status = currentStatus(series);
        if (status.kind !== 'ready') return navigate(itemPath(series));
        picker.open(status.episode,{startMs:ticksToMs(status.episode.UserData?.PlaybackPositionTicks)});
      },
      select(series: BaseItemDto) {
        const status = currentStatus(series);
        if (status.kind !== 'ready') return navigate(itemPath(series));
        const startMs = ticksToMs(status.episode.UserData?.PlaybackPositionTicks);
        if (straight(status.episode, startMs)) picker.play(status.episode,{startMs});
        else navigate(versionsPath(status.episode));
      }
    };
  }, [pins,schedules,sort,offsets,now,picker,straight,app,checks,loading,completion,latest]);
}
