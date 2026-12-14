import { plural, t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import React from 'react';
import {
  LuActivity,
  LuArrowLeftRight,
  LuAudioLines,
  LuCaptions,
  LuCaptionsOff,
  LuCheck,
  LuChevronDown,
  LuChevronLeft,
  LuChevronRight,
  LuCrop,
  LuEar,
  LuFilePlus,
  LuGalleryVerticalEnd,
  LuGauge,
  LuLayers,
  LuListOrdered,
  LuListVideo,
  LuMaximize,
  LuMinimize,
  LuMinus,
  LuPictureInPicture,
  LuPlus,
  LuRatio,
  LuSignalHigh,
  LuSlidersHorizontal,
  LuStretchHorizontal,
  LuTimer,
  LuTv,
  LuType,
  LuUndo2,
  LuUsers,
  LuWandSparkles,
} from 'react-icons/lu';
import {
  DropdownMenu,
  DropdownMenuItem,
  DropdownMenuLabel,
} from '@aiostreams/ui/dropdown-menu';
import { cn } from '@aiostreams/ui/core/styling';
import { Drawer } from '@aiostreams/ui/drawer';
import { useRestoreFocus } from '@/lib/input';
import { itemTitle, itemSubtitle } from '@/lib/format';
import type { BaseItemDto } from '@/lib/jellyfin/types';
import { sameLanguage, tagName } from '@/lib/languages';
import { useSession } from '@/lib/jellyfin/session';
import { storage } from '@/lib/storage';
import { trackDetail } from '@/lib/performance/tv-player';
import { readSeriesTracks, editSeriesTracks, seriesTracksKey, audioPreference, subtitlePreference, type SeriesTracks, type SeriesSound } from '@/lib/playback/series-tracks';
import { currentHost } from '@/lib/hosts';
import { audioBoost } from '@/lib/playback/sound-levels';
import { SERIES_SOUND_EVENT } from '@/lib/hosts/shell/player';
import type { PlayerController, Track } from '@/lib/playback/controller';
import {
  settings,
  useSetting,
  AUDIO_DELAY_LIMIT_MS,
  DIALOGUE_BOOSTS,
  SUBTITLE_POSITION_MAX,
  SUBTITLE_POSITION_MIN,
  SUBTITLE_SIZES,
  VIDEO_FITS,
  type VideoFit,
} from '@/lib/settings';
import {
  audioDelayLabel,
  dialogueLabel,
  stepAudioDelay,
  AUDIO_BOOSTS, nightStrengthLabel, supportsAdvancedSound, useNightStrength,
} from '@/lib/playback/sound';
import { delayLabel, SUBTITLE_DELAY_STEP_MS } from '@/lib/subtitles/delay';
import {
  stepSubtitleHeight,
  stepSubtitleSize,
  subtitleSizeLabel,
} from '@/lib/subtitles/style';
import { splitByLanguage, subtitleType } from '@/lib/subtitles/tracks';
import {
  audioLanguages,
  subtitleLanguages,
  usePlaybackPrefs,
} from '@/lib/jellyfin/user-config';
import { ControlButton } from './buttons';
import { useParty } from '@/lib/party/party';
import { RATES, rateLabel } from './keys';
import { useLatest } from '@/hooks/use-latest';
import { qualityOptions } from '@/lib/playback/quality';
import {
  controlShown,
  type BottomControl,
  type PlayerControlPreferences,
} from '@/lib/player-controls';

/** Opens in the menu's place from a row under its list. */
interface MenuPage {
  name: string;
  label: string;
  icon: React.ReactNode;
  value?: string;
  content: React.ReactNode;
}

function Menu({
  name,
  label,
  icon,
  options,
  value,
  onSelect,
  open,
  onOpenChange,
  action,
  pages = [],
  more,
}: {
  name: string;
  label: string;
  icon: React.ReactNode;
  options: Track[];
  value: string | null;
  onSelect(id: string | null): void;
  open: boolean;
  onOpenChange(open: boolean): void;
  action?: { name: string; label: string; icon: React.ReactNode; run(): void };
  pages?: MenuPage[];
  /** Listed after a press on `label`, which stands in for them until the menu closes. */
  more?: { label: string; options: Track[] };
}) {
  const [expanded, setExpanded] = React.useState(false);
  const [pageName, setPageName] = React.useState<string | null>(null);
  const firstMore = React.useRef<HTMLDivElement>(null);
  const back = React.useRef<HTMLDivElement>(null);
  const rows = React.useRef(new Map<string, HTMLDivElement>());
  const left = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (open) return;
    setExpanded(false);
    setPageName(null);
    left.current = null;
  }, [open]);
  React.useEffect(() => {
    if (expanded) firstMore.current?.focus();
  }, [expanded]);
  React.useEffect(() => {
    if (pageName) back.current?.focus();
    else if (left.current) rows.current.get(left.current)?.focus();
  }, [pageName]);
  const page = pages.find((p) => p.name === pageName);
  const item = (option: Track, ref?: React.Ref<HTMLDivElement>) => (
    <DropdownMenuItem
      key={option.id}
      ref={ref}
      data-ui="player-menu-item"
      data-selected={(value ?? '') === option.id || undefined}
      onClick={() => onSelect(option.id === '' ? null : option.id)}
    >
      <LuCheck
        className={cn(
          'flex-none',
          (value ?? '') === option.id ? 'opacity-100' : 'opacity-0'
        )}
      />
      <span className="min-w-0 [overflow-wrap:anywhere]">
        {option.label}
        {option.detail && (
          <span
            data-name="detail"
            className="line-clamp-2 text-[0.8em] text-gray-400"
          >
            {option.detail}
          </span>
        )}
      </span>
    </DropdownMenuItem>
  );
  return (
    <DropdownMenu
      data-ui="player-menu"
      data-name={name}
      side="top"
      align="end"
      sideOffset={8}
      open={open}
      onOpenChange={onOpenChange}
      onEscapeKeyDown={(e) => {
        if (!page) return;
        e.preventDefault();
        setPageName(null);
      }}
      // Focus stays on what an item opened, rather than going back to the button.
      onCloseAutoFocus={(e) => {
        const at = document.activeElement;
        if (at && at !== document.body) e.preventDefault();
      }}
      className="flex max-h-[60vh] min-w-[12rem] max-w-[min(22rem,90vw)] flex-col bg-gray-950/95"
      trigger={
        <ControlButton name={name} label={label}>
          {icon}
        </ControlButton>
      }
    >
      {page ? (
        <>
          <DropdownMenuItem
            ref={back}
            data-ui="player-menu-action"
            data-name="back"
            className="font-semibold"
            onSelect={(e) => {
              e.preventDefault();
              setPageName(null);
            }}
          >
            <LuChevronLeft className="flex-none rtl:-scale-x-100" />
            {page.label}
          </DropdownMenuItem>
          <div
            data-ui="player-menu-page"
            data-name={page.name}
            className="-mx-2 min-h-0 overflow-y-auto px-2"
          >
            {page.content}
          </div>
        </>
      ) : (
        <>
          <DropdownMenuLabel>{label}</DropdownMenuLabel>
          {/* The list scrolls under the pinned page rows; a short screen scrolls both together. */}
          <div className="-mx-2 flex min-h-0 flex-col overflow-x-hidden px-2 [@media(max-height:640px)]:overflow-y-auto">
            {pages.length > 0 && (
              <div
                data-ui="player-menu-pages"
                className="-mx-2 mb-1 shrink-0 border-b px-2 pb-1"
              >
                {pages.map((p) => (
                  <DropdownMenuItem
                    key={p.name}
                    ref={(el) => {
                      if (el) rows.current.set(p.name, el);
                      else rows.current.delete(p.name);
                    }}
                    data-ui="player-menu-action"
                    data-name={p.name}
                    onSelect={(e) => {
                      e.preventDefault();
                      left.current = p.name;
                      setPageName(p.name);
                    }}
                  >
                    {p.icon}
                    <span className="flex-1">{p.label}</span>
                    {p.value && (
                      <span className="ms-3 tabular-nums text-[--muted]">
                        {p.value}
                      </span>
                    )}
                    <LuChevronRight className="!me-0 ms-1 flex-none rtl:-scale-x-100" />
                  </DropdownMenuItem>
                ))}
              </div>
            )}
            <div className="min-h-0 overflow-y-auto [@media(max-height:640px)]:shrink-0 [@media(max-height:640px)]:overflow-y-visible">
              {options.map((option) => item(option))}
              {more &&
                more.options.length > 0 &&
                (expanded ? (
                  more.options.map((option, i) =>
                    item(option, i === 0 ? firstMore : undefined)
                  )
                ) : (
                  <DropdownMenuItem
                    data-ui="player-menu-action"
                    data-name="more"
                    onSelect={(e) => {
                      e.preventDefault();
                      setExpanded(true);
                    }}
                  >
                    <LuChevronDown className="flex-none" />
                    {more.label}
                  </DropdownMenuItem>
                ))}
              {action && (
                <DropdownMenuItem
                  data-ui="player-menu-action"
                  data-name={action.name}
                  onClick={action.run}
                >
                  {action.icon}
                  {action.label}
                </DropdownMenuItem>
              )}
            </div>
          </div>
        </>
      )}
    </DropdownMenu>
  );
}

