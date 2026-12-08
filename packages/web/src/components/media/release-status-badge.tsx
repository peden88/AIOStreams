import { t } from '@lingui/core/macro';
import { BiPlay } from 'react-icons/bi';
import type { PinnedStatus } from '@/lib/jellyfin/pinned-shows';

export function ReleaseStatusBadge({ status, loading = false, pinned = false }: { status: PinnedStatus; loading?: boolean; pinned?: boolean }) {
  const days = status.kind === 'countdown' ? status.days : 0;
  const label = status.kind === 'ready' ? t`Episode available`
    : status.kind === 'waiting' ? t`Awaiting release`
    : status.kind === 'countdown' ? (status.days === 0 ? t`Today` : t`${days}D`)
    : loading ? t`Loading` : t`TBA`;
  return (
    <span data-ui={pinned ? "pinned-show-status" : "release-status"} data-status={status.kind} aria-label={label} title={label}
      className={`flex min-w-10 items-center justify-center rounded-md px-2 py-1 text-sm font-bold text-white shadow-sm ${status.kind === 'ready' ? 'bg-green-700/90' : 'bg-black/70'}`}>
      {status.kind === 'ready' ? <BiPlay className="text-2xl" aria-hidden /> : <span className="truncate">{label}</span>}
    </span>
  );
}
