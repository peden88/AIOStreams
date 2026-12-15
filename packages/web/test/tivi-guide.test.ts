import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import {
  showLiveNavigation,
  shouldOpenTiviate,
} from '../src/features/live-tv/guide-policy.ts';

test('Tivi has its own Live TV menu without a server playlist and honours Hidden', () => {
  for (const place of ['home', 'nav'] as const) {
    assert.equal(showLiveNavigation(place, true, false), true);
    assert.equal(showLiveNavigation(place, false, false), false);
    assert.equal(showLiveNavigation(place, false, true), true);
  }
  assert.equal(showLiveNavigation('off', true, true), false);
  assert.equal(showLiveNavigation('off', true, false), false);
});

test('the guide can be switched locally, with no native calls from other builds', () => {
  assert.equal(shouldOpenTiviate(true, true, true), true);
  assert.equal(shouldOpenTiviate(true, true, false), false);
  assert.equal(shouldOpenTiviate(true, false, false), true);
  assert.equal(shouldOpenTiviate(false, true, true), false);
  assert.equal(shouldOpenTiviate(false, false, true), false);
});

test('Tivi has an isolated feed and an explicit internal Android destination', () => {
  const read = (file: string) => readFileSync(new URL('../../android/app/' + file, import.meta.url), 'utf8');
  const kotlin = 'src/main/kotlin/io/github/viren070/aiostreams/';
  assert.match(read('build.gradle.kts'), /tiviNightly -> "io\.github\.viren070\.aiostreams\.tivi"/);
  const update = read(kotlin + 'Updater.kt');
  assert.match(update, /BuildConfig\.TIVI_NIGHTLY -> "android-tivi"/);
  assert.match(update, /BuildConfig\.TIVI_NIGHTLY -> "tivi"/);
  assert.match(update, /== activity\.packageName/);
  const activity = read(kotlin + 'MainActivity.kt');
  assert.match(activity, /tiviate = BuildConfig\.TIVI_NIGHTLY/);
  assert.match(activity, /if \(!BuildConfig\.TIVI_NIGHTLY [^\n]+ return/);
  assert.match(activity, /setClassName\(this, "app.tiviate.TiviateActivity"\)/);
});
