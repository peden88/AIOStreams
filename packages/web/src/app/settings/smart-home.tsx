import React from 'react';
import { t } from '@lingui/core/macro';
import { Button } from '@aiostreams/ui/button';
import { TextInput } from '@aiostreams/ui/text-input';
import { Select } from '@aiostreams/ui/select';
import { Switch } from '@/components/switch';
import { useSession } from '@/lib/jellyfin/session';
import { useViews } from '@/lib/jellyfin/queries';
import { useSettingsLayer } from '@/lib/settings';
import { appSyncAvailable, useAppSync } from '@/lib/settings/app-sync';
import { parseSmartRows, moveSmartRow, MAX_SMART_ROWS, SMART_LIMITS, SMART_RATINGS, SMART_READY, type SmartRow } from '@/lib/performance/personalisation';
import { useSmartRows, useSmartLibrary } from '@/lib/performance/use-smart-rows';
import { SettingsCard } from './_components/settings-card';

const option = (value: string, label: string) => ({value, label});
function randomId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(12)), byte => byte.toString(16).padStart(2,'0')).join('');
}
function newRow(source: string, name: string, rest: Partial<SmartRow> = {}) {
  return parseSmartRows([{ id: randomId(), source, name, placement: 'before', ...rest }])[0];
}

export function SmartHomeBuilder() {
  const layer = useSettingsLayer();
  const { client, user } = useSession();
  if (layer || !appSyncAvailable()) return null;
  return <Builder key={JSON.stringify([client.base, user.Id])} />;
}

