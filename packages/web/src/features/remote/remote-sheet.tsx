import React from 'react';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { toast } from 'sonner';
import {
  LuCast,
  LuPause,
  LuPlay,
  LuRotateCcw,
  LuRotateCw,
  LuSkipBack,
  LuSkipForward,
  LuSquare,
} from 'react-icons/lu';
import { Drawer } from '@aiostreams/ui/drawer';
import { Button, IconButton } from '@aiostreams/ui/button';
import { Select } from '@aiostreams/ui/select';
import { Slider } from '@aiostreams/ui/slider';
import { LoadingSpinner } from '@aiostreams/ui/loading-spinner';
import { cn } from '@aiostreams/ui/core/styling';
import { clock, itemSubtitle, itemTitle, ticksToMs } from '@/lib/format';
import { landscapeUrl, posterUrl } from '@/lib/artwork/urls';
import { useRestoreFocus } from '@/lib/input';
import { EXTENDED_REMOTE,QUEUE_REMOTE,supportsRemoteCommand,type ExtendedAction } from '@/lib/remote/extended';
import { TextInput } from '@aiostreams/ui/text-input';
import { playbackNow } from '@/lib/playback/session';
import { sendRemote } from '@/lib/remote/commands';
import { settings,useSetting } from '@/lib/settings';
import { trackLabel } from '@/lib/playback/controller';
import { itemPath, navigate } from '@/lib/paths';
import { useRemoteDevices } from '@/lib/jellyfin/history';
import { useRemoteControl, type RemotePlaystate } from '@/lib/remote/control';
import type { TrackKind } from '@/lib/remote/tracks';
import { useSession } from '@/lib/jellyfin/session';
import { storage } from '@/lib/storage';
import type { BaseItemDto, SessionInfoDto } from '@/lib/jellyfin/types';
import { createLive, useLive } from '@/lib/live-value';
import { handoffSample,confirmedHandoff } from '@/lib/remote/handoff';

interface Opening {
  /** What picking a device plays there. */
  play?: { item: BaseItemDto; startMs: number; version?:string };
  queue?: {item:BaseItemDto;soon:boolean};
  device?: string;
  handoff?: {position():number;valid():boolean;confirmed():void};
}

interface Sheet {
  open: boolean;
  opening: Opening;
  /** The device last sent a title, which the pill follows while it plays, across reloads. */
  following: { id: string; at: number } | null;
}

const FOLLOWING_KEY = 'aiostreams-web-remote-following';
const rememberedKey=(base:string,user:string)=>'aiostreams-remote-preferred:'+JSON.stringify([base,user]);

const sheet = createLive<Sheet>({
  open: false,
  opening: {},
  following: storage.get<Sheet['following']>(FOLLOWING_KEY),
});

function setSheet(next: Partial<Sheet>): void {
  if (next.following) storage.set(FOLLOWING_KEY, next.following);
  else if (next.following === null) storage.remove(FOLLOWING_KEY);
  sheet.set({ ...sheet.get(), ...next });
}

export const openRemote = (opening: Opening = {}) =>
  setSheet({ open: true, opening });

const closeRemote = () => setSheet({ open: false });

const useSheet = () => useLive(sheet);

const OPEN_POLL_MS = 5_000;
const FOLLOW_POLL_MS = 20_000;
/** A device given a title may take this long to start it. */
const STARTING_MS = 60_000;

const GUTTER = 'ps-4 pe-[max(1rem,env(safe-area-inset-right))]';

