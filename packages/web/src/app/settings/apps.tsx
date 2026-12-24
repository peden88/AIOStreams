import React from 'react';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { toast } from '@/lib/toast';
import { Select } from '@aiostreams/ui/select';
import { Switch } from '@/components/switch';
import { Button } from '@aiostreams/ui/button';
import { copyToClipboard } from '@aiostreams/ui/utils/clipboard';
import {
  diagnosticsReport,
  SendReportDialog,
  withContext,
} from '@/components/send-report';
import {
  currentHost,
  type AppDiscord,
  type AppUpdates,
  type DiscordStatus,
  type Host,
} from '@/lib/hosts';
import { appBridge } from '@/lib/hosts/shell/bridge';
import { applyLabel, updateStatus } from '@/lib/hosts/shell/updates';
import {
  settings,
  useSetting,
  DISCORD_EVENTS,
  type DiscordEvent,
} from '@/lib/settings';
import { useServerInfo } from '@/lib/jellyfin/server-info';
import { SettingsCard, SettingsRow } from './_components/settings-card';
import { isAiosMax, maxPlaybackProfileDefaults } from '@/lib/settings/max-policy';
import { restoreMaxSettingsDefaults } from '@/lib/settings/store';
import { ConfirmationDialog, useConfirmationDialog } from '@aiostreams/ui/shared/confirmation-dialog';
import { usePlaybackPrefs } from '@/lib/jellyfin/user-config';
import { MaxAdvancedOnly } from './_components/max-mode';
import { UsageStatsCard } from './about';
import { usageStatsOffered } from '@/lib/usage-stats';

function UpdatesCard({ updates }: { updates: AppUpdates }) {
  const [setting, setSetting] = useSetting(settings.app.updateChannel);
  const max = appBridge()?.aiosMax === true;
  const [autoInstall, setAutoInstall] = useSetting(
    max ? settings.app.maxAutoInstall : settings.app.combinedAutoInstall
  );
  const [performanceAutoInstall, setPerformanceAutoInstall] = useSetting(
    settings.app.performanceAutoInstall
  );
  const update = updates.useStatus();
  const channel =
    setting === 'installed' ? (update?.channel ?? 'stable') : setting;
  const busy = update?.state === 'checking' || update?.state === 'downloading';
  const button = 'w-full rounded-full sm:w-auto';
  return (
    <SettingsCard name="updates" title={t`Updates`} holds="local">
      {max || update?.combinedNightly || update?.performanceNightly ? (
        <>
          <SettingsRow
            label={t`Channel`}
            help={
              max
                ? t`This installation only receives AIOS Max updates.`
                : update?.performanceNightly
                ? t`This installation only receives Performance updates.`
                : t`This installation only receives updates from the combined nightly feed.`
            }
          >
            <span>
              {max ? (
                <Trans>AIOS Max</Trans>
              ) : update?.performanceNightly ? (
                <Trans>Performance</Trans>
              ) : (
                <Trans>Combined Nightly</Trans>
              )}
            </span>
          </SettingsRow>
          <Switch
            side="right"
            label={t`Automatically install updates`}
            help={t`Install when the app is idle and not playing. Android may still ask for approval.`}
            value={
              update?.performanceNightly ? performanceAutoInstall : autoInstall
            }
            onValueChange={
              update?.performanceNightly
                ? setPerformanceAutoInstall
                : setAutoInstall
            }
          />
        </>
      ) : (
        <Select
          label={t`Channel`}
          help={t`Nightly builds come from every change, ahead of releases, and can break.`}
          options={[
            { value: 'stable', label: t`Stable` },
            { value: 'nightly', label: t`Nightly` },
          ]}
          value={channel}
          onValueChange={(v) => setSetting(v as 'stable' | 'nightly')}
        />
      )}
      <SettingsRow label={t`Status`} help={updateStatus(update, updates)}>
        {update?.state === 'ready' ? (
          <Button intent="white" className={button} onClick={updates.apply}>
            {applyLabel(updates)}
          </Button>
        ) : (
          <Button
            intent="gray-outline"
            className={button}
            loading={busy}
            disabled={update?.state === 'off'}
            onClick={() => updates.check(setting)}
          >
            <Trans>Check now</Trans>
          </Button>
        )}
      </SettingsRow>
    </SettingsCard>
  );
}

const discordLabels = (event: DiscordEvent): { label: string; help?: string } =>
  ({
    playing: {
      label: t`What's playing`,
      help: t`The title, the episode and the time left.`,
    },
    titles: {
      label: t`Title pages`,
      help: t`The movie or show whose page is open.`,
    },
    home: { label: t`Home` },
    discover: { label: t`Discover` },
    search: {
      label: t`Search`,
      help: t`That you are searching, not what for.`,
    },
    calendar: { label: t`Calendar` },
    favourites: { label: t`Favourites` },
    activity: { label: t`Activity` },
  })[event];

