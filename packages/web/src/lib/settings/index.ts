import { CARD_SCALES, DEFAULT_CARD_SCALE, type CardScale } from '@/lib/performance/card-scale';
import { WIDE_LAYOUTS, WIDE_DELAYS, type WideLayout, type WideDelay } from '@/lib/performance/adaptive-wide';
import { restDelays, snapshotSizes, snapshotHours, snapshotBudgets, windowRows } from '@/lib/performance/snapshot-policy';
import { tvCacheSizes } from '@/lib/performance/vod-policy';
import { TRAILER_VOLUME_STEPS } from '@/lib/performance/v413';
import { SKIP_PROMPT_MODES, type SkipPromptMode } from '@/lib/performance/v412';
import {
  CAROUSEL_HEIGHTS, LIVE_CAROUSEL_HEIGHTS, CAROUSEL_OPACITIES, CONTROL_TIMEOUTS, HOME_DENSITIES, PAUSE_SCREEN_FIELDS,
  type CarouselHeight, type LiveCarouselHeight, type CarouselOpacity, type ControlTimeout, type HomeDensity,
} from '@/lib/performance/visual-polish';
import { PINNED_SORTS, type PinnedSort } from '@/lib/jellyfin/pinned-shows';
import {
  CONTINUE_ACTIONS, DEFAULT_PREMIERES, PREMIERE_PLACEMENTS, PREMIERE_WINDOWS,
  PREMIERE_TYPES, PREMIERE_LIMITS, type ContinueAction, type PremierePlacement,
  type PremiereWindow, type PremiereType, type PremiereLimit,
} from '@/lib/jellyfin/continue-watching';
import { PRESETS, PERFORMANCE_CHOICES, type Effects } from '@/lib/performance/policy';
import { HEADER_PRESETS } from '@aiostreams/core/src/utils/http/header-presets';
import { touchScreen, tvLayout } from '@/lib/device';
import { storage } from '@/lib/storage';
import { CACHE_CATEGORIES } from '@/lib/cache/store';
import { currentHost } from '@/lib/hosts';
import {
  readQuickFilterSettings,
  type QuickFilterSettings,
} from '@/lib/versions';
import { readBadgeSettings, type BadgeSettings } from '@/lib/badges';
import {
  type Setting,
  device,
  deviceLists,
  group,
  local,
  record,
  synced,
  syncedChoice,
  syncedColor,
  syncedFlag,
  syncedList,
  syncedNumber,
  syncedText,
} from './store';

export {
  onSettingsChange,
  SettingsLayer,
  signedIn,
  syncPreferences,
  useLayer,
  useSetting,
  useSettingsLayer,
  type Layer,
  type Setting,
} from './store';

/** A source the home page features from: `resume`, `next-up` or `view:<library id>`. */
export type FeaturedSource = string;

/** An empty list features nothing. */
export type Featured = 'auto' | FeaturedSource[];

export const MAX_FEATURED = 4;

export type PosterSize = 'small' | 'medium' | 'large';

export type PosterLine = 'title' | 'year';

export const EPISODE_LAYOUTS = ['auto', 'row', 'list'] as const;
export type EpisodeLayout = (typeof EPISODE_LAYOUTS)[number];

export const HERO_MODES = ['rotate', 'follow', 'corner'] as const;
export type HeroMode = (typeof HERO_MODES)[number];
export const HERO_SECONDS = [5, 7, 9, 12, 15, 20, 30] as const;

export const ROW_LENGTHS = ['all', 10, 20, 30] as const;
export type RowLength = (typeof ROW_LENGTHS)[number];

/** What a touch, or a mouse's hold, on the video does. */
export const GESTURES = [
  'seek',
  'scrub',
  'volume',
  'brightness',
  'hold',
  'pinch',
] as const;
export type Gesture = (typeof GESTURES)[number];

export const LIVE_TV_PLACES = ['home', 'nav', 'off'] as const;
export type LiveTvPlace = (typeof LIVE_TV_PLACES)[number];

/** Title pages, pages that list titles, and the rest. */
export const ART_PAGES = ['item', 'browse', 'other'] as const;
export type ArtPage = (typeof ART_PAGES)[number];

export const TRAILER_SPOTS = ['cards', 'hero', 'item'] as const;
export type TrailerSpot = (typeof TRAILER_SPOTS)[number];

export const TOUCH_NAVIGATIONS = ['rail', 'bar', 'top'] as const;
export type TouchNavigation = (typeof TOUCH_NAVIGATIONS)[number];

export const TIME_FORMATS = ['auto', '12', '24'] as const;
export type TimeFormat = (typeof TIME_FORMATS)[number];

export const START_PAGES = [
  'home',
  'discover',
  'live',
  'favourites',
  'calendar',
  'activity',
  'downloads',
] as const;
export type StartPage = (typeof START_PAGES)[number];

export const TV_LAYOUTS = ['auto', 'on', 'off'] as const;
export type TvLayout = (typeof TV_LAYOUTS)[number];

export const TV_NAVIGATIONS = ['rail', 'top'] as const;
export type TvNavigation = (typeof TV_NAVIGATIONS)[number];

export const DESKTOP_NAVIGATIONS = ['sidebar', 'top'] as const;
export type DesktopNavigation = (typeof DESKTOP_NAVIGATIONS)[number];

export const RAIL_SHAPES = ['docked', 'floating', 'corner', 'auto-hide'] as const;
export type RailShape = (typeof RAIL_SHAPES)[number];

export const RAIL_NAMES = ['auto', 'always', 'never'] as const;
export type RailNames = (typeof RAIL_NAMES)[number];

export const TOP_BARS = ['pill', 'bar', 'fade'] as const;
export type TopBar = (typeof TOP_BARS)[number];

export const TAB_NAMES = ['shown', 'hidden'] as const;
export type TabNames = (typeof TAB_NAMES)[number];

export const GLASS_SURFACES = ['solid', 'frosted', 'liquid'] as const;
export type GlassSurface = (typeof GLASS_SURFACES)[number];

const POSTER_LINES: PosterLine[] = ['title', 'year'];

/** Every setting's value by its path in `settings`, this device's and the user's, for a report. */
export function settingsSnapshot(): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const walk = (node: object, path: string) => {
    for (const [key, value] of Object.entries(node)) {
      if (!value || typeof value !== 'object') continue;
      if ('read' in value && typeof value.read === 'function')
        out[path + key] = (value as Setting<unknown>).read();
      else walk(value, `${path}${key}.`);
    }
  };
  walk(settings, '');
  return out;
}

const pauseScreenFields = record(PAUSE_SCREEN_FIELDS, field =>
  local(device<boolean>('aiostreams-pause-screen-' + field, true))
);

