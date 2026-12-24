import { MaxAdvancedOnly } from './_components/max-mode';
import React from 'react';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { Button } from '@aiostreams/ui/button';
import { Switch } from '@aiostreams/ui/switch';
import { Select } from '@aiostreams/ui/select';
import { copyToClipboard } from '@aiostreams/ui/utils/clipboard';
import { toast } from 'sonner';
import { SettingsCard, SettingsRow } from './_components/settings-card';
import { CATEGORIES, useAppSync, setAppSyncPolicy, runAppSync, exportAppSettings, inspectAppSettings, importAppSettings, rollbackAppSettings, publishDeviceBackup, readDeviceBackup, type Category } from '@/lib/settings/app-sync';
import { MAX_DOCUMENT } from '@/lib/settings/app-sync-model';

const labels = (): Record<Category, string> => ({
  appearance: t`Interface and appearance`,
  controls: t`Player and navigation controls`,
  personalisation: t`Personalisation and pinned shows`,
  playback: t`Playback preferences`,
  performance: t`Performance settings`,
  cache: t`Cache and download settings`,
  streaming: t`Device streaming and audio settings`,
  updates: t`App update preferences`,
});
const button = 'w-full rounded-full sm:w-auto';

export function AppSyncSection() {
  const state = useAppSync();
  const [raw, setRaw] = React.useState('');
  const [preview, setPreview] = React.useState<ReturnType<typeof inspectAppSettings>>(undefined);
  const [selected,setSelected]=React.useState<Category[]>([...CATEGORIES]);
  const [overrideSearch,setOverrideSearch]=React.useState('');
  const [cloneBusy,setCloneBusy]=React.useState(false);
  const [cloneDevice,setCloneDevice]=React.useState('');
  const [confirm, setConfirm] = React.useState<'publish' | 'restore' | 'rollback' | null>(null);
  const file = React.useRef<HTMLInputElement>(null);
  const busy = state.status === 'syncing'||cloneBusy;
  const selectedValues=preview?Object.fromEntries(Object.entries(preview.values).filter(([key])=>selected.includes(preview.categories[key]))):{};
  const status = {
    off: t`Automatic sync is off`,
    waiting: t`Waiting to synchronise`,
    syncing: t`Synchronising settings`,
    ready: t`Settings synchronised`,
    empty: t`No shared settings for this selection. Upload from your preferred device first.`,
    offline: t`Sync unavailable. Local changes are retained for retry.`,
    paused: t`Sync will resume after playback`,
  }[state.status];
  function inspect(text: string) {
    try {
      const result = inspectAppSettings(text);
      if (!result || !Object.keys(result.values).length) throw Error();
      setPreview(result);setSelected([...CATEGORIES]);
    } catch { setPreview(undefined); toast.error(t`Invalid or unsupported settings backup`); }
  }
  function backup() {
    try { return exportAppSettings(); }
    catch { toast.error(t`Settings backup is too large`); return ''; }
  }
  function download() {
    const content = backup();
    if (!content) return;
    const url = URL.createObjectURL(new Blob([content], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'AIOStreams-Settings.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
  const actions = {
    publish: t`Upload this device's settings`,
    restore: t`Restore shared settings`,
    rollback: t`Restore previous configuration`,
  };
  return <>
    <SettingsCard name="app-sync" title={t`Automatic synchronisation`} description={t`Keep compatible app settings in sync through your existing account. The web interface is unchanged.`}>
      <Switch side="right" label={t`Automatic synchronisation`} value={state.policy.enabled} onValueChange={enabled => { setConfirm(null); setAppSyncPolicy({ enabled }); }} />
      <MaxAdvancedOnly><Select label={t`Sync mode`} options={[
        { value: 'all', label: t`All linked devices` },
        { value: 'type', label: t`By device type` },
      ]} value={state.policy.mode} onValueChange={mode => { setConfirm(null); setAppSyncPolicy({ mode: mode === 'type' ? 'type' : 'all' }); }} /></MaxAdvancedOnly>
      <SettingsRow label={t`Status`} help={status}>
        <Button intent="gray-outline" className={button} disabled={!state.policy.enabled || busy} onClick={() => void runAppSync()}><Trans>Sync now</Trans></Button>
      </SettingsRow>
      <SettingsRow label={t`Pending local changes`}>{state.pending}</SettingsRow>
      {state.last !== undefined && <SettingsRow label={t`Last successful sync`}>{new Date(state.last).toLocaleString()}</SettingsRow>}
      <SettingsRow label={actions.publish} help={t`Use the current device as the source for the selected settings.`}>
        <Button intent="gray-outline" className={button} disabled={!state.policy.enabled || busy} onClick={() => setConfirm('publish')}><Trans>Upload</Trans></Button>
      </SettingsRow>
      <SettingsRow label={actions.restore} help={t`Discard pending local edits in favour of the shared configuration.`}>
        <Button intent="gray-outline" className={button} disabled={!state.policy.enabled || busy} onClick={() => setConfirm('restore')}><Trans>Restore</Trans></Button>
      </SettingsRow>
      {confirm && confirm !== 'rollback' && <SettingsRow label={actions[confirm]} help={t`A local recovery copy is kept before settings are replaced.`}>
        <div className="flex flex-wrap gap-2">
          <Button intent="gray-outline" onClick={() => setConfirm(null)}><Trans>Cancel</Trans></Button>
          <Button intent="white" disabled={busy} onClick={() => {
            const action = confirm;
            setConfirm(null);
            void runAppSync(action);
          }}><Trans>Confirm</Trans></Button>
        </div>
      </SettingsRow>}
    </SettingsCard>
    <SettingsCard name="app-sync-categories" advancedOnly title={t`Settings to synchronise`} description={t`Turn a category off to keep its device settings independent. Existing account preferences still follow the profile.`}>
      {CATEGORIES.map(category => <Switch key={category} side="right" label={labels()[category]} value={state.policy.categories.includes(category)}
        onValueChange={enabled => { setConfirm(null); setAppSyncPolicy({ categories: enabled ? [...state.policy.categories, category] : state.policy.categories.filter(c => c !== category) }); }} />)}
    </SettingsCard>
    <SettingsCard name="app-sync-overrides" advancedOnly title={t`Individual device overrides`} description={t`Excluded settings stay on this device and are neither uploaded nor replaced by automatic sync. Account preferences and shared lists are unaffected.`}>
      <input className="w-full rounded-lg bg-white/5 p-2" value={overrideSearch} onChange={e=>setOverrideSearch(e.target.value)} placeholder={t`Filter setting names`}/>
      {state.overrideKeys.filter(k=>k.toLowerCase().includes(overrideSearch.toLowerCase())).slice(0,overrideSearch?100:20).map(key=><Switch key={key} side="right" label={key.replace(/^aiostreams-/,'').replaceAll('-',' ')} value={state.policy.overrides.includes(key)} onValueChange={on=>setAppSyncPolicy({overrides:on?[...state.policy.overrides,key]:state.policy.overrides.filter(k=>k!==key)})}/>)}
      <p className="text-xs text-[--muted]">{t`Search for additional settings by name.`} · {state.policy.overrides.length}</p>
    </SettingsCard>
    <SettingsCard name="app-sync-devices" advancedOnly title={t`Linked devices`} description={t`Devices are listed after they synchronise. Forgetting a device disables its app sync when it next connects; it does not sign it out.`}>
      {!Object.values(state.devices).some(device => !device.removed) && <p className="text-sm text-[--muted]"><Trans>No linked devices yet</Trans></p>}
      {Object.entries(state.devices).filter(([, device]) => !device.removed).map(([id, device]) =>
        <SettingsRow key={id} label={device.name} help={new Date(device.seen).toLocaleString()}>
          {id === state.self ? <Trans>This device</Trans> : <Button intent="gray-outline" className={button} disabled={!state.policy.enabled || busy} onClick={() => void runAppSync('forget', id)}><Trans>Forget device</Trans></Button>}
        </SettingsRow>)}
    </SettingsCard>
    <SettingsCard name="app-sync-clone" advancedOnly title={t`Copy settings from another device`} description={t`Publish a compatible settings snapshot explicitly on the source device. Choose that device here and preview the backup before applying it. Snapshots stay in your existing account.`}>
      <Button intent="gray-outline" disabled={busy||!state.policy.enabled} onClick={()=>{setCloneBusy(true);void Promise.resolve(publishDeviceBackup()).then(ok=>ok?toast.success(t`Device settings snapshot published`):toast.error(t`Device snapshot unavailable`)).catch(()=>toast.error(t`Device snapshot unavailable`)).finally(()=>setCloneBusy(false));}}>{t`Publish this device's snapshot`}</Button>
      <Select label={t`Source device`} value={cloneDevice} options={Object.entries(state.devices).filter(([id,d])=>id!==state.self&&!d.removed).map(([id,d])=>({value:id,label:d.name}))} onValueChange={setCloneDevice}/>
      <Button intent="gray-outline" disabled={busy||!cloneDevice||!state.policy.enabled} onClick={()=>{setCloneBusy(true);void Promise.resolve(readDeviceBackup(cloneDevice)).then(text=>{if(!text){toast.error(t`Device snapshot unavailable`);return;}setRaw(text);inspect(text);}).catch(()=>toast.error(t`Device snapshot unavailable`)).finally(()=>setCloneBusy(false));}}>{t`Preview device snapshot`}</Button>
    </SettingsCard>
    <SettingsCard name="app-sync-backup" advancedOnly title={t`Settings backup`} description={t`Portable JSON backups exclude authentication, VPN credentials and device-specific outputs. Only import a backup you trust.`}>
      <SettingsRow label={t`Export settings`}>
        <div className="flex flex-wrap gap-2">
          <Button intent="gray-outline" onClick={download}><Trans>Save JSON file</Trans></Button>
          <Button intent="gray-outline" onClick={() => {
            const content = backup();
            if (content) void copyToClipboard(content, { onSuccess: () => toast.success(t`Settings copied`), onError: () => toast.error(t`Clipboard unavailable`) });
          }}><Trans>Copy settings</Trans></Button>
        </div>
      </SettingsRow>
      <SettingsRow label={t`Import settings file`}>
        <input ref={file} type="file" accept=".json,application/json" className="hidden" onChange={async event => {
          const picked = event.target.files?.[0];
          event.target.value = '';
          if (!picked) return;
          if (picked.size > MAX_DOCUMENT) { toast.error(t`Settings backup is too large`); return; }
          try { const text = await picked.text(); setRaw(text); inspect(text); }
          catch { toast.error(t`Invalid or unsupported settings backup`); }
        }} />
        <Button intent="gray-outline" className={button} onClick={() => file.current?.click()}><Trans>Choose file</Trans></Button>
      </SettingsRow>
      <div className="space-y-2">
        <label className="block text-sm font-semibold" htmlFor="app-sync-json"><Trans>Paste settings JSON</Trans></label>
        <textarea id="app-sync-json" className="min-h-24 w-full rounded-lg bg-black/30 p-2 text-sm" value={raw} onChange={event => { setRaw(event.target.value); setPreview(undefined); }} maxLength={MAX_DOCUMENT} />
        <Button intent="gray-outline" disabled={!raw.trim()} onClick={() => inspect(raw)}><Trans>Preview import</Trans></Button>
      </div>
      {preview&&<div className="space-y-2"><p className="font-semibold">{t`Select categories to restore`}</p>{CATEGORIES.filter(cat=>Object.values(preview.categories).includes(cat)).map(cat=><Switch key={cat} side="right" label={labels()[cat]} value={selected.includes(cat)} onValueChange={on=>setSelected(old=>on?[...old,cat]:old.filter(c=>c!==cat))}/>)}<p className="text-sm text-[--muted]">{t`Changed settings`}: {preview.changed.filter(k=>selected.includes(preview.categories[k])).length}</p><div className="max-h-40 overflow-auto text-xs text-[--muted]">{preview.changed.filter(k=>selected.includes(preview.categories[k])).map(k=><p key={k}>{k}</p>)}</div></div>}
      {preview && <SettingsRow label={t`Import preview`} help={<>{t`Compatible settings`}: {Object.keys(preview.values).length}. {t`Skipped`}: {preview.skipped}. {t`Replace also resets omitted settings to their defaults.`}</>}>
        <div className="flex flex-wrap gap-2">
          <Button intent="gray-outline" onClick={() => setPreview(undefined)}><Trans>Cancel</Trans></Button>
          <Button intent="white" disabled={busy||!Object.keys(selectedValues).length} onClick={() => {
            if (importAppSettings(selectedValues)) { toast.success(t`Settings imported`); setPreview(undefined); setRaw(''); }
            else toast.error(t`Restore is unavailable during playback`);
          }}><Trans>Merge settings</Trans></Button>
          <Button intent="gray-outline" disabled={busy||selected.length!==CATEGORIES.length} onClick={() => {
            if (importAppSettings(preview.replace)) { toast.success(t`Settings imported`); setPreview(undefined); setRaw(''); }
            else toast.error(t`Restore is unavailable during playback`);
          }}><Trans>Replace settings</Trans></Button>
        </div>
      </SettingsRow>}
      <SettingsRow label={t`Configuration history`} help={<>{t`Local recovery copies`}: {state.history}. {t`Restore the most recent copy.`}</>}>
        <Button intent="gray-outline" disabled={!state.history || busy} className={button} onClick={() => setConfirm('rollback')}><Trans>Restore previous configuration</Trans></Button>
      </SettingsRow>
      {confirm === 'rollback' && <SettingsRow label={actions.rollback} help={t`A local recovery copy is kept before settings are replaced.`}>
        <div className="flex flex-wrap gap-2">
          <Button intent="gray-outline" onClick={() => setConfirm(null)}><Trans>Cancel</Trans></Button>
          <Button intent="white" onClick={() => { setConfirm(null); if (!rollbackAppSettings()) toast.error(t`Restore is unavailable during playback`); }}><Trans>Confirm</Trans></Button>
        </div>
      </SettingsRow>}
    </SettingsCard>
  </>;
}
