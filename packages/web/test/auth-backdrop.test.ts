import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const source = (path: string) => readFileSync(new URL('../src/' + path, import.meta.url), 'utf8');

function harness(platform: string, active: boolean) {
  const attributes = new Set<string>();
  const sent: string[] = [];
  const exports: Record<string, any> = {};
  const js = ts.transpileModule(source('lib/hosts/shell/auth-backdrop.ts'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  runInNewContext(js, {
    exports,
    require: () => ({ appBridge: () => ({ platform, send: (msg: unknown) => sent.push(JSON.stringify(msg)) }), appRenderer: () => ({ active }) }),
    document: { documentElement: { setAttribute: (name: string) => attributes.add(name), removeAttribute: (name: string) => attributes.delete(name) } },
  });
  return { sent, attributes, mount: exports.mountAuthBackdrop as () => (() => void) | undefined };
}

test('native Android auth backdrop is mounted only while authentication screens exist', () => {
  const { sent, attributes, mount } = harness('android', true);
  const first = mount()!;
  const second = mount()!;
  assert(attributes.has('data-auth-screen'));
  assert.deepEqual(sent, ['{"type":"auth-backdrop","shown":true}']);
  first(); first();
  assert(attributes.has('data-auth-screen'));
  second(); second();
  assert(!attributes.has('data-auth-screen'));
  assert.deepEqual(sent, ['{"type":"auth-backdrop","shown":true}', '{"type":"auth-backdrop","shown":false}']);
  mount()!();
  assert.equal(sent.length, 4);
});

test('WebView and other platforms keep the existing background path', () => {
  for (const [platform, active] of [['android', false], ['desktop', true]] as const) {
    const { sent, attributes, mount } = harness(platform, active);
    assert.equal(mount(), undefined);
    assert.equal(sent.length, 0);
    assert.equal(attributes.size, 0);
  }
});

test('auth screens wire the backing above video, and normal playback stays transparent', () => {
  const auth = source('app/sign-in/page.tsx');
  const css = source('styles.css');
  const activity = readFileSync(new URL('../../android/app/src/main/kotlin/io/github/viren070/aiostreams/MainActivity.kt', import.meta.url), 'utf8');
  assert.match(auth, /React\.useLayoutEffect\(mountAuthBackdrop, \[\]\)/);
  assert.match(css, /html\.see-through\[data-host='android-app'\]\[data-auth-screen\]:not\(\.playing\):not\(\[data-video-hole\]\)\s*\{\s*background-color: var\(--background\) !important;/);
  assert.match(activity, /authBackdrop = View\(this\)\.apply \{[^]*?visibility = View\.INVISIBLE/);
  assert.match(activity, /addView\(playback\.stage, MATCH_PARENT, MATCH_PARENT\)\s*addView\(authBackdrop, MATCH_PARENT, MATCH_PARENT\)\s*addView\(page\.view, MATCH_PARENT, MATCH_PARENT\)/);
  assert.match(activity, /"auth-backdrop" -> runOnUiThread \{\s*if \(page is RendererPage && !pageGone\)/);
});