export const MAX_CUSTOM_CSS = 20_000;

export const MAX_CSS_ITEMS = 20;

/**
 * CSS from the community site or an address, applied before your own. Every
 * device loads the exact CSS by its hash, so only its reference is synced.
 */
export interface CssItem {
  kind: 'community' | 'url';
  /** The community item's id, or the address. */
  ref: string;
  name: string;
  /** The community version applied. */
  version?: string;
  hash: string;
  on: boolean;
}

function isCssItem(value: unknown): value is CssItem {
  const v = value as Partial<CssItem> | null;
  return (
    !!v &&
    (v.kind === 'community' || v.kind === 'url') &&
    typeof v.ref === 'string' &&
    typeof v.name === 'string' &&
    typeof v.hash === 'string' &&
    typeof v.on === 'boolean' &&
    (v.version === undefined || typeof v.version === 'string')
  );
}

export const CUSTOM_CSS_OFF = new URLSearchParams(window.location.search).has(
  'safe'
);

export interface ThemeColors {
  accent?: string;
  background?: string;
}

export const VIDEO_FITS = ['fit', 'crop', 'stretch'] as const;
export type VideoFit = (typeof VIDEO_FITS)[number];

export const SEEK_STEPS = [5, 10, 15, 30] as const;

/** Percentages. */
export const VOLUME_STEPS = [1, 2, 5, 10] as const;

export const HOLD_RATES = [1.5, 2, 3] as const;

/* eslint-disable lingui/no-unlocalized-strings -- Jellyfin's segment kinds */
export const SEGMENT_TYPES = [
  'Intro',
  'Recap',
  'Outro',
  'Preview',
  'Commercial',
] as const;
/* eslint-enable lingui/no-unlocalized-strings */
export type SegmentType = (typeof SEGMENT_TYPES)[number];
export const SEGMENT_ACTIONS = ['ask', 'skip', 'none'] as const;
export type SegmentAction = (typeof SEGMENT_ACTIONS)[number];

export const SUBTITLE_SIZES = [
  'tiny',
  'small',
  'normal',
  'large',
  'huge',
] as const;
export type SubtitleSize = (typeof SUBTITLE_SIZES)[number];
/** `default` keeps the player's own font; `file` is the font file a device keeps. */
export const SUBTITLE_FONTS = [
  'default',
  'sans-serif',
  'serif',
  'monospace',
  'serif-monospace',
  'casual',
  'cursive',
  'file',
] as const;
export type SubtitleFont = (typeof SUBTITLE_FONTS)[number];
export const SUBTITLE_OUTLINES = ['none', 'thin', 'normal', 'thick'] as const;
export type SubtitleOutline = (typeof SUBTITLE_OUTLINES)[number];
export const HDR_SUBTITLE_BRIGHTNESSES = [100, 90, 80, 70, 60, 50, 40] as const;
/** Where mpv's usual line, 3% up, meets the bottom edge. */
export const SUBTITLE_POSITION_MIN = -3;
export const SUBTITLE_POSITION_MAX = 30;

export interface SubtitleStyle {
  size: SubtitleSize;
  font: SubtitleFont;
  /** The name of this device's font file; empty without one. */
  fontFile: string;
  bold: boolean;
  textColor: string;
  outline: SubtitleOutline;
  outlineColor: string;
  /** Drawn in the outline's colour. */
  shadow: boolean;
  backgroundColor: string;
  /** 0 to 100; 0 draws no background. */
  backgroundOpacity: number;
  overrideStyled: boolean;
  /** Percent of the height to raise subtitles by. */
  position: number;
  /** Percent of their colours kept over HDR video. */
  hdrBrightness: number;
}

const isPercent = (value: number) => value >= 0 && value <= 100;

export const AUDIO_CHANNELS = ['auto', 'stereo', '5.1', '7.1'] as const;
export type AudioChannels = (typeof AUDIO_CHANNELS)[number];

/** What plays versions inside the Android app. */
/** `auto` is the browser's own player in a browser. */
export const PLAYER_ENGINES = [
  'auto',
  'mpv',
  'exoplayer',
  'webgpu',
  'browser',
] as const;
export type PlayerEngine = (typeof PLAYER_ENGINES)[number];
/** A browser's picture-in-picture: a window with the player in it, or its own of the video alone. */
export const PIP_WINDOWS = ['player', 'video'] as const;
export type PipWindow = (typeof PIP_WINDOWS)[number];
/** What Back does in the player: stop, or play on in the mini player. */
export const PLAYER_BACKS = ['stop', 'minimise'] as const;
export type PlayerBack = (typeof PLAYER_BACKS)[number];
export const MINI_CORNERS = [
  'top-start',
  'top-end',
  'bottom-start',
  'bottom-end',
] as const;
export type MiniCorner = (typeof MINI_CORNERS)[number];
/** Megabytes, or `auto` to size it from the device's memory. */
export const PARTY_REACTIONS = ['👍', '😂', '😮', '😢', '❤️', '🔥'] as const;

export const CACHE_SIZES = ['auto', '128', '256', '512', '1000'] as const;
export type CacheSize = (typeof CACHE_SIZES)[number];

export const P2P_UPLOADS = [
  0, 250_000, 1_000_000, 2_000_000, 5_000_000, 10_000_000, -1,
] as const;
export const ENGINE_CACHES = [
  0, 1_000_000_000, 2_000_000_000, 5_000_000_000, 10_000_000_000,
  20_000_000_000, 50_000_000_000,
] as const;
/** A common download program's, which indexers that check the agent know. */
export const NZB_USER_AGENT = HEADER_PRESETS.sabnzbd['User-Agent'];
export const VPN_KINDS = ['off', 'wireguard', 'network'] as const;
export type VpnKind = (typeof VPN_KINDS)[number];
export const FAILOVER_STAGGERS = [2, 4, 6, 10, 15] as const;
export const FAILOVER_GRACES = [0, 1, 2, 3, 5] as const;

/** The most a stream may take in bits per second, which a server converts down to; 0 is the file as it is. */
export const QUALITIES = [
  0, 20_000_000, 10_000_000, 8_000_000, 4_000_000, 2_000_000, 1_000_000,
] as const;

/** `auto` asks the output what it decodes, which only the Android app can. */
export const PASSTHROUGH = ['off', 'auto', 'always'] as const;
export type Passthrough = (typeof PASSTHROUGH)[number];

/** mpv's names for the formats that can pass through. */
export const PASSTHROUGH_FORMATS = [
  'ac3',
  'eac3',
  'dts',
  'dts-hd',
  'truehd',
] as const;
export type PassthroughFormat = (typeof PASSTHROUGH_FORMATS)[number];

