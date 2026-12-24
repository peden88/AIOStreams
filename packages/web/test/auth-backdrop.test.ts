import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import ts from 'typescript';

const source = (path: string) => readFileSync(new URL('../src/' + path, import.meta.url), 'utf8');

function harness(platform = 'android', active = true) {
  const attrs = new Set<string>();
  const messages: { type: string; shown: boolean }[] = [];
  const exports: Record<string, any> = {};
  const code = ts.transpileModule(source('lib/hosts/shell/auth-backdrop.ts'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  runInNewContext(code, {
    exports,
    require: () => ({
      appBridge: () => platform ? { platform, send: (msg: any) => messages.push(msg) } : undefined,
      appRenderer: () => ({ active }),
    }),
    document: { documentElement: {
      setAttribute: (name: string) => attrs.add(name),
      removeAttribute: (name: string) => attrs.delete(name),
    } },
  });
  return { mount: exports.mountAuthBackdrop, attrs, messages };
}

test('native auth backdrop covers overlapping server and sign-in screens until the final exit', () => {
  const { mount, attrs, messages } = harness();
  const first = mount();
  assert(attrs.has('data-auth-screen'));
  assert.equal(messages.length, 1);
  assert.equal(messages[0].shown, true);
  const second = mount();
  first();
  first(); // React teardown must not decrement ownership twice.
  assert(attrs.has('data-auth-screen'));
  assert.equal(messages.length, 1);
  second();
  assert(!attrs.has('data-auth-screen'));
  assert.deepEqual(messages.map(x => x.shown), [true, false]);
  mount()();
  assert.deepEqual(messages.map(x => x.shown), [true, false, true, false]);
  assert(messages.every(x => x.type === 'auth-backdrop'));
});

test('WebView, browser and other native hosts are unaffected', () => {
  for (const [platform, active] of [['android', false], ['ios', true], ['', false]] as const) {
    const { mount, attrs, messages } = harness(platform, active);
    assert.equal(mount(), undefined);
    assert.equal(attrs.size, 0);
    assert.equal(messages.length, 0);
  }
});

test('shared auth Screen owns the root and native backing guards, without filling video holes', () => {
  assert.match(source('app/sign-in/page.tsx'), /React\.useLayoutEffect\(mountAuthBackdrop, \[\]\)/);
  assert.match(source('app/servers/page.tsx'), /<Screen name="servers"/);
  assert.match(source('styles.css'), /html\.see-through\[data-host='android-app'\]\[data-auth-screen\]:not\(\.playing\):not\(\[data-video-hole\]\)\s*\{\s*background-color: var\(--background\) !important/);
  const activity = readFileSync(new URL('../../android/app/src/main/kotlin/io/github/viren070/aiostreams/MainActivity.kt', import.meta.url), 'utf8');
  assert.match(activity, /authBackdrop = View\(this\)\.apply \{\s*setBackgroundColor\(Color.BLACK\)\s*visibility = View.INVISIBLE/);
  assert.match(activity, /addView\(playback.stage, MATCH_PARENT, MATCH_PARENT\)\s*addView\(authBackdrop, MATCH_PARENT, MATCH_PARENT\)\s*addView\(page.view, MATCH_PARENT, MATCH_PARENT\)/);
  assert.match(activity, /"auth-backdrop" -> runOnUiThread \{\s*if \(page is RendererPage && !pageGone\) \{\s*authBackdrop.visibility = if \(message\["shown"\]\?\.jsonPrimitive\?\.booleanOrNull == true\) View.VISIBLE else View.INVISIBLE/);
});
