import React from 'react';
import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import { useReducedMotion } from 'motion/react';
import type { IconType } from 'react-icons';
import {
  LuAppWindow,
  LuCaptions,
  LuChevronRight,
  LuCirclePlay,
  LuDatabase,
  LuGauge,
  LuDownload,
  LuHeart,
  LuInfo,
  LuKeyboard,
  LuLayoutGrid,
  LuMonitor,
  LuMonitorPlay,
  LuSmartphone,
  LuPalette,
  LuPanelsTopLeft,
  LuSearch,
  LuTv,
  LuUser,
  LuVolume2,
} from 'react-icons/lu';
import { useQuery } from '@tanstack/react-query';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@aiostreams/ui/tabs';
import { Card } from '@aiostreams/ui/card';
import { Button } from '@aiostreams/ui/button';
import { TextInput } from '@aiostreams/ui/text-input';
import { Select } from '@aiostreams/ui/select';
import { LoadingSpinner } from '@aiostreams/ui/loading-spinner';
import { cn } from '@aiostreams/ui/core/styling';
import { DonationModal } from '@aiostreams/ui/shared/donation-modal';
import { useDisclosure } from '@aiostreams/ui/hooks/disclosure';
import { useMediaQuery } from '@aiostreams/ui/hooks/media-query';
import { touchScreen, tvLayout } from '@/lib/device';
import { currentHost, type Host } from '@/lib/hosts';
import { pickOnFocus } from '@/lib/input';
import { openLink } from '@/lib/links';
import { navigate, to } from '@/lib/paths';
import { pageOpening } from '@/lib/page-open';
import { canPlayWithWebGpu } from '@/lib/playback/player-choice';
import { useLatest } from '@/hooks/use-latest';
import { focusOn, useAction } from '@/lib/input';
import { overlayOpen } from '@/lib/input/focus';
import { settingsEntryMatches, settingsPaneCache, settingsStep } from '@/lib/input/settings-navigation';
import { usePageShown } from '@/lib/page-shown';
import { getMemory, subscribeResources } from '@/lib/performance/resources';
import { BackButton } from '@/components/back-button';
import { FIT_WINDOW, PAGE_TOP, PageBody } from '@/components/shell/page';
import { useSession } from '@/lib/jellyfin/session';
import type { AiostreamsUser, WebActivity } from '@/lib/jellyfin/types';
import { SettingsLayer, settings, useLayer, useSetting } from '@/lib/settings';
import { isAiosMax } from '@/lib/settings/max-policy';
import { MaxSimpleMode } from './_components/max-mode';
import { ShortcutSettings } from './_components/shortcut-settings';
import {
  hasWords,
  holdsIn,
  searchWords,
  SettingsPageHeader,
  SettingsSearch,
  type Holds,
} from './_components/settings-card';
import { PlaybackSection } from './playback';
import { PlayerSection } from './player';
import { AudioSection } from './audio';
import { SubtitlesSection } from './subtitles';
import { InterfaceSection } from './interface';
import { BrowsingSection } from './browsing';
import { ThemeSection } from './theme';
import { CacheSection } from './cache';
import { DownloadsSection } from './downloads';
import { AccountSection } from './account';
import { AppSection, AppSettingsSection } from './apps';
import { AboutSection } from './about';
import { AppSyncSection } from './app-sync';
import { appSyncAvailable } from '@/lib/settings/app-sync';

type Group = 'watching' | 'look' | 'app';

interface Section {
  id: string;
  label: string;
  description: string;
  icon: IconType;
  group: Group;
  /** What its cards hold, which decides whether it shows for another profile or everyone. */
  holds?: Holds[];
  Content: React.ComponentType;
}

const groupLabel = (group: Group) =>
  ({ watching: t`Watching`, look: t`Look and feel`, app: t`App` })[group];