/** Decibels the centre channel, where films put dialogue, is raised by. */
export const DIALOGUE_BOOSTS: readonly number[] = [0, 3, 6, 9, 12];

export const AUDIO_DELAY_LIMIT_MS = 1000;
export const AUDIO_DELAY_STEP_MS = 50;

/** `installed` follows the channel this copy of the app came from. */
export const UPDATE_CHANNELS = ['installed', 'stable', 'nightly'] as const;
export type UpdateChannelSetting = (typeof UPDATE_CHANNELS)[number];

export const DISCORD_EVENTS = [
  'playing',
  'titles',
  'home',
  'discover',
  'search',
  'calendar',
  'favourites',
  'activity',
] as const;
export type DiscordEvent = (typeof DISCORD_EVENTS)[number];

export const NEXT_PROMPTS = ['credits', 'end', 'off'] as const;
export type NextPrompt = (typeof NEXT_PROMPTS)[number];
export const NEXT_LEADS = [15, 30, 45, 60, 90, 120] as const;
export const NEXT_COUNTDOWNS = [5, 10, 15, 30] as const;
/** Episodes in a row with no input before asking; 0 never asks. */
export const STILL_WATCHING_AFTER = [0, 2, 3, 4, 5, 8] as const;

export const DOWNLOADS_AT_ONCE = [1, 2, 3, 4] as const;
export const DOWNLOAD_SEARCHES = [1, 2, 3, 4, 6, 8] as const;

/** Days a saved page is shown for while online; 0 has no limit. */
export const CACHE_MAX_STALE_DAYS = [1, 3, 7, 14, 30, 0] as const;
export const CACHE_SIZES_MB = [50, 100, 250, 500, 1000, 2000, 5000] as const;

const parseFeatured = (raw = 'auto'): Featured =>
  raw === 'auto'
    ? 'auto'
    : raw === 'none'
      ? []
      : raw.split(',').filter(Boolean).slice(0, MAX_FEATURED);

const subtitleLook = {
  size: syncedChoice<SubtitleSize>('subtitleSize', SUBTITLE_SIZES, 'normal', [
    'aiostreams-web-subtitle-size',
  ]),
  font: syncedChoice<SubtitleFont>('subtitleFont', SUBTITLE_FONTS, 'default'),
  fontFile: local(device<string>('aiostreams-web-subtitle-font-file', '')),
  bold: syncedFlag('subtitleBold', false, ['aiostreams-web-subtitle-bold']),
  textColor: syncedColor('subtitleColor', '#ffffff', [
    'aiostreams-web-subtitle-text-color',
  ]),
  outline: syncedChoice<SubtitleOutline>(
    'subtitleOutline',
    SUBTITLE_OUTLINES,
    'normal',
    ['aiostreams-web-subtitle-outline']
  ),
  outlineColor: syncedColor('subtitleOutlineColor', '#000000', [
    'aiostreams-web-subtitle-outline-color',
  ]),
  shadow: syncedFlag('subtitleShadow'),
  backgroundColor: syncedColor('subtitleBackgroundColor', '#000000', [
    'aiostreams-web-subtitle-background-color',
  ]),
  backgroundOpacity: syncedNumber('subtitleBackgroundOpacity', 0, isPercent, [
    'aiostreams-web-subtitle-background-opacity',
  ]),
  overrideStyled: syncedFlag('subtitleOverrideStyled', false, [
    'aiostreams-web-subtitle-override-styled',
  ]),
  position: syncedNumber(
    'subtitlePosition',
    0,
    (v) => v >= SUBTITLE_POSITION_MIN && v <= SUBTITLE_POSITION_MAX,
    ['aiostreams-web-subtitle-position']
  ),
  // TVs draw subtitles over HDR video well above the picture's white.
  hdrBrightness: device<number>(
    'aiostreams-web-subtitle-hdr-brightness',
    () => (currentHost().tv ? 80 : 100),
    HDR_SUBTITLE_BRIGHTNESSES
  ),
};

const segment = record(SEGMENT_TYPES, (type) =>
  syncedChoice<SegmentAction>(`segment${type}`, SEGMENT_ACTIONS, 'ask', [
    `aiostreams-web-segment-${type.toLowerCase()}`,
  ])
);

// Off on touch screens, where nothing rests on a card.
const trailer = record(TRAILER_SPOTS, (spot) =>
  device<boolean>(
    `aiostreams-web-interface-trailers-${spot}`,
    () => tvLayout() || matchMedia('(hover: hover) and (pointer: fine)').matches
  )
);

const gesture = record(GESTURES, (name) =>
  device<boolean>(`aiostreams-web-controls-gesture-${name}`, true)
);

const passthroughFormat = record(PASSTHROUGH_FORMATS, (format) =>
  device<boolean>(
    `aiostreams-web-audio-passthrough-${format}`,
    true,
    undefined,
    [`aiostreams-app-passthrough-${format}`]
  )
);

const discord = record(DISCORD_EVENTS, (event) =>
  device<boolean>(
    `aiostreams-web-app-discord-${event}`,
    event === 'playing',
    undefined,
    [
      event === 'playing'
        ? 'aiostreams-desktop-discord'
        : `aiostreams-desktop-discord-${event}`,
    ]
  )
);

/*
 * How the user likes to watch follows their account; what suits this device's
 * screen, input, sound or hardware stays on it.
 */
