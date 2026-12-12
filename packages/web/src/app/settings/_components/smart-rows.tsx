import React from 'react';
import { t } from '@lingui/core/macro';
import { Button, IconButton } from '@aiostreams/ui/button';
import { Select } from '@aiostreams/ui/select';
import { TextInput } from '@aiostreams/ui/text-input';
import { Switch } from '@aiostreams/ui/switch';
import { LuArrowUp, LuArrowDown, LuTrash2 } from 'react-icons/lu';
import { useQuery } from '@tanstack/react-query';
import { useViews, needsGenre, useKey } from '@/lib/jellyfin/queries';
import { useSession } from '@/lib/jellyfin/session';
import { usePageShown } from '@/lib/page-shown';
import type { BaseItemDtoQueryResult } from '@/lib/jellyfin/types';
import { useSmartRows } from '@/lib/performance/use-smart-rows';
import { usePersonalLists } from '@/lib/performance/use-personal-library';
import { LIBRARY_STATUSES } from '@/lib/performance/personal-library';
import { statusLabel } from '@/lib/performance/library-labels';
import { MAX_SMART_ROWS, SMART_LIMITS, type SmartRow } from '@/lib/performance/personalisation';

export function SmartRowsSettings() {
  const { rows, update } = useSmartRows();
  const [lists] = usePersonalLists();
  const views = useViews();
  const { client, user } = useSession();
  const shown = usePageShown();
  const collections = useQuery({
    queryKey: [...useKey(), 'smart-row-collections'],
    enabled: shown, staleTime: 5 * 60_000,
    queryFn: ({signal}) => client.get<BaseItemDtoQueryResult>('/Items', {
      userId: user.Id, IncludeItemTypes: 'BoxSet', Recursive: true, Limit: 50,
    }, signal),
  });
  const sources = [
    { value: 'favourites', label: t`Favourites` },
    { value: 'pinned', label: t`Pinned Shows` },
    { value: 'followed', label: t`Following releases` },
    ...LIBRARY_STATUSES.map(status => ({value:'status:'+status,label:statusLabel(status)})),
    ...lists.map(list=>({value:'list:'+list.id,label:list.name})),
    ...(views.data?.Items ?? []).filter(v => v.Id && !needsGenre(v)).map(v => ({value: 'view:' + v.Id, label: v.Name ?? ''})),
    ...(collections.data?.Items ?? []).filter(v => v.Type === 'BoxSet' && v.Id).map(v => ({value: 'collection:' + v.Id, label: v.Name ?? ''})),
  ];
  const change = (id: string, patch: Partial<SmartRow>) => update(current => current.map(r => r.id === id ? {...r, ...patch} : r));
  const move = (id: string, by: number) => update(current => {
    const from = current.findIndex(r => r.id === id);
    const to = from + by;
    if (from < 0 || to < 0 || to >= current.length) return current;
    const next = [...current]; next.splice(to, 0, ...next.splice(from, 1)); return next;
  });
  return <div data-ui="smart-row-settings" className="space-y-3">
    <p className="text-sm text-[--muted]">{t`Create up to six shelves from favourites, pins, followed shows, watch statuses, personal lists or a catalog. Filters and sorting apply to the first 50 titles with available metadata.`}</p>
    {rows.map((row, index) => <SmartRowEditor key={row.id} row={row}
      sources={sources.some(s => s.value === row.source) ? sources : [...sources, {value: row.source, label: t`Unavailable source`}]}
      change={patch => change(row.id, patch)} remove={() => update(current => current.filter(r => r.id !== row.id))}
      up={() => move(row.id, -1)} down={() => move(row.id, 1)} first={index === 0} last={index === rows.length - 1} />)}
    <Button size="sm" intent="gray-outline" className="rounded-full" disabled={rows.length >= MAX_SMART_ROWS}
      onClick={() => update(current => [...current, {id: crypto.randomUUID?.() ?? ('row-' + Date.now() + '-' + Math.random().toString(36).slice(2)), name: t`Custom row`, source: 'favourites', filter: 'all', sort: 'source', limit: 20, enabled: true, placement: 'after'}])}>
      {t`Add custom row`}
    </Button>
  </div>;
}
function SmartRowEditor({row, sources, change, remove, up, down, first, last}: {
  row: SmartRow; sources: {value: string; label: string}[]; change(patch: Partial<SmartRow>): void;
  remove(): void; up(): void; down(): void; first: boolean; last: boolean;
}) {
  const [name, setName] = React.useState(row.name);
  return <div className="space-y-2 rounded-xl border border-white/10 p-3">
    <div className="flex items-center gap-2">
      <span className="min-w-0 flex-1 break-words font-medium">{row.name}</span>
      <IconButton size="sm" intent="gray-subtle" icon={<LuArrowUp />} aria-label={t`Move row up`} disabled={first} onClick={up}/>
      <IconButton size="sm" intent="gray-subtle" icon={<LuArrowDown />} aria-label={t`Move row down`} disabled={last} onClick={down}/>
      <IconButton size="sm" intent="gray-subtle" icon={<LuTrash2 />} aria-label={t`Remove custom row`} onClick={remove}/>
    </div>
    <Switch side="right" label={t`Show custom row`} value={row.enabled} onValueChange={enabled => change({enabled})}/>
    <div className="flex items-end gap-2">
      <div className="min-w-0 flex-1"><TextInput label={t`Row name`} value={name} onValueChange={setName}/></div>
      <Button size="sm" intent="gray-outline" disabled={!name.trim() || name.trim() === row.name} onClick={() => change({name: name.trim().slice(0,80)})}>{t`Save`}</Button>
    </div>
    <Select label={t`Row source`} value={row.source} options={sources} onValueChange={source => change({source})}/>
    <Select label={t`Row filter`} value={row.filter} options={[
      {value:'all',label:t`All`}, {value:'unwatched',label:t`Unwatched only`},
      {value:'released',label:t`Released titles`}, {value:'upcoming',label:t`Upcoming titles`},
    ]} onValueChange={filter => change({filter: filter as SmartRow['filter']})}/>
    <Select label={t`Row sorting`} value={row.sort} options={[
      {value:'source',label:t`Source order`}, {value:'release',label:t`Release date`},
      {value:'added',label:t`Date added`}, {value:'name',label:t`Name`}, {value:'rating',label:t`Rating`},
    ]} onValueChange={sort => change({sort: sort as SmartRow['sort']})}/>
    <Select label={t`Maximum titles`} value={String(row.limit)} options={SMART_LIMITS.map(n => ({value:String(n),label:String(n)}))}
      onValueChange={limit => change({limit: Number(limit) as SmartRow['limit']})}/>
    <Select label={t`Row placement`} value={row.placement} options={[
      {value:'before',label:t`Above built-in rows`}, {value:'after',label:t`Below built-in rows`},
    ]} onValueChange={placement => change({placement: placement as SmartRow['placement']})}/>
  </div>;
}
