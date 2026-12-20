import { plural, t } from '@lingui/core/macro';
import { BiCheck, BiPlay } from 'react-icons/bi';
import type { PinnedStatus } from '@/lib/jellyfin/pinned-shows';

export function ReleaseStatusBadge({ status, loading = false, pinned = false }: { status: PinnedStatus; loading?: boolean; pinned?: boolean }) {
  const days = status.kind === 'countdown' ? status.days : 0;
  const count = status.kind === 'ready' ? status.readyCount ?? 1 : 0;
  const label = (status.kind === 'ready' ? (pinned && count > 1
    ? plural(count, { one: '# episode available', other: '# episodes available' })
    : pinned && status.resume ? t`Resume episode` : t`Episode available`)
    : status.kind === 'caught-up' ? t`Caught up`
    : status.kind === 'waiting' ? t`Awaiting release`
    : status.kind === 'countdown' ? (status.days === 0 ? t`Today` : pinned && days === 1 ? t`Tomorrow` : t`${days}D`)
    : loading ? t`Loading` : t`TBA`);
  return (
    <span data-ui={pinned ? "pinned-show-status" : "release-status"} data-status={status.kind} aria-label={label} title={label}
      className={`flex min-w-10 items-center justify-center rounded-md px-2 py-1 text-sm font-bold text-white shadow-sm ${status.kind === 'ready' ? 'bg-green-700/90' : 'bg-black/70'}`}>
      {status.kind === 'ready' ? <>
        <BiPlay className="text-2xl" aria-hidden />
        {pinned && count > 1 ? <span>{t`${count} ready`}</span> :
          pinned && status.resume ? <span>{t`Resume`}</span> : null}
      </> : status.kind === 'caught-up' ? <><BiCheck className="me-1" aria-hidden />{label}</> : <span className="truncate">{label}</span>}
    </span>
  );
}