function sections(): Section[] {
  const host = currentHost();
  const options = host.playerOptions ?? [];
  const picture =
    options.includes('hardware-decoding') ||
    (!host.player && canPlayWithWebGpu());
  return [
    {
      id: 'playback',
      label: t`Playback`,
      description: t`Versions, next episode and skipping`,
      icon: LuCirclePlay,
      group: 'watching' as const,
      holds: ['profile'],
      Content: PlaybackSection,
    },
    {
      id: 'player',
      label: t`Player`,
      description: picture
        ? t`The player, its controls and video`
        : t`The player and its controls`,
      icon: LuMonitorPlay,
      group: 'watching' as const,
      holds: ['device'],
      Content: PlayerSection,
    },
    {
      id: 'audio',
      label: t`Audio`,
      description: options.includes('audio-channels')
        ? t`Language and output`
        : t`Language`,
      icon: LuVolume2,
      group: 'watching' as const,
      holds: ['server', 'device'],
      Content: AudioSection,
    },
    {
      id: 'subtitles',
      label: t`Subtitles`,
      description: t`Language and how subtitles look`,
      icon: LuCaptions,
      group: 'watching' as const,
      holds: ['server', 'profile'],
      Content: SubtitlesSection,
    },
    {
      id: 'interface',
      label: t`Interface`,
      description: t`Language and navigation`,
      icon: LuPanelsTopLeft,
      group: 'look' as const,
      holds: ['profile', 'device'],
      Content: InterfaceSection,
    },
    {
      id: 'browsing',
      label: t`Browsing`,
      description: t`Home, posters, trailers and episodes`,
      icon: LuLayoutGrid,
      group: 'look' as const,
      holds: ['profile', 'device'],
      Content: BrowsingSection,
    },
    {
      id: 'theme',
      label: t`Theme`,
      description: t`Colours, glass and custom CSS`,
      icon: LuPalette,
      group: 'look' as const,
      holds: ['profile', 'device'],
      Content: ThemeSection,
    },
    // A touch screen has no keys to set, and a remote too few to move around.
    ...(host.tv || touchScreen()
      ? []
      : [
          {
            id: 'shortcuts',
            label: t`Shortcuts`,
            description: t`Keys, remotes and gamepads`,
            icon: LuKeyboard,
            group: 'look' as const,
            Content: ShortcutSettings,
          },
        ]),
    {
      id: 'account',
      label: t`Account`,
      description: t`Who you are signed in as`,
      icon: LuUser,
      group: 'app' as const,
      Content: AccountSection,
    },
    ...(appSyncAvailable() ? [{
      id: 'app-sync',
      label: t`App Sync & Backup`,
      description: t`Synchronise, export and restore settings`,
      icon: LuDatabase,
      group: 'app' as const,
      Content: AppSyncSection,
    }] : []),
    ...(host.downloads
      ? [
          {
            id: 'downloads',
            label: t`Downloads`,
            description: t`Where they go and how many run at once`,
            icon: LuDownload,
            group: 'app' as const,
            Content: DownloadsSection,
          },
        ]
      : []),
    {
      id: 'cache',
      label: t`Cache`,
      description: t`Pages and artwork saved on this device`,
      icon: LuDatabase,
      group: 'app' as const,
      Content: CacheSection,
    },
    ...appSection(host),
    {
      id: 'about',
      label: t`About`,
      description: t`Versions and links`,
      icon: LuInfo,
      group: 'app' as const,
      Content: AboutSection,
    },
  ];
}

function appSection(host: Host): Section[] {
  const holds: Holds[] = ['device'];
  if (host.settings)
    return [
      {
        id: 'app',
        label: host.settings.label,
        description: host.settings.description,
        icon: LuAppWindow,
        group: 'app',
        holds,
        Content: AppSettingsSection,
      },
    ];
  const { renderer, updates, discord, openLogs, diagnostics } = host;
  if (
    !host.app ||
    !(renderer?.choose || updates || discord || openLogs || diagnostics)
  )
    return [];
  return [
    {
      id: 'app',
      label: host.app.label,
      description: host.updates
        ? host.discord
          ? t`Updates, Discord and troubleshooting`
          : t`Updates and troubleshooting`
        : t`Troubleshooting`,
      icon: host.tv ? LuTv : touchScreen() ? LuSmartphone : LuMonitor,
      group: 'app',
      holds,
      Content: AppSection,
    },
  ];
}

function grouped(all: Section[]): [Group, Section[]][] {
  const groups = new Map<Group, Section[]>();
  for (const s of all) groups.set(s.group, [...(groups.get(s.group) ?? []), s]);
  return [...groups.entries()];
}

/** Memoised, so a search narrows its cards without building the section again. */
const SectionContent = React.memo(function SectionContent({
  section,
}: {
  section: Section;
}) {
  return <section.Content />;
});

/** Memoised, so focus moving along the tabs leaves the panels alone. */
const SectionPanels = React.memo(function SectionPanels({
  all,
  shown,
}: {
  all: Section[];
  shown: string;
}) {
  return all.map((s) => (
    <TabsContent
      key={s.id}
      value={s.id}
      // Kept mounted, as Radix reads a panel's computed style each time it comes or goes.
      forceMount
      hidden={s.id !== shown}
      tabIndex={-1}
      data-ui="settings-panel"
      data-name={s.id}
      data-nav-linear={s.id === 'performance' && currentHost().tv ? '' : undefined}
      className="over-art space-y-6 duration-300 animate-in fade-in-0 slide-in-from-bottom-2"
    >
      {s.id === shown && (
        <>
          <SettingsPageHeader
            title={s.label}
            description={s.description}
            icon={s.icon}
          />
          <s.Content />
        </>
      )}
    </TabsContent>
  ));
});