function discordStatus(status: DiscordStatus | null): string {
  switch (status?.state) {
    case undefined:
      return t`Checking…`;
    case 'connected':
      return t`Connected to Discord.`;
    case 'not-found':
      return t`Discord is not running on this computer.`;
    case 'failed': {
      const message = status.message ?? '';
      return t`Could not connect: ${message}`;
    }
    case 'refused': {
      const message = status.message ?? '';
      return t`Discord refused the status: ${message}`;
    }
  }
}

function DiscordEventSwitch({ event }: { event: DiscordEvent }) {
  const [value, setValue] = useSetting(settings.app.discord[event]);
  const { label, help } = discordLabels(event);
  return (
    <Switch
      side="right"
      label={label}
      help={help}
      value={value}
      onValueChange={setValue}
    />
  );
}

function DiscordCard({ discord }: { discord: AppDiscord }) {
  const [events] = useSetting(settings.app.discordEvents);
  const any = Object.values(events).some(Boolean);
  const status = discord.useStatus();
  React.useEffect(() => {
    if (any) discord.check();
  }, [any, discord]);
  return (
    <SettingsCard
      name="discord"
      title={t`Discord`}
      description={t`What your Discord profile shows.`}
      holds="device"
    >
      {DISCORD_EVENTS.map((event) => (
        <DiscordEventSwitch key={event} event={event} />
      ))}
      {any && (
        <SettingsRow label={t`Status`} help={discordStatus(status)}>
          <Button
            intent="gray-outline"
            className="w-full rounded-full sm:w-auto"
            onClick={discord.check}
          >
            <Trans>Check now</Trans>
          </Button>
        </SettingsRow>
      )}
    </SettingsCard>
  );
}

export function AppSettingsSection() {
  const app = currentHost().settings;
  return (
    <SettingsCard>
      <SettingsRow label={t`App settings`} help={app?.help}>
        <Button
          intent="gray-outline"
          className="w-full rounded-full sm:w-auto"
          onClick={app?.open}
        >
          <Trans>Open</Trans>
        </Button>
      </SettingsRow>
    </SettingsCard>
  );
}

/** These are shared Jellyfin profile settings, not local factory values. */
function MaxAccountDefaultsCard() {
  const { prefs, update, loaded, locked } = usePlaybackPrefs();
  const [confirm, setConfirm] = React.useState(false);
  return (
    <SettingsCard name="max-account-defaults" title={t`Account playback defaults`} holds="local">
      <SettingsRow
        label={t`Apply AIOS Max playback defaults`}
        help={t`Set English audio and subtitles, track preferences and automatic next episodes for this account. These changes also affect other apps using this profile.`}
      >
        {confirm ? (
          <div className="flex flex-wrap gap-2">
            <Button intent="gray-outline" onClick={() => setConfirm(false)}><Trans>Cancel</Trans></Button>
            <Button intent="white" disabled={!loaded || locked} onClick={() => {
              if (loaded && !locked) {
                update(maxPlaybackProfileDefaults(prefs));
                setConfirm(false);
              }
            }}><Trans>Confirm</Trans></Button>
          </div>
        ) : (
          <Button intent="gray-outline" disabled={!loaded || locked} onClick={() => setConfirm(true)}><Trans>Apply</Trans></Button>
        )}
      </SettingsRow>
    </SettingsCard>
  );
}

function MaxModeCard() {
  const [mode, setMode] = useSetting(settings.app.maxSettingsMode);
  return (
    <SettingsCard name="max-mode" title={t`Settings mode`} holds="local">
      <Select
        label={t`Settings mode`}
        options={[
          { value: 'simple', label: t`Simple` },
          { value: 'advanced', label: t`Advanced` },
        ]}
        value={mode}
        onValueChange={value => setMode(value === 'advanced' ? 'advanced' : 'simple')}
      />
    </SettingsCard>
  );
}