export const fitLabel = (fit: VideoFit) =>
  ({ fit: t`Fit`, crop: t`Crop`, stretch: t`Stretch` })[fit];

const FIT_ICONS: Record<VideoFit, React.ReactNode> = {
  fit: <LuRatio />,
  crop: <LuCrop />,
  stretch: <LuStretchHorizontal />,
};

function FitButton({ notice, player }: { player: PlayerController; notice: (text: string) => void }) {
  const { pictureFit: fit, changeFit: setFit } = player;
  const next = VIDEO_FITS[(VIDEO_FITS.indexOf(fit) + 1) % VIDEO_FITS.length];
  const current = fitLabel(fit);
  const coming = fitLabel(next);
  return (
    <ControlButton
      name="fit"
      label={t`Picture: ${current}`}
      onClick={() => {
        setFit(next);
        notice(t`Picture: ${coming}`);
      }}
    >
      {FIT_ICONS[fit]}
    </ControlButton>
  );
}

const keepOpen = (e: Event) => e.preventDefault();
const TrackPanelContext = React.createContext(false);
/** Reuse the actual timing and sound actions in either a Radix menu or drawer. */
function TrackAction({ onSelect, onClick, className, children, disabled, 'aria-label': label }: {
  onSelect?: (event: Event) => void; onClick?: () => void;
  className?: string; children?: React.ReactNode; disabled?: boolean; 'aria-label'?: string;
}) {
  const panel = React.useContext(TrackPanelContext);
  if (!panel) return <DropdownMenuItem onSelect={onSelect} onClick={onClick}
    className={className} disabled={disabled} aria-label={label}>{children}</DropdownMenuItem>;
  return <button type="button" onClick={onClick} disabled={disabled} aria-label={label}
    className={cn('flex min-h-9 items-center gap-2 rounded-lg px-3 py-2 text-start hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white disabled:opacity-40', className)}>
    {children}
  </button>;
}

interface Step {
  label: string;
  /** Missing at the end of the range. */
  onClick?: () => void;
}

const enabled = (el: Element) => !el.hasAttribute('data-disabled');