function Builder() {
  const { rows, update } = useSmartRows();
  const { lists, followed, statuses } = useSmartLibrary();
  const sync = useAppSync();
  const views = useViews();
  const [edit, setEdit] = React.useState<{ draft: SmartRow; original?: SmartRow } | null>(null);
  const [confirm, setConfirm] = React.useState<string>();
  const mainView = views.data?.Items?.find(view => view.Id && view.CollectionType !== 'boxsets');
  const movieView = views.data?.Items?.find(view => view.Id && view.CollectionType === 'movies');
  const sources = [
    option('favourites', t`Favourites`), option('pinned', t`Pinned Shows`),
    option('calendar', t`Release calendar`),
    ...(followed.length ? [option('followed', t`Followed shows`)] : []),
    ...lists.map(list => option('list:' + list.id, list.name)),
    ...Array.from(new Set(statuses.map(s => s.status))).map(status => option('status:' + status, ({
      planned: t`Planned`, watching: t`Watching`, completed: t`Completed`, 'on-hold': t`On hold`, dropped: t`Dropped`,
    })[status])),
    ...(views.data?.Items ?? []).filter(v => v.Id).map(v => option('view:' + v.Id, v.Name ?? t`Catalog`)),
  ];
  const limit = rows.length >= MAX_SMART_ROWS;
  const start = (draft: SmartRow) => { setConfirm(undefined); setEdit({draft}); };
  const patch = (fields: Partial<SmartRow>) => setEdit(old => old && ({...old, draft: {...old.draft,...fields}}));
  const save = () => {
    if (!edit) return;
    const cleaned = parseSmartRows([edit.draft])[0];
    if (!cleaned) return;
    update(current => {
      if (!edit.original) return current.length < MAX_SMART_ROWS ? [...current, cleaned] : current;
      // Apply only edited fields to the live row; preserve independent sync
      // changes that arrived during editing. A remotely deleted row stays deleted.
      const changes = Object.fromEntries(Object.entries(cleaned).filter(([key,value]) =>
        value !== edit.original![key as keyof SmartRow]));
      return current.map(row => row.id === cleaned.id ? {...row,...changes} : row);
    });
    setEdit(null);
  };
  const draft = edit?.draft;
  const calendar = draft?.source === 'calendar';
  const pinned = draft?.source === 'pinned';
  const availableKinds = calendar ? [option('all', t`Movies and episodes`), option('Movie', t`Movies`), option('Episode', t`Episodes`)] :
    pinned ? [option('all', t`Shows`), option('Series', t`Shows only`)] :
    [option('all', t`Movies and shows`), option('Movie', t`Movies`), option('Series', t`Shows`)];
  return <SettingsCard name="smart-home" title={t`Smart Home Builder`} holds="local" plain
    description={t`Create up to ${MAX_SMART_ROWS} personal Home rows. Rules, order and visibility follow the signed-in profile when App Sync personalisation is enabled. Catalog rules use a bounded sample of up to 100 titles, not an exhaustive library scan.`}>
    <p className="text-sm text-[--muted]">{sync.policy.enabled && sync.policy.categories.includes('personalisation')
      ? t`Personalisation sync is enabled on this device.` : t`Enable Personalisation in App Sync & Backup on each device to share these rows.`}</p>
    {!rows.length && <p className="text-sm text-[--muted]">{t`No smart rows yet.`}</p>}
    {rows.map(row => {
      const peers = rows.filter(r => r.placement === row.placement);
      const index = peers.findIndex(r => r.id === row.id);
      return <div key={row.id} className="space-y-2 rounded-lg border border-white/10 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate font-medium">{row.name}</p>
            <p className="text-sm text-[--muted]">{sources.find(s => s.value === row.source)?.label ?? t`Unavailable source`} · {row.placement === 'before' ? t`Before catalogs` : t`After catalogs`}</p>
          </div>
          <Switch label={t`Show row`} side="right" value={row.enabled}
            onValueChange={enabled => update(current => current.map(r => r.id === row.id ? {...r, enabled} : r))} />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" intent="white-outline" disabled={!!edit} onClick={() => {setConfirm(undefined);setEdit({draft: {...row}, original:row});}}>{t`Edit`}</Button>
          <Button size="sm" intent="gray-subtle" disabled={index <= 0} onClick={() => update(current => moveSmartRow(current,row.id,-1))}>{t`Move up`}</Button>
          <Button size="sm" intent="gray-subtle" disabled={index >= peers.length-1} onClick={() => update(current => moveSmartRow(current,row.id,1))}>{t`Move down`}</Button>
          <Button size="sm" intent="gray-subtle" onClick={() => setConfirm(row.id)}>{t`Remove`}</Button>
        </div>
        {confirm === row.id && <div className="flex flex-wrap items-center gap-2">
          <span>{t`Remove this smart row on synced devices too?`}</span>
          <Button size="sm" intent="white-outline" onClick={() => {
            update(current => current.filter(r => r.id !== row.id));
            if (edit?.draft.id === row.id) setEdit(null);
            setConfirm(undefined);
          }}>{t`Remove row`}</Button>
          <Button size="sm" intent="gray-subtle" onClick={() => setConfirm(undefined)}>{t`Cancel`}</Button>
        </div>}
      </div>;
    })}
    {!edit && <div className="flex flex-wrap gap-2">
      <Button intent="white-outline" disabled={limit} onClick={() => start(newRow(mainView ? 'view:' + mainView.Id : 'favourites', t`My smart row`))}>{t`Create row`}</Button>
      <Button intent="gray-subtle" disabled={limit} onClick={() => start(newRow('calendar', t`Airing today`, {window:'today',kind:'Episode',sort:'soonest'}))}>{t`Airing today`}</Button>
      <Button intent="gray-subtle" disabled={limit} onClick={() => start(newRow('calendar', t`Movie releases in the next 30 days`, {window:'next30',kind:'Movie',sort:'soonest',filter:'upcoming'}))}>{t`Movie releases in the next 30 days`}</Button>
      <Button intent="gray-subtle" disabled={limit || !movieView} onClick={() => movieView && start(newRow('view:' + movieView.Id,t`Recent unwatched movies`, {kind:'Movie',watch:'unwatched',filter:'released',window:'last30',sort:'release'}))}>{t`Recent unwatched movies`}</Button>
      <Button intent="gray-subtle" disabled={limit} onClick={() => start(newRow('pinned',t`Shows with 3+ episodes ready`, {kind:'Series',minimumReady:3,sort:'ready'}))}>{t`Shows with 3+ episodes ready`}</Button>
    </div>}
    {draft && <div className="space-y-3 rounded-lg border border-white/10 p-3" data-ui="smart-row-editor">
      <TextInput label={t`Row name`} value={draft.name} maxLength={80} onValueChange={name => patch({name})}/>
      <Select label={t`Source`} value={draft.source} options={sources.some(s=>s.value===draft.source) ? sources : [...sources,option(draft.source,t`Unavailable source`)]}
        onValueChange={source => patch({source, kind:'all', minimumReady:0, window:source==='calendar'?'today':'any', sort:'source'})}/>
      <Select label={t`Title type`} value={draft.kind} options={availableKinds}
        onValueChange={kind => patch({kind:kind as SmartRow['kind']})}/>
      <Select label={t`Watch state`} value={draft.watch} options={[
        option('any',t`Any watch state`), option('unwatched',t`Unwatched`),option('watched',t`Watched`),option('resume',t`In progress`)]}
        onValueChange={watch=>patch({watch:watch as SmartRow['watch'],filter:draft.filter==='unwatched'?'all':draft.filter})}/>
      <Select label={t`Release status`} value={draft.filter} options={[
        option('all',t`Any release status`),option('released',t`Released`),option('upcoming',t`Upcoming`),
        ...(draft.filter==='unwatched'?[option('unwatched',t`Unwatched (legacy)`)]:[])]}
        onValueChange={filter=>patch({filter:filter as SmartRow['filter']})}/>
      <Select label={t`Release window`} value={draft.window} options={[
        ...(!calendar?[option('any',t`Any date`)]:[]),option('today',t`Today`),option('last7',t`Last 7 days`),
        option('last30',t`Last 30 days`),option('next7',t`Next 7 days`),option('next30',t`Next 30 days`)]}
        onValueChange={window=>patch({window:window as SmartRow['window']})}/>
      <TextInput label={t`Genre or tag`} help={t`Optional exact metadata genre or tag, such as Animation or Anime.`}
        value={draft.genre} maxLength={80} onValueChange={genre=>patch({genre})}/>
      <Select label={t`Minimum rating`} value={String(draft.minimumRating)}
        options={SMART_RATINGS.map(n=>option(String(n),n?t`${n}/10 or higher`:t`Any rating`))}
        onValueChange={n=>patch({minimumRating:Number(n) as SmartRow['minimumRating']})}/>
      {pinned && <Select label={t`Minimum ready episodes`} value={String(draft.minimumReady)}
        options={SMART_READY.map(n=>option(String(n),n?t`${n} or more ready`:t`Any number`))}
        onValueChange={n=>patch({minimumReady:Number(n) as SmartRow['minimumReady']})}/>}
      <Select label={t`Sort by`} value={draft.sort} options={[
        option('source',t`Source order`),option('release',t`Newest release`),option('soonest',t`Earliest release`),
        option('added',t`Recently added`),option('name',t`Title`),option('rating',t`Rating`),
        ...(pinned?[option('ready',t`Most ready episodes`)]:[])]}
        onValueChange={sort=>patch({sort:sort as SmartRow['sort']})}/>
      <Select label={t`Maximum titles`} value={String(draft.limit)} options={SMART_LIMITS.map(n=>option(String(n),String(n)))}
        onValueChange={n=>patch({limit:Number(n) as SmartRow['limit']})}/>
      <Select label={t`Home placement`} value={draft.placement} options={[option('before',t`Before catalogs`),option('after',t`After catalogs`)]}
        onValueChange={placement=>patch({placement:placement as SmartRow['placement']})}/>
      <div className="flex gap-2">
        <Button intent="white-outline" disabled={!draft.name.trim() || (!edit.original && limit) || (!!edit.original && !rows.some(row=>row.id===draft.id))} onClick={save}>{t`Save row`}</Button>
        <Button intent="gray-subtle" onClick={()=>setEdit(null)}>{t`Cancel`}</Button>
      </div>
    </div>}
  </SettingsCard>;
}
