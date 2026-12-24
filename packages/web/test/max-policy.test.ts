import assert from 'node:assert/strict';
import test from 'node:test';
import { MAX_DEVICE_DEFAULTS, MAX_SYNCED_DEFAULTS, maxDeviceDefault, maxSyncedDefault, maxPlaybackProfileDefaults } from '../src/lib/settings/max-policy.ts';

test('Max factory policy uses existing codec representations', () => {
  assert.equal(MAX_SYNCED_DEFAULTS.language, 'en');
  assert.equal(MAX_SYNCED_DEFAULTS.artBackground, 'none');
  assert.equal(MAX_SYNCED_DEFAULTS.mergeNextUp, '0');
  assert.equal(MAX_SYNCED_DEFAULTS.autoPlayFirst, '1');
  assert.equal(MAX_SYNCED_DEFAULTS.heroMode, 'rotate');
  assert.equal(MAX_SYNCED_DEFAULTS.heroSeconds, '5');
  assert.equal(MAX_DEVICE_DEFAULTS['aiostreams-web-interface-card-previews'], true);
  assert.equal(MAX_DEVICE_DEFAULTS['aiostreams-web-usenet'], false);
  assert.equal(MAX_DEVICE_DEFAULTS['aiostreams-web-video-gpu-subtitles'], false);
  assert.equal(MAX_DEVICE_DEFAULTS['aiostreams-web-audio-night-strength'], 0);
  assert.equal(MAX_DEVICE_DEFAULTS['aiostreams-snapshot-budget'], 128);
  assert.ok(!Object.keys({...MAX_DEVICE_DEFAULTS,...MAX_SYNCED_DEFAULTS}).some(k => /update-channel|auto-install|wireguard|audio-device|player-link/.test(k)));
});

test('factory defaults apply only to new Max installations and supported platforms', () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const bridge = (facts: object) => Object.defineProperty(globalThis, 'window', { configurable: true, value: { aiostreamsApp: facts } });
  try {
    bridge({ aiosMax: false, maxFactoryDefaults: true });
    assert.equal(maxSyncedDefault('language'), undefined);
    bridge({ aiosMax: true, maxFactoryDefaults: false });
    assert.equal(maxDeviceDefault('aiostreams-performance-rows'), undefined);
    bridge({ aiosMax: true, maxFactoryDefaults: true, tv: true, player: { features: ['miniPlayer'] } });
    assert.equal(maxSyncedDefault('language'), 'en');
    assert.equal(maxSyncedDefault('heroMode'), 'rotate');
    assert.equal(maxSyncedDefault('heroSeconds'), '5');
    assert.equal(maxDeviceDefault('aiostreams-web-interface-card-previews'), true);
    assert.equal(maxDeviceDefault('aiostreams-performance-rows'), 8);
    assert.equal(maxDeviceDefault('aiostreams-web-interface-rail-shape'), 'auto-hide');
    assert.equal(maxDeviceDefault('aiostreams-web-player-back'), undefined);
    bridge({ aiosMax: true, maxFactoryDefaults: true, tv: false, player: { features: ['miniPlayer'] } });
    assert.equal(maxDeviceDefault('aiostreams-web-player-back'), 'minimise');
    assert.equal(maxDeviceDefault('aiostreams-web-interface-rail-shape'), undefined);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'window', descriptor);
    else Reflect.deleteProperty(globalThis, 'window');
  }
});

test('account default action respects the server configuration schema', () => {
  const legacy = maxPlaybackProfileDefaults({});
  assert.equal(legacy.AudioLanguagePreference, 'eng');
  assert.equal(legacy.AudioLanguages, undefined);
  assert.equal(legacy.SubtitleMode, 'Smart');
  assert.equal(legacy.ListPreferredSubtitlesOnly, undefined);
  const extended = maxPlaybackProfileDefaults({AudioLanguages:[], SubtitleLanguages:[], AudioTypes:[], SubtitleTypes:[], ListPreferredSubtitlesOnly:false});
  assert.deepEqual(extended.AudioLanguages, ['eng', 'OriginalLanguage']);
  assert.deepEqual(extended.SubtitleLanguages, ['eng']);
  assert.deepEqual(extended.AudioTypes, ['main','description','commentary']);
  assert.deepEqual(extended.SubtitleTypes, ['normal','sdh','forced','signs']);
  assert.equal(extended.ListPreferredSubtitlesOnly, true);
});