/** In a menu, left and right move along a row of items, and up and down step over the rest of it. */
function rowKeys(e: React.KeyboardEvent<HTMLDivElement>) {
  const row = e.currentTarget;
  const own = [...row.querySelectorAll('[role=menuitem]')].filter(enabled);
  const at = own.indexOf(e.target as Element);
  const menu = row.closest('[role=menu]');
  if (at < 0 || !menu) return;
  let to: Element | undefined;
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    const rtl = getComputedStyle(row).direction === 'rtl';
    to = own[at + ((e.key === 'ArrowRight') !== rtl ? 1 : -1)];
  } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    const all = [...menu.querySelectorAll('[role=menuitem]')].filter(enabled);
    const down = e.key === 'ArrowDown';
    to = all[all.indexOf(down ? own.at(-1)! : own[0]) + (down ? 1 : -1)];
  }
  if (!(to instanceof HTMLElement)) return;
  e.preventDefault();
  e.stopPropagation();
  to.focus();
}

function Stepper({
  label,
  value,
  less,
  more,
}: {
  label?: string;
  value: string;
  less: Step;
  more: Step;
}) {
  const row = React.useRef<HTMLDivElement>(null);
  const pending = React.useRef<0 | 1 | null>(null);
  const buttons = () => row.current?.querySelectorAll<HTMLElement>('button, [role=menuitem]');
  // Capture focus before React disables the just-used control. Restore it to
  // the other end of this row in the same commit, before the next D-pad press.
  React.useLayoutEffect(() => {
    const index = pending.current;
    pending.current = null;
    if (index === null || (index === 0 ? less.onClick : more.onClick)) return;
    if (!(index === 0 ? more.onClick : less.onClick)) return;
    buttons()?.[1 - index]?.focus({ preventScroll: true });
  });
  const button = (step: Step, icon: React.ReactNode, index: 0 | 1) => (
    <TrackAction
      onSelect={keepOpen}
      onClick={step.onClick && (() => {
        pending.current = document.activeElement === buttons()?.[index] ? index : null;
        step.onClick?.();
      })}
      disabled={!step.onClick}
      className="justify-center"
      aria-label={step.label}
    >
      {icon}
    </TrackAction>
  );
  return (
    <div
      ref={row}
      className="flex items-center gap-1 px-1 pb-1"
      onKeyDownCapture={rowKeys}
    >
      {label && <span className="flex-1 px-1 text-sm">{label}</span>}
      {button(less, <LuMinus />, 0)}
      <span
        className={cn(
          'min-w-16 text-center text-sm tabular-nums',
          !label && 'flex-1'
        )}
      >
        {value}
      </span>
      {button(more, <LuPlus />, 1)}
    </div>
  );
}

function SubtitleStyleSteppers() {
  const [size] = useSetting(settings.subtitle.size);
  const [height] = useSetting(settings.subtitle.position);
  const at = SUBTITLE_SIZES.indexOf(size);
  return (
    <>
      <Stepper
        label={t`Size`}
        value={subtitleSizeLabel(size)}
        less={{
          label: t`Smaller subtitles`,
          onClick: at > 0 ? () => stepSubtitleSize(-1) : undefined,
        }}
        more={{
          label: t`Bigger subtitles`,
          onClick:
            at < SUBTITLE_SIZES.length - 1
              ? () => stepSubtitleSize(1)
              : undefined,
        }}
      />
      <Stepper
        label={t`Height`}
        value={t`${height}%`}
        less={{
          label: t`Lower subtitles`,
          onClick:
            height > SUBTITLE_POSITION_MIN
              ? () => stepSubtitleHeight(-1)
              : undefined,
        }}
        more={{
          label: t`Raise subtitles`,
          onClick:
            height < SUBTITLE_POSITION_MAX
              ? () => stepSubtitleHeight(1)
              : undefined,
        }}
      />
    </>
  );
}