export function RemoteSheet() {
  const { open, opening, following } = useSheet();
  const restoreFocus = useRestoreFocus(open);
  const devices = useRemoteDevices({
    pollMs: open ? OPEN_POLL_MS : following ? FOLLOW_POLL_MS : undefined,
    enabled: open || !!following,
  });
  const control = useRemoteControl();
  const {client,user}=useSession();
  const attempt=React.useRef(0);
  React.useEffect(()=>()=>{attempt.current++;},[client,user.Id]);
  const preferredKey=rememberedKey(client.base,user.Id!);
  const [preferred,setPreferred]=React.useState<string|null>(null);
  React.useEffect(()=>{setPreferred(storage.get<string>(preferredKey)??null);},[preferredKey]);
  const [device, setDevice] = React.useState<string | null>(null);
  const [shown, setShown] = React.useState(opening);
  if (shown !== opening) {
    setShown(opening);
    setDevice(opening.device ?? null);
  }
  const session = devices.data?.find((s) => s.Id === device && s.UserId===user.Id);
  const queueing=opening.queue;
  const remember=(id:string|null)=>{if(id)storage.set(preferredKey,id);else storage.remove(preferredKey);setPreferred(id);};

  const pick = (target: SessionInfoDto) => {
    setDevice(target.Id!);
    if(target.UserId!==user.Id||!target.Id)return;
    if(queueing){if(!target.NowPlayingItem||!supportsRemoteCommand(target.SupportedCommands,QUEUE_REMOTE))return;void control.queue(target.Id,queueing.item,queueing.soon).then(()=>{toast.success(t`Queue request sent`);closeRemote();},()=>toast.error(t`The other device could not be reached`));return;}
    const play = opening.play;
    if (!play) return;
    const handoff=opening.handoff;
    if(handoff){
      if(!handoff.valid()||!target.Id||target.UserId!==user.Id||!target.SupportsMediaControl||target.NowPlayingItem){toast.error(t`Choose an idle device on your own profile`);return;}
      const token=++attempt.current,id=target.Id,started=Date.now(),position=handoff.position();
      const pendingOpening={device:id};
      setSheet({opening:pendingOpening});
      const current=()=>attempt.current===token&&sheet.get().open&&sheet.get().opening===pendingOpening&&handoff.valid();
      void (async()=>{
        try{
          await control.play(id,play.item,{startMs:position,version:play.version});
          let prior:ReturnType<typeof handoffSample>;
          while(Date.now()-started<60_000&&current()){
            await new Promise(resolve=>setTimeout(resolve,3000));
            if(!current())return;
            const sessions=await client.get<SessionInfoDto[]>('/Sessions',{ControllableByUserId:user.Id});
            const sample=handoffSample(sessions.find(s=>s.Id===id&&s.UserId===user.Id),play.item.Id!,started);
            if(confirmedHandoff(prior,sample,position)&&current()){
              setSheet({following:{id,at:Date.now()},open:false});handoff.confirmed();toast.success(t`Playback transferred`);return;
            }
            // Repeated reports are normal between server check-ins; retain the latest valid distinct sample.
            if(!sample)prior=undefined;else if(!prior||sample.at>prior.at)prior=sample;
          }
          if(current())toast.error(t`Handoff not confirmed. Local playback was kept.`);
        }catch{if(current())toast.error(t`Handoff not confirmed. Local playback was kept.`);}
      })();return;
    }
    setSheet({ opening: { device: target.Id! } });
    control.play(target.Id!, play.item, { startMs: play.startMs,version:play.version }).then(
      () => setSheet({ following: { id: target.Id!, at: Date.now() } }),
      () => toast.error(t`The other device could not be reached`)
    );
  };

  return (
    <>
      <Drawer
        data-ui="dialog"
        data-name="remote"
        open={open}
        onOpenChange={(next) => !next && closeRemote()}
        onCloseAutoFocus={restoreFocus}
        title={session?.DeviceName || t`Play on another device`}
        side="right"
        size="sm"
        contentClass="flex flex-col gap-0 overflow-hidden p-0"
        headerClass={cn(
          GUTTER,
          'pb-3 pt-[calc(1rem+env(safe-area-inset-top))]'
        )}
        closeClass="end-[max(0.5rem,env(safe-area-inset-right))] top-[calc(0.75rem+env(safe-area-inset-top))]"
      >
        <div
          data-nav-group
          className={cn(
            GUTTER,
            'min-h-0 flex-1 overflow-y-auto pb-[calc(1rem+env(safe-area-inset-bottom))]'
          )}
        >
          {session && !queueing ? (
            <Remote
              session={session}
              preferred={preferred===session.DeviceId}
              onRemember={()=>remember(preferred===session.DeviceId?null:session.DeviceId??null)}
              starting={
                !!following &&
                following.id === session.Id &&
                Date.now() - following.at < STARTING_MS
              }
              onDevices={() => {attempt.current++;setSheet({opening:{}});setDevice(null);}}
            />
          ) : devices.isLoading ? (
            <LoadingSpinner />
          ) : (
            <Devices devices={(devices.data??[]).filter(s=>s.UserId===user.Id&&(!opening.handoff||s.SupportsMediaControl&&!s.NowPlayingItem)&&(!queueing||!!s.NowPlayingItem&&supportsRemoteCommand(s.SupportedCommands,QUEUE_REMOTE))).sort((a,b)=>Number(b.DeviceId===preferred)-Number(a.DeviceId===preferred))} onPick={pick} preferred={preferred}/>
          )}
        </div>
      </Drawer>
      <FollowingPill
        session={devices.data?.find((s) => s.Id === following?.id)}
        hidden={open}
      />
    </>
  );
}

