import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';

// Exercise the real portable preference codecs without booting the browser.
const storageModule = new URL('../src/lib/storage.ts', import.meta.url).href;
const policyModule = new URL('../src/lib/settings/max-policy.ts', import.meta.url).href;
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === '@/lib/storage') return next(storageModule, context);
    if (specifier === './max-policy') return next(policyModule, context);
    return next(specifier, context);
  },
});
const store = await import('../src/lib/settings/store.ts');

test('explicit restore works for an existing Max install, bypasses inherited defaults, and keeps account data', async () => {
  const values = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  }});
  Object.defineProperty(globalThis, 'window', { configurable: true, value: {
    aiostreamsApp: { aiosMax: true, maxFactoryDefaults: false, tv: true },
  }});
  const language = store.syncedText('language');
  const autoplay = store.syncedFlag('autoPlayFirst', false);
  const heroMode = store.syncedChoice('heroMode', ['rotate', 'follow', 'corner'], 'rotate');
  const heroSeconds = store.syncedChoice('heroSeconds', [5, 7, 9, 12, 15, 20, 30], 9);
  const cardPreview = store.device('aiostreams-web-interface-card-previews', true, undefined, [
    { key: 'aiostreams-web-interface-card-preview', read: (old: unknown) => old === 'off' ? false : undefined },
  ]);
  const rows = store.local(store.device('aiostreams-performance-rows', 5, [5, 8, 12]));
  const rail = store.device('aiostreams-web-interface-rail-shape', 'docked', ['docked', 'auto-hide']);
  const mode = store.local(store.device('aios-max-settings-mode', 'simple', ['simple', 'advanced']));
  const standard = store.device('ordinary', false, [true, false], ['old-ordinary']);
  const vpn = store.device('aiostreams-web-vpn-wireguard', '');
  const lists = store.deviceLists('remote-lists');
  // A new Max installation with no saved values picks the factory defaults.
  window.aiostreamsApp!.maxFactoryDefaults = true;
  assert.equal(heroMode.read(), 'rotate');
  assert.equal(heroSeconds.read(), 5);
  assert.equal(cardPreview.read(), true);
  window.aiostreamsApp!.maxFactoryDefaults = false;
  const storedPrefs = { saved: '1', language: 'ja', autoPlayFirst: '0', heroMode: 'corner', heroSeconds: '7' };
  const writes: unknown[] = [];
  let rejectWrites = false;
  const client = {
    get: async (_path: string, options: { userId: string }) => ({
      CustomPrefs: options.userId === 'everybody'
        ? { language: 'fr', heroMode: 'follow', 'd:aiostreams-web-interface-rail-shape': '"docked"' }
        : storedPrefs,
    }),
    post: async (_path: string, data: unknown) => {
      writes.push(data);
      if (rejectWrites) throw new Error('offline');
    },
  };
  values.set('aiostreams-performance-rows', '12');
  values.set('aiostreams-web-interface-card-previews', 'false');
  values.set('aios-max-settings-mode', '"advanced"');
  values.set('old-ordinary', 'true');
  values.set('aiostreams-web-vpn-wireguard', '"connection credential"');
  values.set('remote-lists', '{"play":["A"]}');
  values.set('unregistered-login', '"keep"');
  const close = store.syncPreferences(client as never, 'me', 'everybody');
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(language.read(), 'ja');
  assert.equal(rows.read(), 12);
  assert.equal(mode.read(), 'advanced');
  assert.equal(standard.read(), true);
  assert.equal(heroMode.read(), 'corner');
  assert.equal(heroSeconds.read(), 7);
  assert.equal(cardPreview.read(), false);
  // Updating the factory policy must not overwrite saved choices, even within the factory cohort.
  window.aiostreamsApp!.maxFactoryDefaults = true;
  assert.equal(heroMode.read(), 'corner');
  assert.equal(heroSeconds.read(), 7);
  assert.equal(cardPreview.read(), false);
  window.aiostreamsApp!.maxFactoryDefaults = false;
  assert.equal(await store.restoreMaxSettingsDefaults(), 'restored');
  assert.equal(language.read(), 'en');
  assert.equal(autoplay.read(), true);
  assert.equal(rows.read(), 8);
  assert.equal(rail.read(), 'auto-hide');
  assert.equal(mode.read(), 'simple');
  assert.equal(standard.read(), false);
  assert.equal(heroMode.read(), 'rotate');
  assert.equal(heroSeconds.read(), 5);
  assert.equal(cardPreview.read(), true);
  assert.deepEqual(lists.read(), {});
  assert.equal(vpn.read(), 'connection credential');
  assert.equal(values.get('unregistered-login'), '"keep"');
  assert.equal(values.has('old-ordinary'), false);
  assert.equal(writes.length, 1, 'profile defaults are saved in one write');
  // A server error must not be reported as a successful profile reset.
  language.write('de');
  rejectWrites = true;
  assert.equal(await store.restoreMaxSettingsDefaults(), 'profile-save-failed');
  assert.equal(language.read(), 'en');
  assert.equal(await store.restoreMaxSettingsDefaults(), 'profile-save-failed');
  rejectWrites = false;
  assert.equal(await store.restoreMaxSettingsDefaults(), 'restored');
  close();
  Reflect.deleteProperty(globalThis, 'window');
  Reflect.deleteProperty(globalThis, 'localStorage');
});

test('restore is unavailable outside Max', async () => {
  assert.equal(await store.restoreMaxSettingsDefaults(), 'unavailable');
});

test('Max-only navigation and reset remain available in either settings mode', () => {
  const page = readFileSync(new URL('../src/app/settings/page.tsx', import.meta.url), 'utf8');
  const apps = readFileSync(new URL('../src/app/settings/apps.tsx', import.meta.url), 'utf8');
  assert.match(page, /!\(max && section.id === 'about'\)/);
  assert.match(page, /function DonateButton[^]*?if \(isAiosMax\(\)\) return null;/);
  assert.match(page, /\{!max && <DonationModal/);
  assert.match(apps, /\{isAiosMax\(\) && <MaxRestoreDefaultsCard \/>\}/);
  assert.match(apps, /onClick=\{confirm.open\}/);
  assert.match(apps, /<ConfirmationDialog \{\.\.\.confirm\} \/>/);
});
