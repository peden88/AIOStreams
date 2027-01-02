import { useAnimeAirtimes } from '@/lib/jellyfin/use-anime-airtimes';
import React from 'react';
import { t } from '@lingui/core/macro';
import { ReleaseStatusBadge } from '@/components/media/release-status-badge';
import { settings, useSetting } from '@/lib/settings';
import { StableMediaRow } from './stable-media-row';
import { WideCard } from '@/components/media/cards';
import { ItemMenu } from '@/components/media/item-menu';
import { HOME_ROW_LIMIT } from '@/lib/jellyfin/queries';
import { useSession } from '@/lib/jellyfin/session';
import { usePinnedSchedules } from '@/lib/jellyfin/use-pinned-shows';
import { pinnedReturnTarget, pinnedStatus, sortPinnedShows } from '@/lib/jellyfin/pinned-shows';
import { useReleaseOffsets } from '@/lib/jellyfin/use-release-offsets';
import { useNow } from '@/features/live-tv/live-tv';
import { usePageShown } from '@/lib/page-shown';
import { cardImages, landscapeUrls } from '@/lib/artwork/urls';
import { scheduledAiringLabel, itemSubtitle, itemTitle, progressOf, ticksToMs } from '@/lib/format';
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
  const airtimes = useAnimeAirtimes(cards.flatMap(({ status }) =>
    status.episode && (status.kind === 'countdown' || status.kind === 'waiting') ? [status.episode] : []),
    new Map(cards.map(({ pin, series }) => [pin.Id!, series])));
  const ordered = React.useMemo(() => sortPinnedShows(cards, sort).slice(0, HOME_ROW_LIMIT), [cards, sort]);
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
      const first = row.current?.querySelector<HTMLElement>('[data-href^="pinned:"]');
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
  const ready = ordered.filter(card => card.status.kind === 'ready').length;
  if (!pins.length) return null;
  return (
    <StableMediaRow id="pinned-shows" shown={shown} shape="wide" stableCards retainFirstCard rowRef={row} title={
      <>
        {t`Pinned Shows`}
        {(ready > 0 || (!loading && schedules?.length === pins.length)) && <span className={ready > 0 ? "ms-2 text-sm font-medium text-green-400" : "ms-2 text-sm font-medium text-[--muted]"} data-ui="pinned-ready-count">{t`${ready} ready`}</span>}
      </>
    }>
      {ordered.map(({ pin, series, status }) => {
        return (
        <ItemMenu key={pin.Id} item={series} pinnedActions={{
          pin,
          next: () => nextEpisode(pin),
          play: (episode, versions) => playPin(pin, episode, versions),
        }}>
          <WideCard
            focusAddress={`pinned:${pin.Id}`}
            adaptiveCaption={{ kind: 'pinned' }}
            unavailable={status.kind !== 'ready'}
            portraitImage={width => cardImages(client, series, 'poster', { maxWidth: width })}
            image={width => landscapeUrls(client, series, { maxWidth: width })}
            title={itemTitle(series)}
            subtitle={status.episode ? itemSubtitle(status.episode) : itemSubtitle(series)}
            meta={scheduledAiringLabel(airtimes.get(status.episode?.Id ?? ''))}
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