function SoundControls({ item }: { item?: BaseItemDto }) {
  const [globalBoost, setGlobalBoost] = useSetting(settings.audio.dialogueBoost);
  const [nightMode, setNightMode] = useSetting(settings.audio.nightMode);
  const [globalStrength, setGlobalStrength] = useNightStrength();
  const [globalOverall, setGlobalOverall] = useSetting(settings.audio.overallBoost);
  const [seriesEnabled] = useSetting(settings.experimental.seriesSound);
  const advanced = supportsAdvancedSound();
  const { client, user } = useSession();
  const key = seriesTracksKey(client.base, user.Id!);
  const seriesId = item?.Type === 'Episode' ? item.SeriesId : undefined;
  const [, refresh] = React.useReducer((n: number) => n + 1, 0);
  React.useEffect(() => {
    const receive = () => refresh();
    window.addEventListener(SERIES_SOUND_EVENT, receive);
    window.addEventListener('aiostreams-app-sync-profile-data', receive);
    return () => {
      window.removeEventListener(SERIES_SOUND_EVENT, receive);
      window.removeEventListener('aiostreams-app-sync-profile-data', receive);
    };
  }, []);
  // Display and change the actual effective sound, not masked global settings.
  const override = advanced && seriesEnabled && seriesId
    ? readSeriesTracks(storage.get<unknown>(key)).find(entry => entry.seriesId === seriesId)?.sound
    : undefined;
  const changeOverride = (patch: Partial<SeriesSound>) => {
    if (!override || !seriesId) return;
    const entries = readSeriesTracks(storage.get<unknown>(key));
    const current = entries.find(entry => entry.seriesId === seriesId)?.sound;
    if (!current) return;
    storage.set(key, editSeriesTracks(entries, seriesId, { sound: { ...current, ...patch } }));
    window.dispatchEvent(new Event('aiostreams-app-sync-profile-dirty'));
    window.dispatchEvent(new Event(SERIES_SOUND_EVENT));
  };
  const boost = override?.dialogueBoost ?? globalBoost;
  const strength = override?.nightStrength ?? globalStrength;
  const overall = override?.overallBoost ?? globalOverall;
  const setBoost = (n: number) => override ? changeOverride({ dialogueBoost: n }) : setGlobalBoost(n);
  const setOverall = (n: number) => override ? changeOverride({ overallBoost: n }) : setGlobalOverall(n);
  const setStrength = (n: number) => override ? changeOverride({ nightStrength: n as SeriesSound['nightStrength'] }) : setGlobalStrength(n);
  const overallAt = AUDIO_BOOSTS.indexOf(overall as typeof AUDIO_BOOSTS[number]);
  const [delay, setDelay] = useSetting(settings.audio.delayMs);
  const at = DIALOGUE_BOOSTS.indexOf(boost);
  return (
    <>
      {override && <p className="px-3 text-sm text-gray-300"><Trans>Series sound override active</Trans></p>}
      {advanced && <Stepper label={t`Overall audio boost`} value={dialogueLabel(overall)}
        less={{label:t`Less overall audio boost`,onClick:overallAt > 0 ? () => setOverall(AUDIO_BOOSTS[overallAt-1]) : undefined}}
        more={{label:t`More overall audio boost`,onClick:overallAt < AUDIO_BOOSTS.length-1 ? () => setOverall(AUDIO_BOOSTS[overallAt+1]) : undefined}} />}
      <Stepper
        label={t`Dialogue boost`}
        value={dialogueLabel(boost)}
        less={{
          label: t`Less dialogue boost`,
          onClick: at > 0 ? () => setBoost(DIALOGUE_BOOSTS[at - 1]) : undefined,
        }}
        more={{
          label: t`More dialogue boost`,
          onClick:
            at < DIALOGUE_BOOSTS.length - 1
              ? () => setBoost(DIALOGUE_BOOSTS[at + 1])
              : undefined,
        }}
      />
      <Stepper
        label={t`Delay`}
        value={audioDelayLabel(delay)}
        less={{
          label: t`Play the sound earlier`,
          onClick:
            delay > -AUDIO_DELAY_LIMIT_MS
              ? () => stepAudioDelay(-1)
              : undefined,
        }}
        more={{
          label: t`Play the sound later`,
          onClick:
            delay < AUDIO_DELAY_LIMIT_MS ? () => stepAudioDelay(1) : undefined,
        }}
      />
      {advanced ? <Stepper label={t`Night mode`} value={nightStrengthLabel(strength)}
        less={{label:t`Less night mode compression`,onClick:strength > 0 ? () => setStrength(strength-1) : undefined}}
        more={{label:t`More night mode compression`,onClick:strength < 3 ? () => setStrength(strength+1) : undefined}} /> : <TrackAction
        onSelect={keepOpen}
        onClick={() => setNightMode(!nightMode)}
      >
        <LuCheck
          className={cn('flex-none', nightMode ? 'opacity-100' : 'opacity-0')}
        />
        <Trans>Night mode</Trans>
      </TrackAction>}
      {delay !== 0 && (
        <TrackAction onSelect={keepOpen} onClick={() => setDelay(0)}>
          <LuUndo2 className="flex-none rtl:-scale-x-100" />
          <Trans>Reset delay</Trans>
        </TrackAction>
      )}
    </>
  );
}

function SubtitleTiming({
  delayMs,
  onChange,
  autoSync,
  onSyncByEar,
  onSyncToLine,
}: {
  delayMs: number;
  onChange(ms: number): void;
  autoSync?: PlayerController['autoSync'];
  onSyncByEar(): void;
  onSyncToLine?: () => void;
}) {
  const status = autoSync?.status;
  const said =
    status &&
    {
      hand: t`Set by hand`,
      synced: t`Synced automatically`,
      retimed: t`Retimed and synced automatically`,
      unmatched: t`Doesn't match the video's own subtitles`,
      speed: t`Runs at a different speed to the video`,
    }[status];
  return (
    <>
      <Stepper
        value={delayLabel(delayMs)}
        less={{
          label: t`Show subtitles earlier`,
          onClick: () => onChange(delayMs - SUBTITLE_DELAY_STEP_MS),
        }}
        more={{
          label: t`Show subtitles later`,
          onClick: () => onChange(delayMs + SUBTITLE_DELAY_STEP_MS),
        }}
      />
      {said && (
        <p
          data-ui="player-sync-status"
          data-status={status}
          className="px-2 pb-2 text-center text-xs text-[--muted]"
        >
          {said}
        </p>
      )}
      {status === 'hand' && (
        <TrackAction onClick={autoSync?.run}>
          <LuWandSparkles className="flex-none" />
          <Trans>Sync automatically</Trans>
        </TrackAction>
      )}
      <TrackAction onClick={onSyncByEar}>
        <LuEar className="flex-none" />
        <Trans>Sync by ear…</Trans>
      </TrackAction>
      {onSyncToLine && (
        <TrackAction onClick={onSyncToLine}>
          <LuListVideo className="flex-none" />
          <Trans>Sync to a line…</Trans>
        </TrackAction>
      )}
      {!autoSync && delayMs !== 0 && (
        <TrackAction onSelect={keepOpen} onClick={() => onChange(0)}>
          <LuUndo2 className="flex-none rtl:-scale-x-100" />
          <Trans>Reset</Trans>
        </TrackAction>
      )}
    </>
  );
}


