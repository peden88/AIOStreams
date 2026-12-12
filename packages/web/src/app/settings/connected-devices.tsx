import React from 'react';
import {t} from '@lingui/core/macro';
import {Button} from '@aiostreams/ui/button';
import {useSession} from '@/lib/jellyfin/session';
import {useRemoteDevices} from '@/lib/jellyfin/history';
import {usePageShown} from '@/lib/page-shown';
import {PhoneRemoteLink} from '@/features/remote/phone-remote-link';
import {openRemote} from '@/features/remote/remote-sheet';
import {SettingsCard,SettingsRow} from './_components/settings-card';
import {settings,useSetting} from '@/lib/settings';
import {Switch} from '@aiostreams/ui/switch';
export function ConnectedDevicesSection(){
  const {client}=useSession();
  const shown=usePageShown();
  const devices=useRemoteDevices({enabled:shown,pollMs:shown?10000:undefined});
  const [remote,setRemote]=useSetting(settings.experimental.connectedRemote);
  const [handoff,setHandoff]=useSetting(settings.experimental.deviceHandoff);
  return <>
    <SettingsCard name="connected-device" title={t`This device`} holds="local">
      <SettingsRow label={client.deviceName}><PhoneRemoteLink/></SettingsRow>
      <Switch side="right" label={t`Extended app remote controls`} value={remote} onValueChange={setRemote}/>
      <Switch side="right" label={t`Playback handoff`} value={handoff} onValueChange={setHandoff}/>
    </SettingsCard>
    <SettingsCard name="connected-sessions" title={t`Available devices`} holds="local" description={t`Only controllable sessions on your signed-in profile are shown. The server decides which sessions are online.`}>
      <Button intent="gray-outline" disabled={devices.isFetching} onClick={()=>void devices.refetch()}>{t`Refresh`}</Button>
      {devices.isError&&<p>{t`The other device could not be reached`}</p>}
      {!devices.isFetching&&!devices.data?.length&&<p>{t`No other device is ready.`}</p>}
      {(devices.data??[]).map(d=><SettingsRow key={d.Id} label={d.DeviceName??''} help={[d.Client,d.NowPlayingItem?.Name??t`Idle`].filter(Boolean).join(' · ')}>
        <Button intent="gray-outline" onClick={()=>openRemote({device:d.Id??undefined})}>{t`Device controls`}</Button>
      </SettingsRow>)}
    </SettingsCard>
  </>;
}