/** Memoised, so focus moving along the tabs renders only the tabs it changes. */
const SettingsTab = React.memo(function SettingsTab({
  section: s,
  start,
  ownFocus,
  onFocusTab,
  onBlurTab,
  onPickTab,
}: {
  section: Section;
  start: boolean;
  ownFocus: boolean;
  onFocusTab(id: string): void;
  onBlurTab(): void;
  onPickTab(id: string): void;
}) {
  const picking = pickOnFocus(() => onPickTab(s.id));
  return (
    <TabsTrigger
      value={s.id}
      data-ui="settings-tab"
      data-name={s.id}
      data-nav-start={start || undefined}
      data-focus={ownFocus ? 'own' : undefined}
      className="over-art group"
      onFocus={() => {
        onFocusTab(s.id);
        picking.onFocus();
      }}
      onBlur={(e) => {
        onBlurTab();
        picking.onBlur(e);
      }}
    >
      <s.icon className="me-3 text-xl transition-transform duration-200 group-hover:translate-x-0.5 rtl:group-hover:-translate-x-0.5" />
      {s.label}
    </TabsTrigger>
  );
});

function SearchField({
  value,
  onChange,
}: {
  value: string;
  onChange(value: string): void;
}) {
  return (
    <TextInput
      type="search"
      autoComplete="off"
      enterKeyHint="search"
      aria-label={t`Search settings`}
      placeholder={t`Search settings`}
      leftIcon={<LuSearch className="text-lg" />}
      data-ui="settings-search"
      value={value}
      onValueChange={onChange}
    />
  );
}

const SHOWN_CARD = '[data-ui=settings-card]:not([hidden])';

const WHOLE: readonly string[] = [];

function SearchResults({
  all,
  words,
}: {
  all: Section[];
  words: readonly string[];
}) {
  const list = React.useRef<HTMLDivElement>(null);
  const [none, setNone] = React.useState(false);
  // Watched rather than counted once, as lines come and go while sections load.
  React.useLayoutEffect(() => {
    const root = list.current;
    if (!root) return;
    const sync = () => {
      let found = false;
      for (const section of root.children) {
        const empty = !section.querySelector(SHOWN_CARD);
        if ((section as HTMLElement).hidden !== empty)
          (section as HTMLElement).hidden = empty;
        found ||= !empty;
      }
      setNone(!found);
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(root, {
      subtree: true,
      childList: true,
      attributeFilter: ['hidden'],
    });
    return () => observer.disconnect();
  }, []);
  return (
    <>
      <div ref={list} data-ui="settings-results" className="space-y-10">
        {all.map((s) => (
          <div
            key={s.id}
            data-ui="settings-panel"
            data-name={s.id}
            className="over-art space-y-6"
          >
            <SettingsPageHeader
              title={s.label}
              description={s.description}
              icon={s.icon}
            />
            <SettingsSearch.Provider
              value={hasWords(s.label, words) ? WHOLE : words}
            >
              <SectionContent section={s} />
            </SettingsSearch.Provider>
          </div>
        ))}
      </div>
      {none && (
        <p data-ui="settings-no-results" className="text-[--muted]">
          <Trans>No setting matches.</Trans>
        </p>
      )}
    </>
  );
}

function DonateButton({ onClick }: { onClick(): void }) {
  if (isAiosMax()) return null;
  return (
    <div className="flex basis-full justify-center py-1">
      <Button
        data-ui="settings-donate"
        size="sm"
        intent="gray-outline"
        className="rounded-full"
        leftIcon={<LuHeart />}
        onClick={onClick}
      >
        <Trans>Donate</Trans>
      </Button>
    </div>
  );
}

interface SettingsProps {
  all: Section[];
  query: string;
  words: readonly string[];
  who: string | undefined;
  whoseField: React.ReactNode;
  onQuery(query: string): void;
  onDonate(): void;
}

function NarrowSettings({
  all,
  picked,
  query,
  words,
  who,
  whoseField,
  onQuery,
  onDonate,
}: SettingsProps & { picked: Section | undefined }) {
  // Latched, or a class added on a later render plays the entrance then.
  const [slidIn] = React.useState(pageOpening);
  if (picked)
    return (
      <PageBody>
        <div
          data-ui="settings-panel"
          data-name={picked.id}
          data-nav-linear={picked.id === 'performance' && currentHost().tv ? '' : undefined}
          className={cn(
            'over-art space-y-6',
            !slidIn &&
              'duration-300 animate-in fade-in-0 slide-in-from-bottom-2'
          )}
        >
          <SettingsPageHeader
            title={picked.label}
            description={picked.description}
            icon={picked.icon}
            leading={<BackButton fallback={to.settings(undefined, who)} />}
          />
          <SectionContent section={picked} />
        </div>
      </PageBody>
    );
  return (
    <PageBody>
      <h1 data-ui="page-title" className="text-3xl font-bold">
        <Trans>Settings</Trans>
      </h1>
      {whoseField}
      <SearchField value={query} onChange={onQuery} />
      {words.length ? (
        <SearchResults all={all} words={words} />
      ) : (
        <div data-ui="settings-tabs" data-nav-start className="space-y-4">
          {grouped(all).map(([group, items]) => (
            <div key={group} className="space-y-2">
              <p className="px-1 text-[10px] font-semibold uppercase tracking-wider text-[--muted]">
                {groupLabel(group)}
              </p>
              <Card
                data-ui="settings-tab-group"
                data-name={group}
                className="over-art divide-y-2 divide-gray-700/40 overflow-clip rounded-xl border-white/10 bg-gray-950/70"
              >
                {items.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    data-ui="settings-tab"
                    data-name={s.id}
                    className="over-art flex w-full items-center gap-3 p-3 text-start transition-colors active:bg-gray-900 focus-visible:!-outline-offset-2 [@media(hover:hover)]:hover:bg-gray-900"
                    onClick={() =>
                      navigate(to.settings(s.id, who), { over: true })
                    }
                  >
                    <s.icon className="flex-none text-xl text-[--muted]" />
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold">{s.label}</span>
                      <span className="block text-sm text-[--muted]">
                        {s.description}
                      </span>
                    </span>
                    <LuChevronRight className="flex-none text-[--muted] rtl:-scale-x-100" />
                  </button>
                ))}
              </Card>
            </div>
          ))}
          <DonateButton onClick={onDonate} />
        </div>
      )}
    </PageBody>
  );
}

