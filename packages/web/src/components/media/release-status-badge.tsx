import { plural, t } from '@lingui/core/macro';
import React from 'react';
import {useSession} from '@/lib/jellyfin/session';
import {storage} from '@/lib/storage';
import {releaseChecksKey,readReleaseChecks,RELEASE_CHECK_TTL} from '@/lib/performance/release-centre';
import { BiCheck, BiPlay } from 'react-icons/bi';
import type { PinnedStatus } from '@/lib/jellyfin/pinned-shows';
import {useSetting,settings} from '@/lib/settings';
import {currentHost} from '@/lib/hosts';
import {supportsPinnedShows} from '@/lib/jellyfin/pinned-shows';
let cache:{key:string;revision:number;checks:ReturnType<typeof readReleaseChecks>}|undefined;
if(typeof window!=='undefined')window.addEventListener('aiostreams-release-check-data',()=>{cache=undefined;});
function summary(key:string,revision:number){
 if(cache?.key!==key||cache.revision!==revision)cache={key,revision,checks:readReleaseChecks(storage.get<unknown>(key),Date.now())};
 return cache.checks;
}

export function ReleaseStatusBadge({ status, loading = false, pinned = false }: { status: PinnedStatus; loading?: boolean; pinned?: boolean }) {
  const {client,user}=useSession();
  const key=releaseChecksKey(client.base,user.Id!);
  const [revision,setRevision]=React.useState(0);
  React.useEffect(()=>{const update=(e:Event)=>{if((e as CustomEvent).detail===key)setRevision(v=>v+1);};window.addEventListener('aiostreams-release-check-data',update);return()=>window.removeEventListener('aiostreams-release-check-data',update);},[key]);
  const [enhanced]=useSetting(settings.experimental.releaseCalendar);
  const app=enhanced&&supportsPinnedShows(currentHost().name);
  const checks=React.useMemo(()=>app?summary(key,revision):{},[app,key,revision]);
  const check=status.episode?.Id?checks[status.episode.Id]:undefined;
  const fresh=check&&Date.now()-check.at<RELEASE_CHECK_TTL?check:undefined;
  const sourceLabel=app&&status.kind==='ready'&&!status.resume?(fresh?.status==='available'?t`Sources found`:fresh?.status==='awaiting-sources'?t`Awaiting sources`:fresh?.status==='temporarily-failed'?t`Source check failed`:t`Released · sources unverified`):undefined;
  const days = status.kind === 'countdown' ? status.days : 0;
  const count = status.kind === 'ready' ? status.readyCount ?? 1 : 0;
  const label = sourceLabel ?? (status.kind === 'ready' ? (pinned && count > 1
    ? plural(count, { one: '# episode available', other: '# episodes available' })
    : pinned && status.resume ? t`Resume episode` : t`Episode available`)
    : status.kind === 'caught-up' ? t`Caught up`
    : status.kind === 'waiting' ? t`Awaiting release`
    : status.kind === 'countdown' ? (status.days === 0 ? t`Today` : pinned && days === 1 ? t`Tomorrow` : t`${days}D`)
    : loading ? t`Loading` : t`TBA`);
  return (
    <span data-ui={pinned ? "pinned-show-status" : "release-status"} data-status={status.kind} data-source-status={fresh?.status} aria-label={label} title={label}
      className={`flex min-w-10 items-center justify-center rounded-md px-2 py-1 text-sm font-bold text-white shadow-sm ${status.kind === 'ready' && (!app||status.resume||fresh?.status==='available') ? 'bg-green-700/90' : 'bg-black/70'}`}>
      {status.kind === 'ready' ? <>
        <BiPlay className="text-2xl" aria-hidden />
        {sourceLabel?<span className="truncate">{fresh?.status==='available'?t`Sources found`:fresh?.status==='awaiting-sources'?t`Awaiting sources`:fresh?.status==='temporarily-failed'?t`Source check failed`:t`Unverified`}</span>:pinned && count > 1 ? <span>{t`${count} ready`}</span> :
          pinned && status.resume ? <span>{t`Resume`}</span> : null}
      </> : status.kind === 'caught-up' ? <><BiCheck className="me-1" aria-hidden />{label}</> : <span className="truncate">{label}</span>}
    </span>
  );
}
