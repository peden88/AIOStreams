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

test('Hybrid embeds Tiviate without changing its isolated package or update feed', () => {
  const read = (file: string) => readFileSync(new URL('../../android/app/' + file, import.meta.url), 'utf8');
  const kotlin = 'src/main/kotlin/io/github/viren070/aiostreams/';
  const gradle = read('build.gradle.kts');
  assert.match(gradle, /hybridNightly -> "io\.github\.viren070\.aiostreams\.hybrid"/);
  assert.match(gradle, /val tiviEmbedded = hybridNightly && providers\.gradleProperty\("aiostreams\.tiviRepo"\)\.isPresent/);
  assert.match(gradle, /buildConfigField\("boolean", "TIVI_NIGHTLY", tiviEmbedded\.toString\(\)\)/);
  assert.match(gradle, /if \(tiviEmbedded\) "src\/tivi\/kotlin" else "src\/standard\/kotlin"/);
  assert.match(gradle, /if \(tiviEmbedded\)\s*\{\s*implementation\("app\.tiviate\.embedded:app:0\.9\.0-aio1"\)/);
  assert.doesNotMatch(gradle, /-> "io\.github\.viren070\.aiostreams\.tivi"/);
  const update = read(kotlin + 'Updater.kt');
  assert.match(update, /BuildConfig\.HYBRID_NIGHTLY -> "android-hybrid"/);
  assert.match(update, /BuildConfig\.HYBRID_NIGHTLY -> "hybrid"/);
  assert.match(update, /== activity\.packageName/);
  assert.doesNotMatch(update, /"android-tivi"/);
  const activity = read(kotlin + 'MainActivity.kt');
  assert.match(activity, /tiviate = BuildConfig\.TIVI_NIGHTLY/);
  assert.match(activity, /if \(!BuildConfig\.TIVI_NIGHTLY [^\n]+ return/);
  assert.match(activity, /setClassName\(this, "app.tiviate.TiviateActivity"\)/);
});

test('production Hybrid builds require the embedded guide and keep the Hybrid publication identity', () => {
  const script = readFileSync(new URL('../../../.github/scripts/hybrid-android.sh', import.meta.url), 'utf8');
  const workflow = readFileSync(new URL('../../../.github/workflows/hybrid-android.yml', import.meta.url), 'utf8');
  assert.match(script, /^feed=android-hybrid$/m);
  assert.match(script, /^package=io\.github\.viren070\.aiostreams\.hybrid$/m);
  assert.match(script, /\[\[ -d "\$guide_repo" \]\] \|\| die/);
  assert.match(script, /-Paiostreams\.tiviRepo=\$guide_repo/);
  assert.match(workflow, /python3 packages\/android\/tivi\/prepare\.py "\$GITHUB_WORKSPACE\/guide"/);
  assert.match(workflow, /:core:publish :app:publish/);
});
