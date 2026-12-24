import type { PlaybackPrefs } from '../jellyfin/user-config';

/** AIOS Max factory policy. Wire values use the existing settings codecs.
 * Missing entries intentionally retain the standard, platform-aware fallback.
 * The native installation flag is persisted independently of renderer storage.
 */
export function isAiosMax(): boolean {
  return typeof window !== 'undefined' && window.aiostreamsApp?.aiosMax === true;
}

export function usesMaxFactoryDefaults(): boolean {
  return isAiosMax() && window.aiostreamsApp?.maxFactoryDefaults === true;
}

export const MAX_SYNCED_DEFAULTS: Readonly<Record<string, string>> = Object.freeze({
  "language": "en",
  "timeFormat": "24",
  "mergeNextUp": "0",
  "continueAction": "resume",
  "premierePlacement": "row",
  "premiereWindow": "14",
  "premiereTypes": "both",
  "premiereUpcoming": "1",
  "premiereAction": "resume",
  "heroMode": "rotate",
  "heroSeconds": "5",
  "liveTv": "off",
  "artBackground": "none",
  "serverCss": "0",
  "autoPlayFirst": "1",
  "preloadVersions": "1",
  "segmentIntro": "skip",
  "segmentRecap": "skip",
  "segmentPreview": "skip",
  "segmentCommercial": "skip",
  "nextCountdown": "10",
  "stillWatching": "5",
  "markUnaired": "0",
  "partyMessages": "0",
  "partyReactions": "0",
  "subtitleShadow": "1"
});

export const MAX_DEVICE_DEFAULTS: Readonly<Record<string, string | number | boolean>> = Object.freeze({
  "aiostreams-web-app-usage-stats": false,
  "aiostreams-web-app-discord-playing": false,
  "aiostreams-web-interface-rail-names": "never",
  "aiostreams-web-interface-top-bar": "fade",
  "aiostreams-web-interface-tab-names": "hidden",
  "aiostreams-web-tv-launcher": false,
  "aiostreams-home-density": "compact",
  "aiostreams-personal-recommendations": true,
  "aiostreams-pinned-sort": "ready",
  "aiostreams-web-interface-episode-layout": "row",
  "aiostreams-web-interface-card-previews": true,
  "aiostreams-web-interface-trailers-cards": true,
  "aiostreams-web-interface-trailers-hero": true,
  "aiostreams-web-interface-trailers-item": true,
  "aiostreams-preview-trailer-volume": 10,
  "aiostreams-web-interface-trailer-sound": true,
  "aiostreams-web-theme-glass-surface": "solid",
  "aiostreams-web-video-gpu-subtitles": false,
  "aiostreams-web-remember-title-fit": true,
  "aiostreams-vod-version-picker": "classic",
  "aiostreams-web-controls-seek-step": 15,
  "aiostreams-web-controls-time-left": true,
  "aiostreams-live-channel-delay": 500,
  "aiostreams-web-audio-night-strength": 0,
  "aiostreams-web-usenet": false,
  "aiostreams-performance-adaptive": true,
  "aiostreams-performance-rows": 8,
  "aiostreams-performance-artwork": 12,
  "aiostreams-performance-concurrency": 5,
  "aiostreams-performance-ratio": 1.5,
  "aiostreams-performance-effects": "minimal",
  "aiostreams-performance-delay": 200,
  "aiostreams-performance-adjacent": 2,
  "aiostreams-performance-cache-mb": 64,
  "aiostreams-performance-home-titles": 3,
  "aiostreams-snapshot-budget": 128,
  "aiostreams-experimental-watched-dimming": true
});

export function maxSyncedDefault(key: string): string | undefined {
  return usesMaxFactoryDefaults() ? maxFactorySyncedDefault(key) : undefined;
}

/** Explicit restore also works on installations predating the factory cohort. */
export function maxFactorySyncedDefault(key: string): string | undefined {
  return isAiosMax() ? MAX_SYNCED_DEFAULTS[key] : undefined;
}

export function maxDeviceDefault(key: string): unknown {
  return usesMaxFactoryDefaults() ? maxFactoryDeviceDefault(key) : undefined;
}

export function maxFactoryDeviceDefault(key: string): unknown {
  if (!isAiosMax()) return undefined;
  const bridge = window.aiostreamsApp;
  if (key === 'aiostreams-web-interface-rail-shape')
    return bridge?.tv ? 'auto-hide' : undefined;
  if (key === 'aiostreams-web-player-back')
    return !bridge?.tv && bridge?.player?.features.includes('miniPlayer') ? 'minimise' : undefined;
  return MAX_DEVICE_DEFAULTS[key];
}

/** An explicit, user-confirmed shared-profile setup, never called at startup.
 * Old servers expose only single-language fields; keep their configuration shape.
 */
export function maxPlaybackProfileDefaults(prefs: PlaybackPrefs): PlaybackPrefs {
  return {
    AudioLanguagePreference: 'eng',
    SubtitleLanguagePreference: 'eng',
    PlayDefaultAudioTrack: false,
    SubtitleMode: 'Smart',
    RememberAudioSelections: true,
    RememberSubtitleSelections: true,
    EnableNextEpisodeAutoPlay: true,
    ...(Array.isArray(prefs.AudioLanguages) ? { AudioLanguages: ['eng', 'OriginalLanguage'] } : {}),
    ...(Array.isArray(prefs.SubtitleLanguages) ? { SubtitleLanguages: ['eng'] } : {}),
    ...(Array.isArray(prefs.AudioTypes) ? { AudioTypes: ['main', 'description', 'commentary'] } : {}),
    ...(Array.isArray(prefs.SubtitleTypes) ? { SubtitleTypes: ['normal', 'sdh', 'forced', 'signs'] } : {}),
    ...(typeof prefs.ListPreferredSubtitlesOnly === 'boolean' ? { ListPreferredSubtitlesOnly: true } : {}),
  };
}