type TrackTab = 'subtitles' | 'audio' | 'style' | 'series';
function SeriesTrackSettings({ item, player }: { item: BaseItemDto; player: PlayerController }) {
  const { client, user } = useSession();
  const key = seriesTracksKey(client.base, user.Id!);
  const id = item.SeriesId!;
  const [list, setList] = React.useState(() => readSeriesTracks(storage.get<unknown>(key)));
  React.useEffect(() => {
    const reload = () => setList(readSeriesTracks(storage.get<unknown>(key)));
    const receive = (e: Event) => { if ((e as CustomEvent).detail === key) reload(); };
    reload();
    window.addEventListener('aiostreams-app-sync-profile-data', receive);
    return () => window.removeEventListener('aiostreams-app-sync-profile-data', receive);
  }, [key]);
  const saved = list.find(entry => entry.seriesId === id);
  const [soundEnabled]=useSetting(settings.experimental.seriesSound);
  const [globalOverall]=useSetting(settings.audio.overallBoost);
  const [globalDialogue]=useSetting(settings.audio.dialogueBoost);
  const [globalNight]=useNightStrength();
  const sound:SeriesSound=saved?.sound??{overallBoost:audioBoost(globalOverall),dialogueBoost:audioBoost(globalDialogue),nightStrength:globalNight};
  const write = (patch: Partial<Pick<SeriesTracks, 'audio' | 'subtitle' | 'sound'>>) => {
    const next = editSeriesTracks(readSeriesTracks(storage.get<unknown>(key)), id, patch);
    storage.set(key, next);
    setList(next);
    window.dispatchEvent(new Event('aiostreams-app-sync-profile-dirty'));
    window.dispatchEvent(new Event(SERIES_SOUND_EVENT));
  };
  const audio = player.audioTracks.find(track => track.id === player.state.audio);
  const subtitle = player.subtitleTracks.find(track => track.id === player.state.subtitle);
  const chosenAudio = audio && audio.audioKind && audioPreference(audio.lang, audio.audioKind);
  const chosenSubtitle = player.state.subtitle === null ? null :
    subtitle && subtitlePreference(subtitle.lang, subtitleType(subtitle.facts ?? { title: subtitle.detail ?? subtitle.label }));
  const kindLabel = (kind: string) => ({
    main: t`Main`, description: t`Audio description`, commentary: t`Commentary`,
    normal: t`Normal`, forced: t`Forced`, signs: t`Signs and songs`, sdh: t`SDH`,
  } as Record<string, string>)[kind] ?? kind;
  const describe = (choice?: { lang: string; kind: string } | null) =>
    choice === undefined ? t`Use global settings` : choice === null ? t`Off` : [tagName(choice.lang) ?? choice.lang, kindLabel(choice.kind)].join(' · ');
  return <div className="space-y-3">
    <p className="px-3 text-xs font-semibold uppercase tracking-wide text-gray-400">{item.SeriesName ?? t`Series preferences`}</p>
    <p className="px-3 text-sm text-gray-300"><Trans>Save the current tracks for future episodes of this series. Ordinary track changes remain temporary until saved here.</Trans></p>
    <div className="space-y-1 rounded-xl border border-white/15 p-2">
      <p className="px-3 font-semibold"><Trans>Preferred audio</Trans></p>
      <p className="px-3 text-sm text-gray-300">{describe(saved?.audio)}</p>
      <TrackAction disabled={!chosenAudio || !player.state.loaded} onClick={() => chosenAudio && write({ audio: chosenAudio })}><LuCheck /><Trans>Save current audio for this series</Trans></TrackAction>
      <TrackAction disabled={!saved?.audio} onClick={() => write({ audio: undefined })}><LuUndo2 /><Trans>Use global audio settings</Trans></TrackAction>
    </div>
    <div className="space-y-1 rounded-xl border border-white/15 p-2">
      <p className="px-3 font-semibold"><Trans>Preferred subtitles</Trans></p>
      <p className="px-3 text-sm text-gray-300">{describe(saved?.subtitle)}</p>
      <TrackAction disabled={chosenSubtitle === undefined || !player.state.loaded} onClick={() => chosenSubtitle !== undefined && write({ subtitle: chosenSubtitle })}><LuCheck /><Trans>Save current subtitles for this series</Trans></TrackAction>
      <TrackAction disabled={saved?.subtitle === undefined} onClick={() => write({ subtitle: undefined })}><LuUndo2 /><Trans>Use global subtitle settings</Trans></TrackAction>
    </div>
    {soundEnabled&&supportsAdvancedSound()&&player.sound&&<div className="space-y-2 rounded-xl border border-white/15 p-2"><p className="px-3 font-semibold"><Trans>Per-series sound processing</Trans></p><p className="px-3 text-sm text-gray-300">{saved?.sound?t`Series sound override active`:t`Use global settings`}</p>
      {player.state.passthrough?<p className="px-3 text-sm text-gray-300"><Trans>Audio processing is unavailable during passthrough.</Trans></p>:<>
      {(['overallBoost','dialogueBoost','nightStrength'] as const).map(field=>{
        const levels=field==='nightStrength'?[0,1,2,3]:[0,3,6,9,12];const at=levels.indexOf(sound[field]);const label=field==='overallBoost'?t`Overall audio boost`:field==='dialogueBoost'?t`Dialogue boost`:t`Night mode`;
        const change=(n:number)=>write({sound:{...sound,[field]:n} as SeriesSound});
        return <Stepper key={field} label={label} value={field==='nightStrength'?nightStrengthLabel(sound.nightStrength):dialogueLabel(sound[field])} less={{label:t`Decrease`,onClick:at>0?()=>change(levels[at-1]):undefined}} more={{label:t`Increase`,onClick:at<levels.length-1?()=>change(levels[at+1]):undefined}}/>;
      })}<TrackAction onClick={()=>write({sound})}><LuCheck/><Trans>Save sound settings for this series</Trans></TrackAction></>}
      <TrackAction disabled={!saved?.sound} onClick={()=>write({sound:undefined})}><LuUndo2/><Trans>Use global sound settings</Trans></TrackAction></div>}
    <p className="px-3 text-sm text-gray-300"><Trans>Saved choices follow your profile when App Sync playback settings are enabled. If the preferred subtitle kind is unavailable, subtitles stay off rather than selecting a different language or type.</Trans></p>
  </div>;
}
function UnifiedTracks({ item, player, open, onOpenChange, onAddFile, onSyncByEar, onSyncToLine }: {
  item: BaseItemDto; player: PlayerController; open: boolean; onOpenChange(open: boolean): void;
  onAddFile(): void; onSyncByEar(): void; onSyncToLine(): void;
}) {
  const { state } = player;
  const { prefs, update, locked, isLoading } = usePlaybackPrefs();
  const [tab, setTab] = React.useState<TrackTab>('subtitles');
  const restore = useRestoreFocus(open);
  React.useEffect(() => {
    if (tab === 'series' && (item.Type !== 'Episode' || !item.SeriesId || player.external)) setTab('subtitles');
  }, [tab, item.Type, item.SeriesId, player.external]);
  const tabs: { id: TrackTab; label: string }[] = [
    { id: 'subtitles', label: t`Subtitles` },
    { id: 'audio', label: t`Audio` },
    { id: 'style', label: t`Sync & style` },
    ...(item.Type === 'Episode' && item.SeriesId && !player.external ? [{ id: 'series' as const, label: t`Series` }] : []),
  ];
  const rows = tab === 'audio' ? player.audioTracks : player.subtitleTracks;
  const selected = tab === 'audio' ? state.audio : state.subtitle;
  const languages = tab === 'audio' ? audioLanguages(prefs) : subtitleLanguages(prefs);
  const preferred = (track: Track) => languages.some(lang => sameLanguage(lang, track.lang));
  const pinned = rows.filter(track => track.id === selected || preferred(track));
  const pinnedIds = new Set(pinned.map(track => track.id));
  const others = rows.filter(track => !pinnedIds.has(track.id));
  const count = rows.length;
  const closeThen = (action: () => void) => {
    onOpenChange(false);
    action();
  };
  const row = (track: Track) => (
    <button key={track.id} type="button" data-ui="player-menu-item"
      data-selected={(selected ?? '') === track.id || undefined}
      aria-pressed={(selected ?? '') === track.id}
      onClick={() => tab === 'audio' ? player.setAudio(track.id) : player.setSubtitle(track.id || null)}
      className={cn('flex w-full min-w-0 items-center gap-2 rounded-lg px-3 py-2 text-start focus-visible:outline focus-visible:outline-2 focus-visible:outline-white',
        (selected ?? '') === track.id ? 'bg-white/20 text-white' : 'text-white/85 hover:bg-white/10')}>
      <LuCheck className={cn('flex-none', (selected ?? '') !== track.id && 'opacity-0')} />
      <span className="min-w-0 flex-1">
        <span className="block break-words">{track.label}</span>
        {trackDetail(track.label,track.detail) && <span className="block text-xs text-gray-300">{trackDetail(track.label,track.detail)}</span>}
      </span>
      {(selected ?? '') === track.id ? <span className="rounded bg-white/15 px-1.5 text-xs"><Trans>Active</Trans></span>
        : preferred(track) ? <span className="rounded bg-white/10 px-1.5 text-xs"><Trans>Preferred</Trans></span> : null}
      {track.file === true && <span className="text-xs text-gray-300"><Trans>In the file</Trans></span>}
      {track.file === false && <span className="text-xs text-gray-300"><Trans>External</Trans></span>}
    </button>
  );
  return <TrackPanelContext.Provider value={true}>
    <Drawer data-ui="player-menu" data-name="audio-subtitles"
      open={open} onOpenChange={onOpenChange} onCloseAutoFocus={restore}
      title={t`Audio & subtitles`} headerClass="sr-only" side="left" size="md"
      overlayClass="!bg-transparent"
      contentClass="flex flex-col gap-0 overflow-hidden !bg-black/85 p-0 text-white"
      closeClass="end-2 top-[calc(0.75rem+env(safe-area-inset-top))]">
      <div className="flex-none space-y-3 px-4 pb-3 pt-[calc(1rem+env(safe-area-inset-top))]">
        <p className="pe-10 text-xl font-semibold"><Trans>Audio & subtitles</Trans></p>
        <p className="truncate text-sm text-gray-300">{itemTitle(item)} {itemSubtitle(item)}</p>
        <div className="flex gap-1 rounded-full border border-white/25 p-1" role="group" aria-label={t`Audio & subtitles`}>
          {tabs.map(({ id, label }) => <button key={id} type="button" aria-pressed={tab === id}
            data-nav-start={tab === id || undefined} onClick={() => setTab(id)}
            className={cn('min-w-0 flex-1 rounded-full px-2 py-2 text-sm font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-white',
              tab === id ? 'bg-white/20 text-white' : 'text-white/75')}>{label}</button>)}
        </div>
      </div>
      <div data-nav-group className="min-h-0 flex-1 space-y-2 overflow-y-auto px-3 pb-5">
        {tab === 'series' && item.SeriesId ? <SeriesTrackSettings item={item} player={player} /> : tab !== 'style' ? <>
          <p className="px-3 text-xs font-semibold uppercase tracking-wide text-gray-400"><Trans>Pinned</Trans></p>
          {tab === 'subtitles' && row({ id: '', label: t`Off` })}
          {pinned.map(row)}
          {others.length > 0 && <>
            <p className="border-t border-white/15 px-3 pt-3 text-xs font-semibold uppercase tracking-wide text-gray-400">{t`All languages (${count})`}</p>
            {others.map(row)}
          </>}
          {tab === 'audio' && !rows.length && <p className="px-3 py-2 text-sm text-gray-300"><Trans>No audio tracks available</Trans></p>}
          {tab === 'subtitles' && player.subtitleFiles && <TrackAction onClick={() => closeThen(onAddFile)}><LuFilePlus /><Trans>Add a file…</Trans></TrackAction>}
          {item.Type === 'Episode' && !locked && !isLoading && <div className="border-t border-white/15 pt-2">
            {tab === 'audio' ? <TrackAction onClick={() => update({ RememberAudioSelections: prefs.RememberAudioSelections === false })}>
              <LuCheck className={cn(prefs.RememberAudioSelections === false && 'opacity-0')} /><Trans>Remember audio selections for shows</Trans>
            </TrackAction> : <TrackAction onClick={() => update({ RememberSubtitleSelections: prefs.RememberSubtitleSelections === false })}>
              <LuCheck className={cn(prefs.RememberSubtitleSelections === false && 'opacity-0')} /><Trans>Remember subtitle selections for shows</Trans>
            </TrackAction>}
          </div>}
          {tab === 'audio' && player.sound && <div className="space-y-2 border-t border-white/15 pt-3">
            <p className="px-3 text-xs font-semibold uppercase tracking-wide text-gray-400"><Trans>Sound</Trans></p>
            {state.passthrough ? <p className="px-3 text-sm text-gray-300"><Trans>Audio processing is unavailable during passthrough.</Trans></p> : <SoundControls item={item} />}
          </div>}
        </> : <>
          {state.subtitle && player.setSubtitleDelay && <div className="space-y-2">
            <p className="px-3 text-xs font-semibold uppercase tracking-wide text-gray-400"><Trans>Subtitle timing</Trans></p>
            <SubtitleTiming delayMs={state.subtitleDelayMs} onChange={player.setSubtitleDelay}
              autoSync={player.autoSync} onSyncByEar={() => closeThen(onSyncByEar)}
              onSyncToLine={player.subtitleLines && (player.canReadSubtitle?.(state.subtitle) ?? true) ? () => closeThen(onSyncToLine) : undefined} />
          </div>}
          {state.subtitle && !player.external && <div className="space-y-2">
            <p className="px-3 text-xs font-semibold uppercase tracking-wide text-gray-400"><Trans>Subtitle style</Trans></p>
            <SubtitleStyleSteppers />
          </div>}
          {!state.subtitle && <p className="px-3 py-2 text-sm text-gray-300"><Trans>Select subtitles to adjust timing and style.</Trans></p>}
        </>}
      </div>
    </Drawer>
  </TrackPanelContext.Provider>;
}

