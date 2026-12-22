import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';

const src = new URL('../src/', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, src), 'utf8');

// The Performance build runs the web tests but does not run the main branch's
// Lingui extraction workflow. Catch missing simple menu messages before signing.
function messages(file: string) {
  const ids = new Set<string>();
  for (const block of read('locales/' + file).split(/\n\n+/)) {
    if (/^msgctxt |^#,.*\bfuzzy\b/m.test(block)) continue;
    const id = block.match(/^msgid (".+")$/m)?.[1];
    const translation = block.match(/^msgstr (".+")$/m)?.[1];
    if (id && (file.endsWith('.pot') || translation)) ids.add(JSON.parse(id));
  }
  return ids;
}

test('settings, player and navigation menu literals have source translations and template entries', () => {
  const source = messages('en-GB.po');
  const template = messages('messages.pot');
  const missing = new Set<string>();
  let checked = 0;
  for (const folder of ['app/settings', 'features/player', 'features/versions',
    'components/shell/nav', 'components/media']) {
    const names = readdirSync(new URL(folder + '/', src), { recursive: true });
    for (const name of names) {
      if (!name.endsWith('.tsx') || (folder === 'components/media' && !name.endsWith('menu.tsx'))) continue;
      const path = folder + '/' + name;
      // Leave interpolations, rich text and plural forms to Lingui extraction.
      for (const match of read(path).matchAll(/\bt`([^`$\\\n]+)`|<Trans>([^<>{}\n]+)<\/Trans>/g)) {
        const id = match[1] ?? match[2].trim().replaceAll('&apos;', "'")
          .replaceAll('&quot;', '"').replaceAll('&amp;', '&');
        if (!id) continue;
        checked++;
        if (!source.has(id) || !template.has(id)) missing.add(path + ' — ' + id);
      }
    }
  }
  assert.ok(checked > 100, 'Expected menu text to be scanned');
  assert.deepEqual([...missing], [], 'Run pnpm -F @aiostreams/web i18n:extract and commit the updated catalogs');
});
