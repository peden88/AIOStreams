import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const sources = [
  'app/settings/performance.tsx',
  'app/settings/page.tsx',
  'app/settings/apps.tsx',
];
const read = (path: string) =>
  readFileSync(new URL('../src/' + path, import.meta.url), 'utf8');

test('static settings labels exist in the English catalog and translation template', () => {
  const english = read('locales/en-GB.po');
  const template = read('locales/messages.pot');
  const missing: string[] = [];
  for (const path of sources) {
    for (const match of read(path).matchAll(/\bt\x60([^\x60]+)\x60|<Trans>([^<]+)<\/Trans>/g)) {
      const message = match[1] ?? match[2];
      if (message.includes('$' + '{') || message.includes('\n') || message.includes('\\')) continue;
      const id = 'msgid ' + JSON.stringify(message) + '\n';
      const start = english.indexOf(id);
      if (start < 0 || !english.slice(start + id.length).startsWith('msgstr "')) {
        missing.push(path + ': English: ' + message);
      } else if (english.slice(start + id.length).startsWith('msgstr ""\n')) {
        missing.push(path + ': empty English translation: ' + message);
      }
      if (!template.includes(id)) missing.push(path + ': template: ' + message);
    }
  }
  assert.deepEqual(missing, []);
});