/** Where the server converts a version, the most it may stream at, which starts it again. */
export interface Quality {
  value: number;
  select(bitrate: number): void;
}

export interface PlayerControlEntry {
  id: BottomControl;
  element: React.ReactNode;
}

/** Build the available option controls once, retaining the shared menu state.
 * The player places them beside its transport and volume controls. */
export function OptionButtons({
  item,
  unifiedTracks = false,
  player,
  onMenu,
  onVersions,
  onEpisodes,
  onChapters,
  onChannels,
  onLastChannel,
  onPlaylist,
  onAddFile,
  onSyncByEar,
  onSyncToLine,
  onParty,
  quality,
  notice,
  preferences,
  render,
}: {
  item?: BaseItemDto;
  unifiedTracks?: boolean;
  player: PlayerController;
  onMenu(open: boolean): void;
  onParty?: () => void;
  onVersions?: () => void;
  onEpisodes?: () => void;
  onChapters?: () => void;
  onChannels?: () => void;
  onLastChannel?: () => void;
  onPlaylist?: () => void;
  onAddFile(): void;
  onSyncByEar(): void;
  onSyncToLine(): void;
  quality?: Quality;
  notice(text: string): void;
  preferences: PlayerControlPreferences;
  render(options: PlayerControlEntry[]): React.ReactNode;
}) {
  const { state } = player;
  const { prefs } = usePlaybackPrefs();
  const [subtitleSize] = useSetting(settings.subtitle.size);
  const subtitles =
    prefs.ListPreferredSubtitlesOnly === false
      ? { shown: player.subtitleTracks, hidden: [] }
      : splitByLanguage(
          player.subtitleTracks,
          subtitleLanguages(prefs),
          state.subtitle
        );
  const tv = !!currentHost().tv;
  const unread = useParty()?.unread ?? 0;
  const hidden = subtitles.hidden.length;
  // One at a time: a menu opened over another leaves the first open.
  const [openMenu, setOpenMenu] = React.useState<string | null>(null);
  const menuState = (name: string) => ({
    open: openMenu === name,
    onOpenChange: (open: boolean) =>
      setOpenMenu((current) =>
        open ? name : current === name ? null : current
      ),
  });
  const entries: PlayerControlEntry[] = [
    {
      id: 'playlist',
      element: onPlaylist && (
        <ControlButton name="playlist" label={t`Playlist`} onClick={onPlaylist}>
          <LuListVideo />
        </ControlButton>
      ),
    },
    {
      id: 'channels',
      element: onChannels && (
        <ControlButton name="channels" label={t`Channels`} onClick={onChannels}>
          <LuTv />
        </ControlButton>
      ),
    },
    {
      id: 'episodes',
      element: onEpisodes && (
        <ControlButton name="episodes" label={t`Episodes`} onClick={onEpisodes}>
          <LuGalleryVerticalEnd />
        </ControlButton>
      ),
    },
    {
      id: 'chapters',
      element: onChapters && (
        <ControlButton name="chapters" label={t`Chapters`} onClick={onChapters}>
          <LuListOrdered />
        </ControlButton>
      ),
    },
    {
      id: 'versions',
      element: onVersions && (
        <ControlButton name="versions" label={t`Versions`} onClick={onVersions}>
          <LuLayers />
        </ControlButton>
      ),
    },
    {
      id: 'audio',
      element: unifiedTracks && item ? (
        (player.audioTracks.length > 0 || player.sound || player.subtitleTracks.length > 0 || player.subtitleFiles) && <>
          <ControlButton name="audio-subtitles" label={t`Audio & subtitles`} onClick={() => setOpenMenu('audio')}><LuAudioLines /></ControlButton>
          <UnifiedTracks item={item} player={player} {...menuState('audio')}
            onAddFile={onAddFile} onSyncByEar={onSyncByEar} onSyncToLine={onSyncToLine} />
        </>
      ) : (player.audioTracks.length > 1 || player.sound) && (
        <Menu
          name="audio"
          label={t`Audio`}
          icon={<LuAudioLines />}
          options={player.audioTracks}
          value={state.audio}
          onSelect={(id) => id && player.setAudio(id)}
          {...menuState('audio')}
          pages={
            player.sound
              ? [
                  {
                    name: 'sound',
                    label: t`Sound`,
                    icon: <LuSlidersHorizontal className="flex-none" />,
                    content: state.passthrough ? <p className="px-3 text-sm text-gray-300"><Trans>Audio processing is unavailable during passthrough.</Trans></p> : <SoundControls item={item} />,
                  },
                ]
              : []
          }
        />
      ),
    },
    {
      id: 'subtitles',
      element: !unifiedTracks && (player.subtitleTracks.length > 0 || player.subtitleFiles) && (
        <Menu
          name="subtitles"
          label={t`Subtitles`}
          icon={state.subtitle ? <LuCaptions /> : <LuCaptionsOff />}
          options={[{ id: '', label: t`Off` }, ...subtitles.shown]}
          more={{
            label: t`More languages (${hidden})`,
            options: subtitles.hidden,
          }}
          value={state.subtitle}
          onSelect={player.setSubtitle}
          {...menuState('subtitles')}
          action={
            player.subtitleFiles && {
              name: 'add-file',
              label: t`Add a file…`,
              icon: <LuFilePlus className="flex-none" />,
              run: onAddFile,
            }
          }
          pages={
            state.subtitle
              ? [
                  ...(player.setSubtitleDelay
                    ? [
                        {
                          name: 'timing',
                          label: t`Timing`,
                          icon: <LuTimer className="flex-none" />,
                          value: delayLabel(state.subtitleDelayMs),
                          content: (
                            <SubtitleTiming
                              delayMs={state.subtitleDelayMs}
                              onChange={player.setSubtitleDelay}
                              autoSync={player.autoSync}
                              onSyncByEar={onSyncByEar}
                              onSyncToLine={
                                player.subtitleLines &&
                                (player.canReadSubtitle?.(state.subtitle) ??
                                  true)
                                  ? onSyncToLine
                                  : undefined
                              }
                            />
                          ),
                        },
                      ]
                    : []),
                  ...(player.external
                    ? []
                    : [
                        {
                          name: 'style',
                          label: t`Style`,
                          icon: <LuType className="flex-none" />,
                          value: subtitleSizeLabel(subtitleSize),
                          content: <SubtitleStyleSteppers />,
                        },
                      ]),
                ]
              : []
          }
        />
      ),
    },
    {
      id: 'speed',
      element: player.setRate && (
        <Menu
          name="speed"
          label={t`Speed`}
          icon={<LuGauge />}
          options={RATES.map((rate) => ({
            id: String(rate),
            label: rateLabel(rate),
          }))}
          value={String(state.rate)}
          onSelect={(id) => id && player.setRate?.(Number(id))}
          {...menuState('speed')}
        />
      ),
    },
    {
      id: 'quality',
      element: quality && (
        <Menu
          name="quality"
          label={t`Quality`}
          icon={<LuSignalHigh />}
          options={qualityOptions()}
          value={String(quality.value)}
          onSelect={(id) =>
            id && Number(id) !== quality.value && quality.select(Number(id))
          }
          {...menuState('quality')}
        />
      ),
    },
    { id: 'fit', element: player.fit && <FitButton player={player} notice={notice} /> },
    {
      id: 'party',
      element: onParty && (
        <ControlButton
          name="party"
          label={
            unread
              ? plural(unread, {
                  one: 'Watch party, # new message',
                  other: 'Watch party, # new messages',
                })
              : player.shared
                ? t`Watch party`
                : t`Watch together`
          }
          onClick={onParty}
          className="relative"
        >
          <LuUsers />
          {unread > 0 && (
            <span
              data-ui="party-unread"
              className="absolute end-0.5 top-0.5 min-w-4 rounded-full bg-brand-500 px-1 text-[10px] font-semibold leading-4 text-white"
            >
              {unread > 9 ? '9+' : unread}
            </span>
          )}
        </ControlButton>
      ),
    },
    {
      id: 'statistics',
      element: player.stats && (
        <Menu
          name="statistics"
          label={t`Statistics`}
          icon={<LuActivity />}
          options={[{ id: '', label: t`Off` }, ...player.stats.pages]}
          value={player.stats.page}
          onSelect={player.stats.show}
          {...menuState('statistics')}
        />
      ),
    },
    {
      id: 'picture-in-picture',
      element: player.togglePictureInPicture && !tv && (
        <ControlButton
          name="picture-in-picture"
          label={t`Picture-in-picture`}
          onClick={player.togglePictureInPicture}
        >
          <LuPictureInPicture />
        </ControlButton>
      ),
    },
    {
      id: 'fullscreen',
      element: player.toggleFullscreen && !tv && (
        <ControlButton
          name="fullscreen"
          label={state.fullscreen ? t`Exit full screen` : t`Full screen`}
          onClick={player.toggleFullscreen}
        >
          {state.fullscreen ? <LuMinimize /> : <LuMaximize />}
        </ControlButton>
      ),
    },
    {
      id: 'last-channel',
      element: onLastChannel && (
        <ControlButton name="last-channel" label={t`Last channel`} onClick={onLastChannel}>
          <LuArrowLeftRight />
        </ControlButton>
      ),
    },
  ];
  const available = entries.filter(
    ({ id, element }) => !!element && controlShown(preferences, id)
  );
  // A capability or device preference can remove the open menu. Do not
  // leave the controls stuck in the busy state after its trigger disappears.
  const anyOpen = available.some(({ id }) => id === openMenu);
  React.useEffect(() => {
    if (openMenu && !anyOpen) setOpenMenu(null);
  }, [openMenu, anyOpen]);
  const reportMenu = useLatest(onMenu);
  React.useEffect(() => {
    if (!anyOpen) return;
    reportMenu.current(true);
    return () => reportMenu.current(false);
  }, [anyOpen, reportMenu]);
  return render(available);
}