/** Android TV: the category selection is local and cheap; the pane is a
 * separate, interruptible render. A stale pane is never visible or focusable.
 * Activity preserves recently visited state while cleaning up hidden effects. */
function TvWideSettings({
  all, active, query, words, whoseField, onQuery, onDonate,
}: SettingsProps & { active: Section }) {
  const root = React.useRef<HTMLDivElement>(null);
  const visible = usePageShown();
  const level = React.useSyncExternalStore(subscribeResources, () => getMemory().level);
  const limit = level === 'pressure' ? 1 : level === 'elevated' ? 2 : 3;
  const [selected, setSelected] = React.useState(active.id);
  const selectedRef = React.useRef(active.id);
  const [panes, setPanes] = React.useState<{ shown: string; ids: string[] }>({ shown: '', ids: [] });
  const pending = React.useRef<string | null>(null);
  const lastPick = React.useRef(-Infinity);
  const direction = React.useRef<-1 | 1>(1);
  const settle = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const scroll = React.useRef(new Map<string, number>());
  const remembered = React.useRef(new Map<string, HTMLElement>());
  const ids = React.useMemo(() => all.map(s => s.id), [all]);
  const searching = query.trim().length > 0;
  const shown = panes.shown;
  const cache = settingsPaneCache(shown, panes.ids, ids, limit);

  const tab = (id: string) => Array.from(root.current?.querySelectorAll<HTMLElement>('[data-ui=settings-tab]') ?? [])
    .find(el => el.dataset.name === id);
  const activePanel = (id: string) => Array.from(root.current?.querySelectorAll<HTMLElement>('[data-settings-pane]') ?? [])
    .find(el => el.dataset.name === id && !el.hidden && !el.closest('[inert]'));
  const controls = (panel: HTMLElement) => Array.from(panel.querySelectorAll<HTMLElement>(
    'button, a[href], input, select, textarea, [tabindex], [contenteditable]'
  )).filter(el =>
    !el.matches(':disabled, [aria-disabled=true], [data-disabled=true], input[type=hidden], [tabindex="-1"]:not([role=radio]), [contenteditable=false]') &&
    !el.closest('[hidden], [inert], [aria-hidden=true], [data-nav=skip]') &&
    el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden'
  );

  const show = React.useCallback((id: string, urgent = false) => {
    const update = () => setPanes(previous => ({
      shown: id,
      ids: settingsPaneCache(id, previous.ids, ids, limit),
    }));
    if (urgent) update();
    else React.startTransition(update);
  }, [ids, limit]);

  const choose = (id: string, immediate = false) => {
    const previous = selectedRef.current;
    if (previous !== id) {
      direction.current = ids.indexOf(id) < ids.indexOf(previous) ? -1 : 1;
      selectedRef.current = id;
      pending.current = null;
      setSelected(id);
    }
    clearTimeout(settle.current);
    const now = performance.now();
    const rapid = now - lastPick.current < 140;
    lastPick.current = now;
    if (immediate || cache.includes(id) || !rapid) show(id, immediate || cache.includes(id));
    else settle.current = setTimeout(() => {
      if (selectedRef.current === id) show(id);
    }, 90);
  };

  // External deep links and changes of available sections still select correctly.
  React.useEffect(() => {
    clearTimeout(settle.current);
    pending.current = null;
    selectedRef.current = active.id;
    setSelected(active.id);
    const frame = requestAnimationFrame(() => show(active.id));
    return () => cancelAnimationFrame(frame);
    // A memory budget change must not reset local navigation to the route.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active.id]);
  React.useEffect(() => () => clearTimeout(settle.current), []);
  React.useEffect(() => {
    if (!visible || searching || shown !== selected) return;
    // Prepare one adjacent pane only when input is quiet; hidden Activity
    // does not run its effects. Eviction is bounded by the current memory level.
    if (limit <= 1) return;
    const next = settingsStep(ids, selected, direction.current) ??
      settingsStep(ids, selected, direction.current === 1 ? -1 : 1);
    if (!next) return;
    const timer = setTimeout(() => {
      if (selectedRef.current !== selected) return;
      React.startTransition(() => setPanes(previous => {
        if (previous.shown !== selected || previous.ids.includes(next)) return previous;
        return { ...previous, ids: settingsPaneCache(selected, [next, ...previous.ids], ids, limit) };
      }));
    }, 350);
    return () => clearTimeout(timer);
  }, [visible, searching, shown, selected, ids, limit]);
  React.useEffect(() => {
    setPanes(previous => {
      const next = settingsPaneCache(previous.shown, previous.ids, ids, limit);
      return next.length === previous.ids.length && next.every((id, i) => id === previous.ids[i])
        ? previous : { ...previous, ids: next };
    });
    for (const [id, el] of remembered.current) {
      if (!el.isConnected) remembered.current.delete(id);
    }
  }, [ids, limit, shown]);
  React.useEffect(() => {
    if (searching || !visible) {
      pending.current = null;
      clearTimeout(settle.current);
    } else if (shown !== selectedRef.current) {
      show(selectedRef.current);
    }
    // Only entering/leaving search or returning to the page needs this repair.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searching, visible]);

  const enter = (id: string) => {
    if (searching) onQuery('');
    choose(id, true);
    pending.current = id;
    const panel = activePanel(id);
    if (!searching && panel && selectedRef.current === id) {
      pending.current = null;
      const items = controls(panel);
      const saved = remembered.current.get(id);
      focusOn(saved && items.includes(saved) ? saved : items[0] ?? panel);
    }
  };

  React.useLayoutEffect(() => {
    const panel = !searching && shown === selected ? activePanel(selected) : undefined;
    if (!panel) return;
    panel.scrollTop = scroll.current.get(selected) ?? 0;
    const focused = document.activeElement instanceof HTMLElement
      ? document.activeElement.closest<HTMLElement>('[data-ui=settings-tab]') : null;
    if (!settingsEntryMatches(pending.current, selectedRef.current, shown, focused?.dataset.name)) {
      if (pending.current && (!focused || focused.dataset.name !== pending.current)) pending.current = null;
      return;
    }
    pending.current = null;
    const items = controls(panel);
    const saved = remembered.current.get(selected);
    focusOn(saved && items.includes(saved) ? saved : items[0] ?? panel);
    // Cache preparation must not reset the active pane's scroll.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown, selected, searching, visible]);

  const move = (dir: 'up' | 'down' | 'left' | 'right' | 'back') => {
    const from = document.activeElement;
    if (!visible || overlayOpen() || !(from instanceof HTMLElement) || !root.current?.contains(from)) return false;
    const category = from.closest<HTMLElement>('[data-ui=settings-tab]');
    const rtl = getComputedStyle(root.current).direction === 'rtl';
    const inward = rtl ? 'left' : 'right';
    const outward = rtl ? 'right' : 'left';
    if (category && !searching) {
      if (dir === inward) { enter(category.dataset.name!); return true; }
      if (dir === 'back') { pending.current = null; return false; }
      if (dir === 'up' || dir === 'down') {
        const next = settingsStep(ids, category.dataset.name!, dir === 'up' ? -1 : 1);
        const target = next ? tab(next) : dir === 'down'
          ? root.current.querySelector<HTMLElement>('[data-ui=settings-donate]')
          : root.current.querySelector<HTMLElement>('[data-ui=settings-search]');
        if (target) focusOn(target);
        return true;
      }
      return false;
    }
    const panel = from.closest<HTMLElement>('[data-settings-pane]');
    if (!panel || searching || panel.dataset.name !== selectedRef.current) return false;
    if (dir === outward || dir === 'back') {
      pending.current = null;
      const target = tab(selectedRef.current);
      if (target) focusOn(target);
      return true;
    }
    if (dir === 'up' || dir === 'down') {
      const items = controls(panel);
      const next = from === panel ? items[dir === 'down' ? 0 : items.length - 1]
        : settingsStep(items, from, dir === 'up' ? -1 : 1);
      if (next) focusOn(next);
      return true;
    }
    return false;
  };
  useAction('nav.up', () => move('up'));
  useAction('nav.down', () => move('down'));
  useAction('nav.left', () => move('left'));
  useAction('nav.right', () => move('right'));
  useAction('back', () => move('back'));

  const current = all.find(s => s.id === selected) ?? active;
  return (
    <PageBody>
      <h1 data-ui="page-title" className="text-3xl font-bold"><Trans>Settings</Trans></h1>
      <div ref={root} data-ui="tv-settings" className="grid w-full grid-cols-[240px,minmax(0,1fr)] gap-6 overflow-hidden"
        style={{ height: 'calc(100vh - 10rem - env(safe-area-inset-top) - env(safe-area-inset-bottom))' }}>
        <div className="flex min-h-0 flex-col gap-3">
          {whoseField}
          <SearchField value={query} onChange={onQuery} />
          <div role="tablist" aria-orientation="vertical" data-ui="settings-tabs" data-settings-scroll
            data-nav-enter="[role=tab][aria-selected=true]" className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-1 [scrollbar-width:none]">
            {grouped(all).map(([group, items]) => (
              <Card key={group} data-ui="settings-tab-group" data-name={group} className="border border-white/10 bg-gray-950/70 p-2">
                <p className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-[--muted]">{groupLabel(group)}</p>
                {items.map(s => (
                  <button key={s.id} id={'tv-settings-tab-' + s.id} type="button" role="tab" aria-selected={!searching && selected === s.id}
                    aria-controls={'tv-settings-pane-' + s.id} data-ui="settings-tab" data-name={s.id}
                    data-state={!searching && selected === s.id ? 'active' : 'inactive'}
                    data-nav-start={!searching && selected === s.id || undefined}
                    tabIndex={selected === s.id ? 0 : -1}
                    className="flex min-h-9 w-full items-center justify-start rounded-lg border-0 px-3 py-2 text-start text-base leading-5 data-[state=active]:bg-[--subtle] data-[state=active]:text-white focus-visible:!bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[--ring]"
                    onFocus={() => { if (!searching && selectedRef.current !== s.id) choose(s.id); }}
                    onClick={() => enter(s.id)}>
                    <s.icon className="me-3 shrink-0 text-xl" /><span className="min-w-0 whitespace-normal break-words">{s.label}</span>
                  </button>
                ))}
              </Card>
            ))}
            <DonateButton onClick={onDonate} />
          </div>
        </div>
        <div className="relative min-h-0 min-w-0">
          {searching ? (
            <div data-settings-scroll className="h-full overflow-y-auto overscroll-contain p-1">
              {words.length ? <SearchResults all={all} words={words} /> : <LoadingSpinner />}
            </div>
          ) : shown !== selected && (
            <div aria-busy="true" className="space-y-6 p-1">
              <SettingsPageHeader title={current.label} description={current.description} icon={current.icon} />
              <LoadingSpinner />
            </div>
          )}
          {cache.map(id => {
            const section = all.find(s => s.id === id);
            if (!section) return null;
            const on = visible && !searching && id === selected && id === shown;
            return (
              <div key={id} id={'tv-settings-pane-' + id} role="tabpanel" aria-labelledby={'tv-settings-tab-' + id}
                data-ui="settings-panel" data-settings-pane data-settings-scroll data-name={id}
                hidden={!on} inert={!on} tabIndex={-1}
                className="absolute inset-0 space-y-6 overflow-y-auto overscroll-contain p-1 pb-8"
                onScroll={event => { if (on) scroll.current.set(id, event.currentTarget.scrollTop); }}
                onFocusCapture={event => {
                  if (on && event.target instanceof HTMLElement && event.target !== event.currentTarget)
                    remembered.current.set(id, event.target);
                }}>
                <React.Activity mode={on ? 'visible' : 'hidden'}>
                  <SettingsPageHeader title={section.label} description={section.description} icon={section.icon} />
                  <SectionContent section={section} />
                </React.Activity>
              </div>
            );
          })}
        </div>
      </div>
    </PageBody>
  );
}

const WIDE_PAGE = cn(
  'relative z-[1] flex flex-col gap-6 px-4 pb-6 lg:ps-0 lg:pe-10',
  PAGE_TOP,
  FIT_WINDOW
);

function WideSettings({
  all,
  active,
  query,
  words,
  who,
  whoseField,
  onQuery,
  onDonate,
}: SettingsProps & { active: Section }) {
  // With no marker sliding, the tabs keep the usual focus mark.
  const still = useReducedMotion();
  // Built in the background, so a key can cut short a section still building.
  const shown = React.useDeferredValue(active.id);
  const [focused, setFocused] = React.useState<string | null>(null);
  // A pick is marked at once, as the section shown follows later.
  const [picked, setPicked] = React.useState({ id: active.id, over: shown });
  const searching = words.length > 0;
  const open = (id: string) => {
    setPicked({ id, over: shown });
    onQuery('');
    navigate(to.settings(id, who), { replace: true });
  };
  const pickTab = useLatest((id: string) => {
    // Results stay up while focus passes the tabs to reach them.
    if (!searching) open(id);
  });
  const onPickTab = React.useCallback(
    (id: string) => pickTab.current(id),
    [pickTab]
  );
  const onBlurTab = React.useCallback(() => setFocused(null), []);
  const pane = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    pane.current?.scrollTo(0, 0);
  }, [shown]);

  return (
    <div className={WIDE_PAGE}>
      <h1 data-ui="page-title" className="text-3xl font-bold">
        <Trans>Settings</Trans>
      </h1>
      <Tabs
        value={searching ? '' : shown}
        onValueChange={open}
        activationMode="manual"
        orientation="vertical"
        marked={
          focused ??
          (picked.over === shown && !searching ? picked.id : undefined)
        }
        variant="pill"
        className="grid min-h-0 w-full flex-1 grid-cols-[240px,1fr] grid-rows-[minmax(0,1fr)] gap-6"
        triggerClass={cn(
          'h-9 w-full justify-start rounded-lg border-0 px-3 text-base',
          'data-[state=active]:bg-[--subtle] data-[state=active]:text-white dark:hover:text-white',
          'transition duration-200 hover:bg-white/[0.03] focus-visible:ring-0 focus-visible:ring-offset-0',
          'motion-reduce:[[data-tv]_&]:focus-visible:bg-white/20'
        )}
        // The sliding marker carries the focus mark, so the two move together.
        indicatorClass="group-focus-visible:outline group-focus-visible:outline-2 group-focus-visible:outline-offset-2 group-focus-visible:outline-[--ring] [[data-tv]_&]:group-focus-visible:bg-white/20 [[data-tv]_&]:group-focus-visible:outline-none [html[data-pointer-focus]_&]:!outline-none"
        listClass="block h-fit w-full space-y-3"
      >
        <div data-nav-pane className="flex min-h-0 flex-col gap-3">
          {whoseField}
          <SearchField value={query} onChange={onQuery} />
          <TabsList
            data-ui="settings-tabs"
            data-nav-enter="[role=tab][data-state=active]"
            loop={false}
            className="min-h-0 overflow-y-auto"
          >
            {grouped(all).map(([group, items]) => (
              <Card
                key={group}
                data-ui="settings-tab-group"
                data-name={group}
                className="over-art border border-white/10 bg-gray-950/70 p-2"
              >
                <p className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-[--muted]">
                  {groupLabel(group)}
                </p>
                {items.map((s) => (
                  <SettingsTab
                    key={s.id}
                    section={s}
                    start={!searching && s.id === active.id}
                    ownFocus={!still || tvLayout()}
                    onFocusTab={setFocused}
                    onBlurTab={onBlurTab}
                    onPickTab={onPickTab}
                  />
                ))}
              </Card>
            ))}
            <DonateButton onClick={onDonate} />
          </TabsList>
        </div>
        <div
          ref={pane}
          data-nav-pane
          data-nav-enter=""
          className="min-w-0 overflow-y-auto"
        >
          {searching ? (
            <SearchResults all={all} words={words} />
          ) : (
            <SectionPanels all={all} shown={shown} />
          )}
        </div>
      </Tabs>
    </div>
  );
}

interface Whose {
  /** Another profile's, or everyone's, when not this device's own. */
  target: { userId: string; everyone: boolean } | null;
  options: { value: string; label: string }[];
  me: string;
}

/** `who` is a user id, `everyone`, or `profile:<id>` as the configure page links it. */
function useWhose(who: string): Whose {
  const { client, user } = useSession();
  const me = user.Id!;
  const { owner, everyone } = (user as AiostreamsUser).aiostreams ?? {};
  const profiles = useQuery({
    queryKey: ['jf', client.base, me, 'settings-profiles'],
    queryFn: () => client.get<WebActivity>('/AIOStreams/Activity'),
    enabled: !!owner && !!everyone,
    staleTime: 60_000,
  });
  const others = (profiles.data?.users ?? []).filter((u) => u.user.Id !== me);
  if (!owner || !everyone || !others.length)
    return { target: null, options: [], me };
  // Sharing the owner's history, a profile also shares its settings.
  const own = others.filter((u) => u.historyOf === u.user.Id);
  const named = own.find(
    (u) =>
      u.user.Id === who ||
      `profile:${(u.user as AiostreamsUser).aiostreams?.profile}` === who
  );
  const target =
    who === everyone || who === 'everyone'
      ? { userId: everyone, everyone: true }
      : named
        ? { userId: named.user.Id!, everyone: false }
        : null;
  return {
    target,
    me,
    options: [
      { value: me, label: t`You` },
      { value: everyone, label: t`Everyone` },
      ...own.map((u) => ({ value: u.user.Id!, label: u.user.Name ?? '' })),
    ],
  };
}

function WhoseField({
  whose,
  value,
  onChange,
}: {
  whose: Whose;
  value: string;
  onChange(who: string): void;
}) {
  if (!whose.options.length) return null;
  return (
    <Select
      data-ui="settings-whose"
      label={t`Settings for`}
      options={whose.options}
      value={value}
      onValueChange={onChange}
    />
  );
}

export function SettingsPage({ tab, who }: { tab: string; who: string }) {
  const { client } = useSession();
  const whose = useWhose(who);
  const layer = useLayer(client, whose.target);
  const [mode] = useSetting(settings.app.maxSettingsMode);
  const max = isAiosMax();
  const simple = max && mode === 'simple';
  const all = React.useMemo(() => sections().filter(section =>
    !(max && section.id === 'about') &&
    !(simple && ['shortcuts', 'downloads', 'cache'].includes(section.id))
  ), [max, simple]);
  const shown = React.useMemo(
    () =>
      whose.target
        ? all.filter((s) => s.holds?.some((h) => holdsIn(layer, h)))
        : all,
    [all, whose.target, layer]
  );
  const donation = useDisclosure(false);
  const wide = useMediaQuery('(min-width: 1024px)');
  const [query, setQuery] = React.useState('');
  const typed = React.useMemo(() => searchWords(query), [query]);
  // Every section builds for a search, which typing shouldn't wait on.
  const words = React.useDeferredValue(typed);
  const picked = shown.find((s) => s.id === tab);
  const target = whose.target?.userId;
  const shared = {
    all: shown,
    query,
    words,
    who: target,
    onQuery: setQuery,
    onDonate: donation.open,
    whoseField: (
      <WhoseField
        whose={whose}
        value={target ?? whose.me}
        onChange={(next) =>
          navigate(to.settings(tab, next === whose.me ? undefined : next), {
            replace: true,
          })
        }
      />
    ),
  };

  return (
    <MaxSimpleMode.Provider value={simple}>
    <SettingsLayer value={layer}>
      {whose.target && !layer ? (
        <PageBody>
          <LoadingSpinner />
        </PageBody>
      ) : wide && currentHost().name === 'android-app' && currentHost().tv ? (
        <TvWideSettings key={target ?? whose.me} {...shared} active={picked ?? shown[0]} />
      ) : wide ? (
        <WideSettings {...shared} active={picked ?? shown[0]} />
      ) : (
        <NarrowSettings {...shared} picked={picked} />
      )}
      {!max && <DonationModal
        open={donation.isOpen}
        onOpenChange={donation.toggle}
        openLink={openLink}
      />}
    </SettingsLayer>
    </MaxSimpleMode.Provider>
  );
}