function MaxRestoreDefaultsCard() {
  const renderer = currentHost().renderer;
  const [resetting, setResetting] = React.useState(false);
  const restore = async () => {
    setResetting(true);
    try {
      const result = await restoreMaxSettingsDefaults();
      if (result === 'unavailable') {
        toast.error(t`Settings are not ready. Try again in a moment.`);
        return;
      }
      if (result === 'profile-save-failed') {
        toast.error(t`Device settings restored, but the profile settings could not be saved.`);
        return;
      }
      toast.success(t`AIOS Max settings defaults restored.`);
      // Use the existing native handoff, which retains storage and crash fallback.
      if (renderer?.choose && !renderer.active) renderer.choose(true);
    } catch {
      toast.error(t`Could not restore all settings defaults.`);
    } finally {
      setResetting(false);
    }
  };
  const confirm = useConfirmationDialog({
    title: t`Restore all settings defaults`,
    description: t`Restore AIOS Max preferences for this device and signed-in profile? Your sign-in, library, watch history, connection credentials and App Sync setup are kept. Shared account playback defaults are separate. The app may restart.`,
    actionText: t`Restore defaults`,
    onConfirm: () => void restore(),
  });
  return (
    <SettingsCard name="max-restore-defaults" title={t`Restore all settings defaults`} holds="local">
      <SettingsRow label={t`Restore all settings defaults`}
        help={t`Return Simple and Advanced app settings to the configured AIOS Max defaults.`}>
        <Button data-ui="max-restore-defaults" intent="gray-outline"
          className="w-full rounded-full sm:w-auto" loading={resetting}
          disabled={resetting} onClick={confirm.open}>
          <Trans>Restore defaults</Trans>
        </Button>
      </SettingsRow>
      <ConfirmationDialog {...confirm} />
    </SettingsCard>
  );
}

export function AppSection() {
  const host = currentHost();
  const server = useServerInfo();
  return (
    <>
      {isAiosMax() && <MaxModeCard />}
      {isAiosMax() && <MaxRestoreDefaultsCard />}
      {isAiosMax() && <MaxAccountDefaultsCard />}
      {isAiosMax() && usageStatsOffered() && <MaxAdvancedOnly><UsageStatsCard /></MaxAdvancedOnly>}
      {host.renderer?.choose && (
        <MaxAdvancedOnly><RendererCard
          active={host.renderer.active}
          choose={host.renderer.choose}
        /></MaxAdvancedOnly>
      )}
      {host.updates && <UpdatesCard updates={host.updates} />}
      {host.discord && <MaxAdvancedOnly><DiscordCard discord={host.discord} /></MaxAdvancedOnly>}
      <SettingsCard name="troubleshooting" advancedOnly title={t`Troubleshooting`}>
        {host.openLogs && (
          <SettingsRow
            label={t`Logs`}
            help={t`What the app did each day, kept for a week.`}
          >
            <Button
              intent="gray-outline"
              className="w-full rounded-full sm:w-auto"
              onClick={host.openLogs}
            >
              <Trans>Open folder</Trans>
            </Button>
          </SettingsRow>
        )}
        {host.diagnostics && (server.reports || !host.tv) && (
          <DiagnosticsRow diagnostics={host.diagnostics} />
        )}
      </SettingsCard>
    </>
  );
}

function DiagnosticsRow({
  diagnostics,
}: {
  diagnostics: NonNullable<Host['diagnostics']>;
}) {
  const server = useServerInfo();
  const [sending, setSending] = React.useState(false);
  // eslint-disable-next-line lingui/no-unlocalized-strings -- the report's own header
  const header = server.version && `AIOStreams ${server.version}`;
  const button = 'w-full rounded-full sm:w-auto';
  return (
    <SettingsRow
      label={t`Report a problem`}
      help={
        server.reports
          ? t`Sends this device's details and the app's recent log to the server, with a code to give whoever looks into it.`
          : t`Versions and the recent log, to paste into a bug report.`
      }
    >
      <div className="flex w-full flex-wrap gap-2 sm:w-auto">
        {server.reports && (
          <Button
            intent="gray-outline"
            className={button}
            onClick={() => setSending(true)}
          >
            <Trans>Send report</Trans>
          </Button>
        )}
        {/* Nothing to paste into on a TV. */}
        {!currentHost().tv && (
          <Button
            intent="gray-outline"
            className={button}
            onClick={() =>
              diagnostics(header)
                .then((text) =>
                  copyToClipboard(withContext(text), {
                    onSuccess: () => toast.success(t`Diagnostics copied`),
                    onError: () => toast.error(t`Could not copy them`),
                  })
                )
                .catch((e: Error) => toast.error(e.message))
            }
          >
            <Trans>Copy</Trans>
          </Button>
        )}
      </div>
      <SendReportDialog
        open={sending}
        content={() => diagnosticsReport(diagnostics, header)}
        onClose={() => setSending(false)}
      />
    </SettingsRow>
  );
}

function RendererCard({
  active,
  choose,
}: {
  active: boolean;
  choose(own: boolean): void;
}) {
  return (
    <SettingsCard name="renderer" holds="local">
      <Switch
        side="right"
        label={t`App's own renderer`}
        help={t`Draws the app with its own renderer instead of the system's web view, which makes it faster throughout. The app restarts when you change this.`}
        value={active}
        onValueChange={choose}
      />
    </SettingsCard>
  );
}
