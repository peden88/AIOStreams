import React from 'react';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { BiMinus, BiPlus } from 'react-icons/bi';
import { Button } from '@aiostreams/ui/button';
import { Modal } from '@aiostreams/ui/modal';
import { useQuery } from '@tanstack/react-query';
import { createLive, useLive } from '@/lib/live-value';
import { useRestoreFocus } from '@/lib/input';
import { useSession } from '@/lib/jellyfin/session';
import { loadReleaseSeries, loadReleaseEpisodes, useReleaseOffsets } from '@/lib/jellyfin/use-release-offsets';
import { findOffset, releasePosition, seriesOf, shiftedDate, MAX_RELEASE_OFFSET } from '@/lib/jellyfin/release-offsets';
import type { BaseItemDto } from '@/lib/jellyfin/types';
import { dayLabel, episodeCode } from '@/lib/format';

const opening = createLive<BaseItemDto | null>(null);
export const openReleaseOffset = (item: BaseItemDto) => opening.set(item);
const close = () => opening.set(null);

export function ReleaseOffsetDialog() {
  const item = useLive(opening);
  const restore = useRestoreFocus(!!item);
  return (
    <Modal
      data-ui="dialog"
      data-name="release-offset"
      open={!!item}
      onOpenChange={next => !next && close()}
      onCloseAutoFocus={restore}
      title={t`Release offset`}
      description={item?.Type === 'Series' ? item.Name ?? undefined : item?.SeriesName ?? undefined}
      contentClass="max-w-lg"
    >
      {item && <OffsetPicker key={seriesOf(item)} item={item} />}
    </Modal>
  );
}

function OffsetPicker({ item }: { item: BaseItemDto }) {
  const { client, user } = useSession();
  const { offsets, set } = useReleaseOffsets();
  const id = seriesOf(item)!;
  const info = useQuery({
    queryKey: ['jf', client.base, user.Id, 'release-offset-preview', id],
    queryFn: async ({ signal }) => {
      const [series, episodes] = await Promise.all([
        loadReleaseSeries(client, user.Id!, id, signal),
        loadReleaseEpisodes(client, user.Id!, id, signal),
      ]);
      return { series, episodes };
    },
  });
  const series = info.data?.series ?? (item.Type === 'Series' ? item : undefined);
  const current = (series ? findOffset(offsets, series) : findOffset(offsets, id))?.days ?? 0;
  // Keep a user's edits if the asynchronous preview arrives while they are selecting.
  const [draft, setDraft] = React.useState<number>();
  const days = draft ?? current;
  const preview = series && info.data
    ? releasePosition({ series, episodes: info.data.episodes, offset: { series, days: 0 } }).item
    : undefined;
  const original = preview?.PremiereDate;
  const adjusted = original && shiftedDate(original, days);
  const save = () => {
    if (!series) return;
    set(series, days);
    close();
  };
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-[--muted]"><Trans>Shift this series’ episode release dates on this device. Negative days bring releases forward; positive days delay them. Your watch history is unchanged.</Trans></p>
      <div className="flex items-center justify-center gap-5">
        <Button aria-label={t`One day earlier`} intent="white-outline" disabled={days <= -MAX_RELEASE_OFFSET} onClick={() => setDraft(Math.max(-MAX_RELEASE_OFFSET, days - 1))}><BiMinus /></Button>
        <div className="min-w-[8rem] text-center" aria-live="polite">
          <div className="text-2xl font-semibold tabular-nums">{days > 0 ? '+' : ''}{days}</div>
          <div className="text-sm text-[--muted]">{days === 0 ? t`Original schedule` : days < 0 ? t`Days earlier` : t`Days later`}</div>
        </div>
        <Button aria-label={t`One day later`} intent="white-outline" disabled={days >= MAX_RELEASE_OFFSET} onClick={() => setDraft(Math.min(MAX_RELEASE_OFFSET, days + 1))}><BiPlus /></Button>
      </div>
      {original && adjusted && preview && (
        <div className="rounded-lg bg-[--surface] p-3 text-sm">
          <div className="font-medium">{episodeCode(preview.ParentIndexNumber, preview.IndexNumber)} · {preview.Name}</div>
          <div className="flex justify-between gap-3"><Trans>Metadata release</Trans><span>{dayLabel(original)}</span></div>
          <div className="flex justify-between gap-3"><Trans>Adjusted release</Trans><span>{dayLabel(adjusted)}</span></div>
        </div>
      )}
      {!series && info.isError && <p className="text-sm text-[--muted]"><Trans>Could not load this series. Try again.</Trans></p>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button intent="white-outline" onClick={() => setDraft(0)}><Trans>Reset</Trans></Button>
        <Button intent="white-outline" onClick={close}><Trans>Cancel</Trans></Button>
        <Button disabled={!series || info.isPending} onClick={save}><Trans>Save</Trans></Button>
      </div>
    </div>
  );
}