export const settings = {
  experimental: {
    seriesSound: local(device<boolean>('aiostreams-experimental-series-sound', false)),
    remoteMappings: local(device<boolean>('aiostreams-experimental-remote-mappings', false)),
    remoteKeys: deviceLists('aiostreams-experimental-remote-keys'),
    deviceHandoff: local(device<boolean>('aiostreams-experimental-device-handoff', false)),
    connectedRemote: local(device<boolean>('aiostreams-experimental-connected-remote', false)),
    multiscreen: local(device<boolean>('aiostreams-experimental-multiscreen', false)),
    playbackQualityStats: local(device<boolean>('aiostreams-experimental-playback-quality-stats', false)),
    releaseCalendar: local(device<boolean>('aiostreams-experimental-release-calendar', true)),
    releaseAutoCheck: local(device<boolean>('aiostreams-experimental-release-auto-check', false)),
    releaseAlerts: local(device<boolean>('aiostreams-experimental-release-alerts', false)),
    nativeReleaseAlerts: local(device<boolean>('aiostreams-experimental-native-release-alerts', false)),
    completion: local(device<boolean>('aiostreams-experimental-completion', true)),
    localStatistics: local(device<boolean>('aiostreams-experimental-local-statistics', false)),
    watchedDimming: local(device<boolean>('aiostreams-experimental-watched-dimming', false)),
  },
  interface: {
    /** A catalog's locale, or `auto` for the system's language. */
    language: synced<string>(
      'language',
      (raw) => raw ?? 'auto',
      (value) => (value === 'auto' ? undefined : value),
      ['aiostreams-web-interface-language']
    ),
    /** `auto` follows the device. */
    timeFormat: syncedChoice<TimeFormat>('timeFormat', TIME_FORMATS, 'auto'),
    featured: synced<Featured>(
      'featured',
      parseFeatured,
      (value) =>
        value === 'auto' ? undefined : value.length ? value.join(',') : 'none',
      [
        {
          key: 'aiostreams-web-featured',
          read: (old) =>
            typeof old === 'string' ? parseFeatured(old) : undefined,
        },
      ]
    ),
    posterSize: synced<PosterSize>(
      'posterSize',
      (raw) => (raw === 'small' || raw === 'large' ? raw : 'medium'),
      (value) => (value === 'medium' ? undefined : value),
      ['aiostreams-web-poster-size']
    ),
    posterLines: synced<PosterLine[]>(
      'posterText',
      (raw = 'title,year') =>
        POSTER_LINES.filter((line) => raw.split(',').includes(line)),
      (value) => {
        const lines = POSTER_LINES.filter((line) => value.includes(line));
        if (lines.length === POSTER_LINES.length) return undefined;
        return lines.length ? lines.join(',') : 'none';
      }
    ),
    launcher: local(device<boolean>('aiostreams-web-tv-launcher', true)),
    mergeNextUp: syncedFlag('mergeNextUp', true),
    homeRows: local(device<string>('aiostreams-home-rows', '')),
    personalRecommendations: local(device<boolean>('aiostreams-personal-recommendations', false)),
    libraryLayout: local(device<'grid' | 'list'>('aiostreams-library-layout', 'grid', ['grid','list'])),
    cardScale: local(device<CardScale>('aiostreams-card-scale', DEFAULT_CARD_SCALE, CARD_SCALES)),
    wideHomeLayout: local(device<WideLayout>('aiostreams-wide-home-layout', 'adaptive', WIDE_LAYOUTS)),
    wideHomeDelay: local(device<WideDelay>('aiostreams-wide-home-delay', 500, WIDE_DELAYS)),
    homeDensity: local(device<HomeDensity>('aiostreams-home-density', 'standard', HOME_DENSITIES)),
    pinnedSort: local(device<PinnedSort>('aiostreams-pinned-sort', 'pin', PINNED_SORTS)),
    posterFavourite: local(device<boolean>('aiostreams-poster-favourite', true)),
    posterPinned: local(device<boolean>('aiostreams-poster-pinned', true)),
    focusNextEpisode: local(device<boolean>('aiostreams-focus-next-episode', true)),
    hideWatchedLibrary: local(device<boolean>('aiostreams-hide-watched-library', false)),
    posterWatched: local(device<boolean>('aiostreams-poster-watched', true)),
    posterUnwatched: local(device<boolean>('aiostreams-poster-unwatched', true)),
    posterProgress: local(device<boolean>('aiostreams-poster-progress', true)),
    continueHideLive: local(device<boolean>('aiostreams-continue-hide-live', true)),
    continueAction: syncedChoice<ContinueAction>('continueAction', CONTINUE_ACTIONS, 'auto'),
    // Keep the V4 flag registered so older preferences still migrate and sync.
    continuePremieres: syncedFlag('continuePremieres'),
    premierePlacement: syncedChoice<PremierePlacement>('premierePlacement', PREMIERE_PLACEMENTS, 'legacy'),
    premiereWindow: syncedChoice<PremiereWindow>('premiereWindow', PREMIERE_WINDOWS, DEFAULT_PREMIERES.days),
    premiereTypes: syncedChoice<PremiereType>('premiereTypes', PREMIERE_TYPES, DEFAULT_PREMIERES.types),
    premiereLimit: syncedChoice<PremiereLimit>('premiereLimit', PREMIERE_LIMITS, DEFAULT_PREMIERES.limit),
    liveChartFallback: syncedFlag('liveChartFallback'),
    liveChartFeedUrl: syncedText('liveChartFeedUrl'),
    movieDatesEnabled: syncedFlag('movieDatesEnabled', true),
    movieDatesRegion: syncedChoice<'world' | 'GB'>('movieDatesRegion', ['world','GB'], 'world'),
    movieDatesPreferred: syncedChoice<'digital' | 'cinema'>('movieDatesPreferred', ['digital','cinema'], 'digital'),
    movieDatesDisc: syncedFlag('movieDatesDisc', true),
    movieDatesTv: syncedFlag('movieDatesTv'),
    movieDatesCinema: syncedFlag('movieDatesCinema', true),
    movieDatesHide: syncedFlag('movieDatesHide', true),
    movieDatesAlerts: syncedFlag('movieDatesAlerts', true),
    movieDatesRows: syncedFlag('movieDatesRows', true),
    movieDatesCalendar: syncedFlag('movieDatesCalendar', true),
    movieDatesOffsets: syncedText('movieDatesOffsets'),
    premiereUpcoming: syncedFlag('premiereUpcoming'),
    premiereAction: syncedChoice<ContinueAction>('premiereAction', CONTINUE_ACTIONS, 'auto'),
    combineSearch: syncedFlag('combineSearch'),
    blurSpoilers: syncedFlag('blurSpoilers'),
    heroMode: syncedChoice<HeroMode>('heroMode', HERO_MODES, 'rotate'),
    heroSeconds: syncedChoice<number>('heroSeconds', HERO_SECONDS, 9),
    liveTv: syncedChoice<LiveTvPlace>('liveTv', LIVE_TV_PLACES, 'home'),
    rowLength: syncedChoice<RowLength>('rowLength', ROW_LENGTHS, 'all'),
    episodeLayout: device<EpisodeLayout>(
      'aiostreams-web-interface-episode-layout',
      'auto',
      EPISODE_LAYOUTS,
      ['aiostreams-web-episode-layout']
    ),
    cardPreview: device<boolean>(
      'aiostreams-web-interface-card-previews',
      true,
      undefined,
      [
        {
          key: 'aiostreams-web-interface-card-preview',
          read: (old) => (old === 'off' ? false : undefined),
        },
      ]
    ),
    trailer,
    trailers: group(trailer),
    trailerVolume: local(device<number>('aiostreams-preview-trailer-volume', 25, TRAILER_VOLUME_STEPS)),
    trailerSound: device<boolean>(
      'aiostreams-web-interface-trailer-sound',
      tvLayout
    ),
    startPage: device<StartPage>(
      'aiostreams-web-interface-start-page',
      'home',
      START_PAGES
    ),
    /** Where a touch screen wide enough for the sidebar keeps the navigation. */
    touchNavigation: device<TouchNavigation>(
      'aiostreams-web-interface-touch-navigation',
      'rail',
      TOUCH_NAVIGATIONS,
      ['aiostreams-web-touch-navigation']
    ),
    /** Menu visibility and order, shared by every layout on this device. */
    navigationItems: device<string>(
      'aiostreams-web-interface-navigation-items',
      ''
    ),
    tvLayout: device<TvLayout>(
      'aiostreams-web-interface-tv-layout',
      'auto',
      TV_LAYOUTS
    ),
    /** How the TV layout shows the navigation. */
    tvNavigation: device<TvNavigation>(
      'aiostreams-web-interface-tv-navigation',
      'rail',
      TV_NAVIGATIONS,
      ['aiostreams-web-tv-navigation']
    ),
    /** Where a mouse-driven screen wide enough for the sidebar keeps the navigation. */
    desktopNavigation: device<DesktopNavigation>(
      'aiostreams-web-interface-desktop-navigation',
      'sidebar',
      DESKTOP_NAVIGATIONS
    ),
    /**
     * How a side rail sits: in a column of its own, floating over the page, or
     * shrunk to the current page's button in the corner.
     */
    railShape: device<RailShape>(
      'aiostreams-web-interface-rail-shape',
      'docked',
      RAIL_SHAPES,
      ['aiostreams-web-rail-shape']
    ),
    /** `auto` names pages under each icon on a touch screen, and on a TV while the rail has focus; `never` keeps icons alone. */
    railNames: device<RailNames>(
      'aiostreams-web-interface-rail-names',
      'auto',
      RAIL_NAMES,
      ['aiostreams-web-rail-names']
    ),
    /** How the top tabs sit over the page. */
    topBar: device<TopBar>(
      'aiostreams-web-interface-top-bar',
      'pill',
      TOP_BARS,
      ['aiostreams-web-interface-tv-top-bar', 'aiostreams-web-tv-top-bar']
    ),
    tabNames: device<TabNames>(
      'aiostreams-web-interface-tab-names',
      'shown',
      TAB_NAMES
    ),
  },
  theme: {
    /** Unset colours keep the stylesheet's own. */
    colors: group({
      accent: syncedText('accentColor'),
      background: syncedText('backgroundColor'),
    }) as Setting<ThemeColors>,
    customCss: synced<string>(
      'customCss',
      (raw) => raw ?? '',
      (value) => (value.trim() ? value.slice(0, MAX_CUSTOM_CSS) : undefined)
    ),
    serverCss: syncedFlag('serverCss', true),
    bypassPlayerCss: local(device<boolean>('aiostreams-bypass-player-css', false)),
    cssItems: synced<CssItem[]>(
      'cssItems',
      (raw) => {
        try {
          const list: unknown = raw && JSON.parse(raw);
          if (Array.isArray(list))
            return list.filter(isCssItem).slice(0, MAX_CSS_ITEMS);
        } catch {}
        return [];
      },
      (value) => (value.length ? JSON.stringify(value) : undefined)
    ),
    /** What the navigation bars and glass panels sit on. */
    glassSurface: device<GlassSurface>(
      'aiostreams-web-theme-glass-surface',
      'frosted',
      GLASS_SURFACES,
      [
        'aiostreams-web-interface-bar-background',
        'aiostreams-web-bar-background',
      ]
    ),
    artBackground: synced<ArtPage[]>(
      'artBackground',
      (raw = '1') =>
        raw === '1'
          ? [...ART_PAGES]
          : ART_PAGES.filter((page) => raw.split(',').includes(page)),
      (value) => {
        const pages = ART_PAGES.filter((page) => value.includes(page));
        if (pages.length === ART_PAGES.length) return undefined;
        return pages.length ? pages.join(',') : 'none';
      }
    ),
    artGlass: device<boolean>('aiostreams-web-theme-art-glass', false),
  },
  playback: {
    autoPlayFirst: syncedFlag('autoPlayFirst', false, [
      'aiostreams-web-skip-versions',
    ]),
    preloadVersions: syncedFlag('preloadVersions'),
    chapterSkips: syncedFlag('chapterSkips', true, [
      'aiostreams-desktop-chapter-skips',
    ]),
    segment,
    segmentActions: group(segment),
    quickFilters: synced<QuickFilterSettings>(
      'versionFilters',
      readQuickFilterSettings,
      (value) =>
        value.links.length || value.filters.length
          ? JSON.stringify(value)
          : undefined
    ),
    badges: synced<BadgeSettings>(
      'versionBadges',
      readBadgeSettings,
      (value) =>
        value.links.length || value.badges.length
          ? JSON.stringify(value)
          : undefined
    ),
  },
  next: {
    prompt: syncedChoice<NextPrompt>('nextPrompt', NEXT_PROMPTS, 'credits', [
      'aiostreams-web-next-prompt',
    ]),
    /** Seconds before the end the prompt shows when there are no credits to go by. */
    lead: syncedChoice<number>('nextLead', NEXT_LEADS, 30, [
      'aiostreams-web-next-lead',
    ]),
    countdown: syncedChoice<number>('nextCountdown', NEXT_COUNTDOWNS, 15, [
      'aiostreams-web-next-countdown',
    ]),
    fallbackFirst: syncedFlag('nextFallbackFirst', true, [
      'aiostreams-web-next-fallback-first',
    ]),
    stillWatching: syncedChoice<number>(
      'stillWatching',
      STILL_WATCHING_AFTER,
      3,
      ['aiostreams-web-still-watching']
    ),
    skipFillers: syncedFlag('skipFillers', true, [
      'aiostreams-web-skip-fillers',
    ]),
    skipRecaps: syncedFlag('skipRecaps', true, ['aiostreams-web-skip-recaps']),
    markUnaired: syncedFlag('markUnaired', true),
  },
  party: {
    /** What other members send shows over the video. */
    messages: syncedFlag('partyMessages', true),
    reactions: syncedFlag('partyReactions', true),
    /** The ones this user sends. */
    reactionSet: syncedList('partyReactionSet', PARTY_REACTIONS),
    speedSync: syncedFlag('partySpeedSync', true),
  },
  controls: {
    verticalPlayer: local(device<boolean>('aiostreams-android-tv-vertical-player', true)),
    episodePickerStyle: local(device<'classic' | 'carousel'>('aiostreams-vod-episode-picker', 'carousel', ['classic', 'carousel'])),
    chapterPickerStyle: local(device<'classic' | 'carousel'>('aiostreams-vod-chapter-picker', 'carousel', ['classic', 'carousel'])),
    versionPickerStyle: local(device<'classic' | 'carousel'>('aiostreams-vod-version-picker', 'carousel', ['classic', 'carousel'])),
    vodCarouselHeight: local(device<CarouselHeight>('aiostreams-vod-carousel-height', 35, CAROUSEL_HEIGHTS)),
    vodCarouselOpacity: local(device<CarouselOpacity>('aiostreams-vod-carousel-opacity', 0, CAROUSEL_OPACITIES)),
    liveCarouselHeight: local(device<LiveCarouselHeight>('aiostreams-live-carousel-height', 0, LIVE_CAROUSEL_HEIGHTS)),
    liveCarouselOpacity: local(device<CarouselOpacity>('aiostreams-live-carousel-opacity', 0, CAROUSEL_OPACITIES)),
    vodControlTimeout: local(device<ControlTimeout>('aiostreams-vod-control-timeout', 5, CONTROL_TIMEOUTS)),
    liveControlTimeout: local(device<ControlTimeout>('aiostreams-live-control-timeout', 5, CONTROL_TIMEOUTS)),
    pausePlaybackDetails: local(device<boolean>('aiostreams-pause-playback-details', true)),
    skipPromptMode: local(device<SkipPromptMode>('aiostreams-skip-prompt-mode', 'timeout', SKIP_PROMPT_MODES)),
    showLastVersion: local(device<boolean>('aiostreams-show-last-version', true)),
    pauseScreenFields,
    pauseScreenOptions: group(pauseScreenFields),
    channelCarousel: local(device<boolean>('aiostreams-live-carousel', true)),
    channelDelay: local(device<number>('aiostreams-live-channel-delay', 1000, [0, 500, 1000])),
    channelTimeout: local(device<number>('aiostreams-live-carousel-timeout', 10, [0, 5, 10, 15])),
    channelBanner: local(device<boolean>('aiostreams-live-channel-banner', true)),
    channelBannerDetails: local(device<boolean>('aiostreams-live-banner-details', true)),
    liveFrozenRecovery: local(device<boolean>('aiostreams-live-frozen-recovery', false)),
    liveRememberGroup: local(device<boolean>('aiostreams-live-remember-group', true)),
    liveRememberChannel: local(device<boolean>('aiostreams-live-remember-channel', true)),
    seekStep: device<number>(
      'aiostreams-web-controls-seek-step',
      10,
      SEEK_STEPS,
      ['aiostreams-web-seek-step']
    ),
    volumeStep: device<number>(
      'aiostreams-web-controls-volume-step',
      5,
      VOLUME_STEPS,
      ['aiostreams-web-volume-step']
    ),
    /** The speed while a long press or a held key speeds playback up. */
    holdRate: device<number>(
      'aiostreams-web-controls-hold-rate',
      2,
      HOLD_RATES,
      ['aiostreams-web-hold-rate']
    ),
    gesture,
    gestures: group(gesture),
    /** Keys changed from the defaults, by action. */
    shortcuts: deviceLists('aiostreams-web-controls-shortcuts', [
      'aiostreams-web-shortcuts',
    ]),
    thumbnails: device<boolean>('aiostreams-web-controls-thumbnails', true),
    vodLayout: local(device<string>('aiostreams-web-controls-vod-layout', '')),
    liveLayout: local(
      device<string>('aiostreams-web-controls-live-layout', '')
    ),
    timeLeft: device<boolean>('aiostreams-web-controls-time-left', false),
    clock: device<boolean>('aiostreams-web-controls-clock', true),
  },
  player: {
    /** `app`, a player's id, or `custom` for `link`. */
    choice: device<string>('aiostreams-web-player-choice', 'app', undefined, [
      'aiostreams-web-player',
    ]),
    link: local(device<string>('aiostreams-web-player-link', '')),
    engine: device<PlayerEngine>(
      'aiostreams-web-player-engine',
      'auto',
      PLAYER_ENGINES,
      ['aiostreams-android-engine']
    ),
    cacheSize: device<CacheSize>(
      'aiostreams-web-player-cache-size',
      'auto',
      CACHE_SIZES
    ),
    quality: device<number>('aiostreams-web-player-quality', 0, QUALITIES),
    back: device<PlayerBack>(
      'aiostreams-web-player-back',
      'stop',
      PLAYER_BACKS
    ),
    pictureInPicture: device<PipWindow>(
      'aiostreams-web-player-picture-in-picture',
      'player',
      PIP_WINDOWS
    ),
    /** Where the mini player was left. */
    miniCorner: local(
      device<MiniCorner>(
        'aiostreams-web-mini-corner',
        'bottom-end',
        MINI_CORNERS
      )
    ),
  },
  p2p: {
    /** Torrent versions play through the app's own engine. */
    enabled: local(device<boolean>('aiostreams-web-p2p', false)),
    /** Bytes a second sent to peers; -1 has no cap. */
    upload: device<number>(
      'aiostreams-web-p2p-upload',
      () => (currentHost().tv ? 0 : touchScreen() ? 250_000 : 2_000_000),
      P2P_UPLOADS
    ),
    incoming: local(device<boolean>('aiostreams-web-p2p-incoming', false)),
  },
  usenet: {
    /** Usenet versions play through the app's own engine. */
    enabled: device<boolean>('aiostreams-web-usenet', true),
    /** Sent when fetching a release's NZB; empty sends the default. */
    userAgent: device<string>(
      'aiostreams-web-usenet-user-agent',
      NZB_USER_AGENT
    ),
  },
  engine: {
    tvCache: local(device<number>('aiostreams-web-tv-engine-cache', 0, tvCacheSizes)),
    /** Bytes of what was played kept on disk, torrent and usenet versions together. */
    cache: device<number>(
      'aiostreams-web-engine-cache',
      () => (touchScreen() ? 2_000_000_000 : 5_000_000_000),
      ENGINE_CACHES
    ),
    vpn: local(device<VpnKind>('aiostreams-web-vpn', 'off', VPN_KINDS)),
    /** A WireGuard `.conf`, private key included, so never synced. */
    wireguard: local(device<string>('aiostreams-web-vpn-wireguard', '')),
    /** The network adapter traffic is bound to, such as a VPN app's. */
    network: local(device<string>('aiostreams-web-vpn-network', '')),
  },
  failover: {
    enabled: device<boolean>('aiostreams-web-failover', true),
    /** Versions starting at once; 1 tries them in turn. */
    parallel: device<number>('aiostreams-web-failover-parallel', 1, [1, 2, 3]),
    /** Seconds a version has before the next starts beside it. */
    stagger: device<number>(
      'aiostreams-web-failover-stagger',
      4,
      FAILOVER_STAGGERS
    ),
    /** Seconds a later version that is ready waits for an earlier one. */
    grace: device<number>('aiostreams-web-failover-grace', 2, FAILOVER_GRACES),
  },
  video: {
    rememberFit: local(device<boolean>('aiostreams-web-remember-title-fit', false)),
    fit: device<VideoFit>('aiostreams-web-video-fit', 'fit', VIDEO_FITS),
    hardwareDecoding: device<boolean>(
      'aiostreams-web-video-hardware-decoding',
      true,
      undefined,
      ['aiostreams-desktop-hwdec']
    ),
    dolbyVision: device<boolean>(
      'aiostreams-web-video-dolby-vision',
      true,
      undefined,
      ['aiostreams-desktop-dolby-vision']
    ),
    frameRate: device<boolean>(
      'aiostreams-web-video-frame-rate',
      false,
      undefined,
      ['aiostreams-android-frame-rate']
    ),
    tunneling: device<boolean>(
      'aiostreams-web-video-tunneling',
      false,
      undefined,
      ['aiostreams-android-tunneling']
    ),
    gpuSubtitles: device<boolean>('aiostreams-web-video-gpu-subtitles', true),
    upscaling: device<boolean>('aiostreams-web-video-upscaling', false),
    superResolution: device<boolean>(
      'aiostreams-web-video-super-resolution',
      false
    ),
    hdrOutput: device<boolean>('aiostreams-web-video-hdr-output', false),
  },
  audio: {
    channels: device<AudioChannels>(
      'aiostreams-web-audio-channels',
      'auto',
      AUDIO_CHANNELS,
      ['aiostreams-desktop-audio-channels']
    ),
    /** mpv's name for the output, or `auto` for the system's default. */
    device: local(
      device<string>('aiostreams-web-audio-device', 'auto', undefined, [
        'aiostreams-desktop-audio-device',
      ])
    ),
    passthrough: device<Passthrough>(
      'aiostreams-web-audio-passthrough',
      () =>
        currentHost().playerOptions?.includes('passthrough-auto')
          ? 'auto'
          : 'off',
      PASSTHROUGH,
      [
        'aiostreams-android-passthrough',
        {
          key: 'aiostreams-desktop-passthrough',
          read: (on) =>
            on === true ? 'always' : on === false ? 'off' : undefined,
        },
      ]
    ),
    passthroughFormat,
    passthroughFormats: group(passthroughFormat),
    dialogueBoost: device<number>(
      'aiostreams-web-audio-dialogue-boost',
      0,
      DIALOGUE_BOOSTS,
      ['aiostreams-app-dialogue-boost']
    ),
    overallBoost: device<number>('aiostreams-web-audio-overall-boost', 0, [0, 3, 6, 9, 12]),
    // -1 means follow the legacy boolean, including old synced defaults.
    nightStrength: device<number>('aiostreams-web-audio-night-strength', -1, [-1, 0, 1, 2, 3]),
    nightMode: device<boolean>(
      'aiostreams-web-audio-night-mode',
      false,
      undefined,
      ['aiostreams-app-night-mode']
    ),
    /** Positive plays the sound later than the picture. */
    delayMs: device<number>(
      'aiostreams-web-audio-delay',
      0,
      (v) => Math.abs(v) <= AUDIO_DELAY_LIMIT_MS,
      ['aiostreams-app-audio-delay']
    ),
    ac3Encode: device<boolean>(
      'aiostreams-web-audio-ac3-encode',
      false,
      undefined,
      ['aiostreams-app-ac3-encode']
    ),
    objectAudio: device<boolean>('aiostreams-web-audio-objects', false),
  },
  subtitle: {
    ...subtitleLook,
    style: group(subtitleLook) as Setting<SubtitleStyle>,
  },
  account: {
    /** Opens on who's watching rather than straight in as the last user. */
    askWho: device<boolean>(
      'aiostreams-web-account-ask-who',
      false,
      undefined,
      ['aiostreams-web-ask-who']
    ),
  },
  app: {
    updateChannel: local(
      device<UpdateChannelSetting>(
        'aiostreams-web-app-update-channel',
        'installed',
        UPDATE_CHANNELS,
        ['aiostreams-desktop-update-channel']
      )
    ),
    performanceAutoInstall: local(
      device<boolean>('aiostreams-web-performance-auto-install', true)
    ),
    combinedAutoInstall: local(
      device<boolean>('aiostreams-web-combined-auto-install', false)
    ),
    pip: device<boolean>('aiostreams-web-app-pip', true, undefined, [
      'aiostreams-android-pip',
    ]),
    background: device<boolean>(
      'aiostreams-web-app-background',
      false,
      undefined,
      ['aiostreams-android-background']
    ),
    discord,
    discordEvents: group(discord),
    usageStats: local(device<boolean>('aiostreams-web-app-usage-stats', true)),
    usageStatsNoticed: local(
      device<boolean>('aiostreams-web-app-usage-stats-noticed', false)
    ),
  },
  performance: {
    cancelObsolete: local(device<boolean>('aiostreams-tv-cancelObsolete', true)),
    subtitlePriority: local(device<boolean>('aiostreams-tv-subtitlePriority', true)),
    releasePlayback: local(device<boolean>('aiostreams-tv-releasePlayback', true)),
    progressRecovery: local(device<boolean>('aiostreams-tv-progressRecovery', true)),
    boundTrickplay: local(device<boolean>('aiostreams-tv-boundTrickplay', true)),
    gaplessEpisodes: local(device<boolean>('aiostreams-tv-gaplessEpisodes', false)),
    adaptiveNext: local(device<boolean>('aiostreams-tv-adaptiveNext', true)),
    playbackMetrics: local(device<boolean>('aiostreams-tv-playbackMetrics', true)),
    playbackPriority: local(device<boolean>('aiostreams-tv-playback-priority', true)),
    prepareMenus: local(device<boolean>('aiostreams-tv-prepare-menus', true)),
    adaptiveArtwork: local(device<boolean>('aiostreams-tv-adaptive-artwork', true)),
    fastReturn: local(device<boolean>('aiostreams-tv-fast-return', true)),
    fastSeasons: local(device<boolean>('aiostreams-tv-fast-seasons', true)),
    predictDetails: local(device<boolean>('aiostreams-tv-predict-details', true)),
    filterIndex: local(device<boolean>('aiostreams-tv-filter-index', true)),
    artworkBatches: local(device<boolean>('aiostreams-tv-artwork-batches', true)),
    compactHome: local(device<boolean>('aiostreams-tv-compact-home', true)),
    wideOverlay: local(device<boolean>('aiostreams-tv-wide-overlay', true)),
    paceArtwork: local(device<boolean>('aiostreams-tv-pace-artwork', true)),
    hideEmptyFilters: local(device<boolean>('aiostreams-tv-hide-empty-filters', true)),
    lazyVersionBadges: local(device<boolean>('aiostreams-tv-lazy-version-badges', true)),
    transformTimeline: local(device<boolean>('aiostreams-tv-transform-timeline', true)),
    quietClock: local(device<boolean>('aiostreams-tv-quiet-clock', true)),
    staticBackground: local(device<boolean>('aiostreams-tv-static-background', true)),
    staticPosters: local(device<boolean>('aiostreams-tv-static-posters', true)),
    skipMenuBlur: local(device<boolean>('aiostreams-tv-skip-menu-blur', true)),
    prioritiseTitleMenu: local(device<boolean>('aiostreams-tv-prioritise-title-menu', true)),
    reduceTransitions: local(device<boolean>('aiostreams-tv-reduce-transitions', true)),
    leanBackdrops: local(device<boolean>('aiostreams-tv-lean-backdrops', true)),
    adaptiveHero: local(device<boolean>('aiostreams-tv-adaptive-hero', true)),
    pauseHomeTasks: local(device<boolean>('aiostreams-pause-home-tasks',true)),
    freezeHomeHero: local(device<boolean>('aiostreams-freeze-home-hero',true)),
    snapshots: local(device<boolean>('aiostreams-home-snapshots', true)),
    snapshotCount: local(device<number>('aiostreams-snapshot-count', 8, snapshotSizes)),
    snapshotRest: local(device<number>('aiostreams-snapshot-rest', 400, restDelays)),
    snapshotHours: local(device<number>('aiostreams-snapshot-hours', 6, snapshotHours)),
    snapshotBudget: local(device<number>('aiostreams-snapshot-budget', 256, snapshotBudgets)),
    snapshotWindow: local(device<number>('aiostreams-snapshot-window', 3, windowRows)),
    compositor: local(device<'standard' | 'adaptive' | 'compositor'>(
      'aiostreams-performance-compositor', 'standard', ['standard', 'adaptive', 'compositor']
    )),
    rows: local(
      device<number>(
        'aiostreams-performance-rows',
        PRESETS.balanced.rows,
        PERFORMANCE_CHOICES.rows
      )
    ),
    artwork: local(
      device<number>(
        'aiostreams-performance-artwork',
        PRESETS.balanced.artwork,
        PERFORMANCE_CHOICES.artwork
      )
    ),
    concurrency: local(
      device<number>(
        'aiostreams-performance-concurrency',
        PRESETS.balanced.concurrency,
        [1, 2, 3, 4, 5, 6]
      )
    ),
    ratio: local(
      device<number>(
        'aiostreams-performance-ratio',
        PRESETS.balanced.ratio,
        [1, 1.5, 2]
      )
    ),
    effects: local(
      device<Effects>(
        'aiostreams-performance-effects',
        PRESETS.balanced.effects,
        ['full', 'reduced', 'minimal']
      )
    ),
    virtualize: local(
      device<boolean>('aiostreams-performance-virtualize', true)
    ),
    focus: local(device<boolean>('aiostreams-performance-focus', true)),
    delay: local(
      device<number>(
        'aiostreams-performance-delay',
        PRESETS.balanced.delay,
        PERFORMANCE_CHOICES.delay
      )
    ),
    adjacent: local(
      device<number>(
        'aiostreams-performance-adjacent',
        PRESETS.balanced.adjacent,
        PERFORMANCE_CHOICES.adjacent
      )
    ),
    cacheMb: local(device<number>('aiostreams-performance-cache-mb', PRESETS.balanced.cacheMb, PERFORMANCE_CHOICES.cacheMb)),
    renderMargin: local(device<number>('aiostreams-performance-render-margin', PRESETS.balanced.renderMargin, PERFORMANCE_CHOICES.renderMargin)),
    homeTitles: local(device<number>('aiostreams-performance-home-titles', PRESETS.balanced.homeTitles, PERFORMANCE_CHOICES.homeTitles)),
    fastNavigation: local(device<boolean>('aiostreams-performance-fast-navigation', true)),
    compactRows: local(device<boolean>('aiostreams-performance-compact-rows', true)),
    progressiveDetails: local(device<boolean>('aiostreams-performance-progressive-details', true)),
    predictiveTitles: local(device<number>('aiostreams-performance-predictive-titles', PRESETS.balanced.predictiveTitles, PERFORMANCE_CHOICES.predictiveTitles)),
    metadataMinutes: local(device<number>('aiostreams-performance-metadata-minutes', PRESETS.balanced.metadataMinutes, PERFORMANCE_CHOICES.metadataMinutes)),
    adaptive: local(device<boolean>('aiostreams-performance-adaptive', false)),
  },
  cache: {
    enabled: local(device<boolean>('aiostreams-web-cache', true)),
    maxStaleDays: local(
      device<number>('aiostreams-web-cache-max-stale', 7, CACHE_MAX_STALE_DAYS)
    ),
    // TVs give all their apps together around a gigabyte.
    maxSizeMb: local(
      device<number>(
        'aiostreams-web-cache-size',
        () => (currentHost().tv ? 50 : 500),
        CACHE_SIZES_MB
      )
    ),
    categories: record(CACHE_CATEGORIES, (category) =>
      local(device<boolean>(`aiostreams-web-cache-${category}`, true))
    ),
  },
  downloads: {
    concurrent: local(
      device<number>('aiostreams-web-downloads-at-once', 2, DOWNLOADS_AT_ONCE)
    ),
    searches: local(
      device<number>(
        'aiostreams-web-downloads-searches',
        3,
        DOWNLOAD_SEARCHES,
        ['aiostreams-web-download-searches']
      )
    ),
    subtitles: local(
      device<boolean>('aiostreams-web-downloads-subtitles', true, undefined, [
        'aiostreams-web-download-subtitles',
      ])
    ),
    wifiOnly: local(
      device<boolean>('aiostreams-web-downloads-wifi-only', true, undefined, [
        'aiostreams-web-download-wifi-only',
      ])
    ),
  },
};

const CATALOG_KEY = 'aiostreams-web-catalog';

type Catalogs = { last?: string } & Record<string, string | undefined>;

/**
 * The catalog Discover returns to, overall and per type, so switching type and
 * back lands where it was rather than on whichever catalog comes first.
 */
export function rememberCatalog(viewId: string, kind?: string): void {
  const stored = storage.get<Catalogs>(CATALOG_KEY) ?? {};
  storage.set(CATALOG_KEY, {
    ...stored,
    last: viewId,
    ...(kind ? { [kind]: viewId } : {}),
  });
}

export function lastCatalog(kind?: string): string | null {
  const stored = storage.get<Catalogs>(CATALOG_KEY);
  return (kind ? stored?.[kind] : stored?.last) ?? null;
}
