import React from 'react';
import {t} from '@lingui/core/macro';
import {Button} from '@aiostreams/ui/button';
import {Drawer} from '@aiostreams/ui/drawer';
import {QrCode} from '@/components/qr-code';
import {useSession} from '@/lib/jellyfin/session';
import {useRestoreFocus} from '@/lib/input';
import {webRemoteAddress} from '@/lib/remote/web-address';
export function PhoneRemoteLink({compact=false}:{compact?:boolean}){
  const {client}=useSession();
  const [open,setOpen]=React.useState(false);
  const restore=useRestoreFocus(open);
  const url=webRemoteAddress(client.base);
  if(!url)return null;
  return <>
    {compact?<button type="button" className="rounded bg-black/70 px-3 py-1 text-sm focus-visible:outline focus-visible:outline-2" onClick={()=>setOpen(true)}>{t`Phone remote`}</button>:<Button intent="gray-outline" onClick={()=>setOpen(true)}>{t`Phone remote`}</Button>}
    <Drawer open={open} onOpenChange={setOpen} onCloseAutoFocus={restore} title={t`Control from your phone`} side="right" size="sm">
      <div className="space-y-3 p-4">
        <QrCode text={url} label={t`Phone remote link`} className="mx-auto w-48 max-w-full rounded-lg"/>
        <p>{t`Scan to open the existing web app. Sign in to the same profile, open device controls and select this device.`}</p>
        <p className="font-medium break-words">{client.deviceName}</p>
        <p className="text-xs break-all text-[--muted]">{url}</p>
        <p className="text-xs text-[--muted]">{t`On iPhone, use Safari's Share menu to add the web app to your Home Screen. This QR is a link, not a sign-in credential.`}</p>
        <Button intent="gray-outline" onClick={()=>setOpen(false)}>{t`Done`}</Button>
      </div>
    </Drawer>
  </>;
}