function Devices({
  devices,
  onPick,preferred,
}: {
  devices: SessionInfoDto[];
  preferred:string|null;
  onPick(device: SessionInfoDto): void;
}) {
  const { user } = useSession();
  if (!devices.length)
    return (
      <p className="py-4 text-sm text-[--muted]">
        <Trans>
          No other device is ready. Open the app on another device signed in
          here, and it shows up.
        </Trans>
      </p>
    );
  return (
    <ul className="space-y-2 py-2">
      {devices.map((device) => {
        const playing = device.NowPlayingItem;
        const detail = [
          device.Client,
          device.UserId !== user.Id && device.UserName,
          playing && itemTitle(playing),
        ]
          .filter(Boolean)
          .join(' · ');
        return (
          <li key={device.Id}>
            <button
              type="button"
              data-ui="remote-device"
              onClick={() => onPick(device)}
              className="flex w-full items-center gap-3 rounded-xl border border-white/10 p-3 text-start transition-colors hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[--ring]"
            >
              <LuCast className="size-5 flex-none text-[--muted]" />
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold">
                  {device.DeviceName}{device.DeviceId===preferred?' · '+t`Remembered`:''}
                </span>
                <span className="block truncate text-xs text-[--muted]">
                  {detail}
                </span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** Where the device's player is now, moved on from its last report while it plays. */
function usePosition(session: SessionInfoDto, durationMs: number) {
  const reported = ticksToMs(session.PlayState?.PositionTicks);
  const at = Date.parse(session.LastPlaybackCheckIn ?? '') || Date.now();
  const paused = !!session.PlayState?.IsPaused;
  const [, tick] = React.useState(0);
  React.useEffect(() => {
    if (paused) return;
    const timer = setInterval(() => tick((n) => n + 1), 1_000);
    return () => clearInterval(timer);
  }, [paused]);
  const moved = paused ? 0 : Math.min(15_000,Math.max(0, Date.now() - at));
  return Math.min(reported + moved, durationMs || Infinity);
}

function Remote({
  session,
  starting,
  onDevices,preferred,onRemember,
}: {
  session: SessionInfoDto;
  starting: boolean;
  preferred:boolean;
  onRemember():void;
  onDevices(): void;
}) {
  const { client,user } = useSession();
  const control = useRemoteControl();
  const item = session.NowPlayingItem;
  const id = session.Id!;
  const durationMs = ticksToMs(item?.RunTimeTicks);
  const position = usePosition(session, durationMs);
  const [seeking, setSeeking] = React.useState<number | null>(null);
  const [handoffEnabled]=useSetting(settings.experimental.deviceHandoff);
  const [pulling,setPulling]=React.useState(false);
  const pullToken=React.useRef(0);
  React.useEffect(()=>()=>{pullToken.current++;},[id]);
  const paused = !!session.PlayState?.IsPaused;
  const commands = session.SupportedCommands ?? [];
  const send = (command: RemotePlaystate, seekMs?: number) =>
    void control
      .playstate(id, command, seekMs)
      .catch(() => toast.error(t`The other device could not be reached`));
  const setTrack = (kind: TrackKind, index: string) =>
    void control
      .track(id, kind, Number(index))
      .catch(() => toast.error(t`The other device could not be reached`));

  const pull=async()=>{
    if(pulling||!item?.Id||!handoffEnabled||playbackNow()||session.UserId!==user.Id||session.PlayState?.IsPaused!==false||!['Movie','Episode'].includes(item.Type??''))return;
    const token=++pullToken.current,start=Date.now(),startMs=position,itemId=item.Id;
    setPulling(true);
    try{
      const current=await client.get<SessionInfoDto[]>('/Sessions',{ControllableByUserId:user.Id});
      const target=current.find(s=>s.Id===id&&s.UserId===user.Id&&s.NowPlayingItem?.Id===itemId&&s.PlayState?.IsPaused===false);
      if(!target||pullToken.current!==token||playbackNow())throw Error();
      const own=client.deviceId.toLowerCase();
      sendRemote({kind:'play',itemId,startMs,sourceId:target.PlayState?.MediaSourceId??undefined,audio:target.PlayState?.AudioStreamIndex??undefined,subtitle:target.PlayState?.SubtitleStreamIndex??undefined});
      let prior:ReturnType<typeof handoffSample>;
      while(Date.now()-start<60_000&&pullToken.current===token){
        await new Promise(resolve=>setTimeout(resolve,3000));
        if(pullToken.current!==token)return;
        const sessions=await client.get<SessionInfoDto[]>('/Sessions',{ControllableByUserId:user.Id});
        const here=sessions.find(s=>s.DeviceId?.toLowerCase()===own&&s.UserId===user.Id);
        const old=sessions.find(s=>s.Id===id&&s.UserId===user.Id);
        if(old?.NowPlayingItem?.Id!==itemId||old.PlayState?.IsPaused!==false)throw Error();
        const sample=handoffSample(here,itemId,start);
        if(confirmedHandoff(prior,sample,startMs)&&pullToken.current===token&&sheet.get().open&&settings.experimental.deviceHandoff.read()){await control.playstate(id,'Stop');toast.success(t`Playback transferred`);closeRemote();return;}
        if(!sample)prior=undefined;else if(!prior||sample.at>prior.at)prior=sample;
      }
      if(pullToken.current===token)toast.error(t`Handoff not confirmed. Original playback was kept.`);
    }catch{if(pullToken.current===token)toast.error(t`Handoff not confirmed. Original playback was kept.`);}
    finally{if(pullToken.current===token)setPulling(false);}
  };
  if (!item)
    return (
      <div className="space-y-4 py-4">
        <p className="text-sm text-[--muted]">
          {starting ? (
            <Trans>Starting…</Trans>
          ) : (
            <Trans>Nothing is playing there.</Trans>
          )}
        </p>
        {session.DeviceId&&<Button intent="gray-outline" onClick={onRemember}>{preferred?t`Forget remembered device`:t`Remember this device`}</Button>}
        {supportsRemoteCommand(commands,EXTENDED_REMOTE)&&<ExtendedControls session={session} playing={false}/>}
        <Button
          intent="gray-outline"
          className="w-full rounded-full"
          onClick={onDevices}
        >
          <Trans>Other devices</Trans>
        </Button>
      </div>
    );

  const streams = item.MediaStreams ?? [];
  const audio = streams.filter((s) => s.Type === 'Audio');
  const subtitles = streams.filter((s) => s.Type === 'Subtitle');
  const art =
    landscapeUrl(client, item, { maxWidth: 640 }) ??
    posterUrl(client, item, { maxWidth: 320 });
  const shownMs = seeking ?? position;
  return (
    <div data-ui="remote" className="space-y-5 py-2">
      <button
        type="button"
        data-ui="remote-title"
        onClick={() => {
          closeRemote();
          navigate(itemPath(item));
        }}
        className="block w-full space-y-3 rounded-xl text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[--ring]"
      >
        {art && (
          <img
            src={art}
            alt=""
            className="aspect-video w-full rounded-xl bg-gray-900 object-cover"
          />
        )}
        <span className="block min-w-0">
          <span className="block truncate font-semibold">
            {itemTitle(item)}
          </span>
          <span className="block truncate text-sm text-[--muted]">
            {itemSubtitle(item)}
          </span>
        </span>
      </button>
      {session.SupportsMediaControl && (
        <>
          {durationMs > 0 && (
            <div className="space-y-1">
              <Slider
                aria-label={t`Position`}
                min={0}
                max={durationMs}
                step={1_000}
                value={[shownMs]}
                onValueChange={([v]) => setSeeking(v)}
                onValueCommit={([v]) => {
                  setSeeking(null);
                  send('Seek', v);
                }}
              />
              <div className="flex justify-between text-xs tabular-nums text-[--muted]">
                <span>{clock(shownMs)}</span>
                <span>{clock(durationMs)}</span>
              </div>
            </div>
          )}
          <div className="flex items-center justify-center gap-2">
            <IconButton
              intent="gray-subtle"
              className="rounded-full"
              icon={<LuSkipBack />}
              aria-label={t`Previous`}
              onClick={() => send('PreviousTrack')}
            />
            <IconButton
              intent="gray-subtle"
              className="rounded-full"
              icon={<LuRotateCcw />}
              aria-label={t`Rewind`}
              onClick={() => send('Rewind')}
            />
            <IconButton
              intent="white"
              size="lg"
              className="rounded-full"
              icon={paused ? <LuPlay /> : <LuPause />}
              aria-label={paused ? t`Play` : t`Pause`}
              onClick={() => send(paused ? 'Unpause' : 'Pause')}
            />
            <IconButton
              intent="gray-subtle"
              className="rounded-full"
              icon={<LuRotateCw />}
              aria-label={t`Fast forward`}
              onClick={() => send('FastForward')}
            />
            <IconButton
              intent="gray-subtle"
              className="rounded-full"
              icon={<LuSkipForward />}
              aria-label={t`Next`}
              onClick={() => send('NextTrack')}
            />
          </div>
          <Button
            intent="gray-outline"
            className="w-full rounded-full"
            leftIcon={<LuSquare />}
            onClick={() => send('Stop')}
          >
            <Trans>Stop</Trans>
          </Button>
        </>
      )}
      {audio.length > 1 && commands.includes('SetAudioStreamIndex') && (
        <Select
          label={t`Audio`}
          options={audio.map((s, i) => ({
            value: String(s.Index),
            label: trackLabel(s, i + 1),
          }))}
          value={String(session.PlayState?.AudioStreamIndex ?? '')}
          onValueChange={(v) => setTrack('audio', v)}
        />
      )}
      {subtitles.length > 0 && commands.includes('SetSubtitleStreamIndex') && (
        <Select
          label={t`Subtitles`}
          options={[
            { value: '-1', label: t`Off` },
            ...subtitles.map((s, i) => ({
              value: String(s.Index),
              label: trackLabel(s, i + 1),
            })),
          ]}
          value={String(session.PlayState?.SubtitleStreamIndex ?? '')}
          onValueChange={(v) => setTrack('subtitle', v)}
        />
      )}
      {handoffEnabled&&['Movie','Episode'].includes(item.Type??'')&&session.UserId===user.Id&&session.PlayState?.IsPaused===false&&!playbackNow()&&<Button intent="gray-outline" disabled={pulling} onClick={()=>void pull()}>{pulling?t`Transferring playback…`:t`Continue on this device`}</Button>}
      {session.DeviceId&&<Button intent="gray-outline" onClick={onRemember}>{preferred?t`Forget remembered device`:t`Remember this device`}</Button>}
      {supportsRemoteCommand(commands,EXTENDED_REMOTE)&&<ExtendedControls session={session} playing/>}
      <Button
        intent="gray-subtle"
        className="w-full rounded-full"
        onClick={onDevices}
      >
        <Trans>Other devices</Trans>
      </Button>
    </div>
  );
}

/** While a device given a title plays it, a way back to its remote. */
function FollowingPill({
  session,
  hidden,
}: {
  session: SessionInfoDto | undefined;
  hidden: boolean;
}) {
  const { following } = useSheet();
  const playing = !!session?.NowPlayingItem;
  React.useEffect(() => {
    if (!following || playing) return;
    const left = following.at + STARTING_MS - Date.now();
    const stop = () => setSheet({ following: null });
    if (left <= 0) return stop();
    const timer = setTimeout(stop, left);
    return () => clearTimeout(timer);
  }, [following, playing]);
  if (!session || !playing || hidden) return null;
  const name = session.DeviceName ?? '';
  return (
    <button
      type="button"
      data-ui="remote-pill"
      onClick={() => openRemote({ device: session.Id! })}
      className="fixed inset-x-0 bottom-[max(1rem,calc(var(--nav-bar)+var(--mini-bar,0px)+0.5rem))] z-[90] mx-auto flex w-fit max-w-[calc(100%-2rem)] items-center gap-2 rounded-full border border-white/10 bg-gray-950/90 px-4 py-2 text-sm shadow-lg backdrop-blur duration-300 animate-in fade-in-0"
    >
      <LuCast className="flex-none" />
      <span className="truncate">
        <Trans>Playing on {name}</Trans>
      </span>
    </button>
  );
}

function ExtendedControls({session,playing}:{session:SessionInfoDto;playing:boolean}){
  const control=useRemoteControl();const [search,setSearch]=React.useState('');
  const send=(action:ExtendedAction)=>void control.command(session.Id!,EXTENDED_REMOTE,{Action:action}).catch(()=>toast.error(t`The other device could not be reached`));
  const nav:{id:ExtendedAction;label:string}[]=[{id:'nav.up',label:t`Up`},{id:'nav.left',label:t`Left`},{id:'nav.select',label:t`Select`},{id:'nav.right',label:t`Right`},{id:'nav.down',label:t`Down`},{id:'back',label:t`Back`},{id:'nav.menu',label:t`Options`},{id:'home',label:t`Home`}];
  const extras:{id:ExtendedAction;label:string}[]=[{id:'player.volumeDown',label:t`Volume down`},{id:'player.volumeUp',label:t`Volume up`},{id:'player.mute',label:t`Mute`},{id:'player.skipSegment',label:t`Skip the intro or credits`},{id:'player.subtitlesEarlier',label:t`Subtitles earlier`},{id:'player.subtitlesLater',label:t`Subtitles later`},{id:'player.speedUp',label:t`Increase playback speed`},{id:'player.stats',label:t`Playback statistics`}];
  return <section className="space-y-3 border-t border-white/10 pt-3"><h3 className="font-semibold">{t`Extended app remote controls`}</h3><div className="grid grid-cols-3 gap-2">{nav.map(x=><Button key={x.id} size="sm" intent="gray-outline" onClick={()=>send(x.id)}>{x.label}</Button>)}</div>{playing?<div className="grid grid-cols-2 gap-2">{extras.map(x=><Button key={x.id} size="sm" intent="gray-outline" onClick={()=>send(x.id)}>{x.label}</Button>)}</div>:<div className="space-y-2"><TextInput value={search} onValueChange={v=>setSearch(v.slice(0,120))} placeholder={t`Search on the other device`}/><Button disabled={!search.trim()} onClick={()=>void control.command(session.Id!,EXTENDED_REMOTE,{Action:'search-text',Text:search.trim()}).catch(()=>toast.error(t`The other device could not be reached`))}>{t`Search`}</Button></div>}</section>;
}
