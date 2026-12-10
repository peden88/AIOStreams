import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeBackup, decodeDocument, emptyDocument, encodeBackup, encodeDocument, mergeDocuments, stamp } from '../src/lib/settings/app-sync-model.ts';

test('independent changes converge and a deterministic tie resolves concurrent edits', () => {
  const a = emptyDocument();
  const b = emptyDocument();
  stamp(a, 'all/trailerVolume', '25', 'device-a');
  stamp(b, 'all/carouselHeight', '35', 'device-b');
  const merged = mergeDocuments(a, b);
  assert.equal(merged.entries['all/trailerVolume'].value, '25');
  assert.equal(merged.entries['all/carouselHeight'].value, '35');
  const x = mergeDocuments(merged, emptyDocument());
  const y = mergeDocuments(merged, emptyDocument());
  stamp(x, 'all/trailerVolume', '50', 'device-a');
  stamp(y, 'all/trailerVolume', '75', 'device-b');
  assert.deepEqual(mergeDocuments(x, y).entries, mergeDocuments(y, x).entries);
  assert.equal(mergeDocuments(x, y).entries['all/trailerVolume'].value, '75');
});
test('lost concurrent whole-document write can be repaired from retained entries', () => {
  const a = emptyDocument();
  const b = emptyDocument();
  stamp(a, 'tv/layout', '"carousel"', 'a');
  stamp(b, 'mobile/layout', '"classic"', 'b');
  assert.deepEqual(mergeDocuments(a, b).entries, mergeDocuments(b, a).entries);
  assert.equal(Object.keys(mergeDocuments(b, a).entries).length, 2);
});
test('device removal survives stale heartbeats and groups remain separate', () => {
  const a = emptyDocument();
  const b = emptyDocument();
  a.devices.a = { name: 'TV', group: 'tv', seen: 100, removed: true };
  b.devices.a = { name: 'TV', group: 'tv', seen: 99 };
  stamp(a, 'tv/layout', '"carousel"', 'a');
  stamp(b, 'all/layout', '"classic"', 'b');
  const merged = mergeDocuments(a, b);
  assert.equal(merged.devices.a.removed, true);
  assert.equal(merged.entries['tv/layout'].value, '"carousel"');
  assert.equal(merged.entries['all/layout'].value, '"classic"');
});
test('large unicode values survive wire and backup round trips', () => {
  const doc = emptyDocument();
  const css = '/* 日本語 — CSS */\n'.repeat(4000);
  stamp(doc, 'all/css', JSON.stringify(css), 'device');
  assert.deepEqual(decodeDocument(encodeDocument(doc)), doc);
  const values = { customCss: JSON.stringify(css), trailerVolume: '25' };
  assert.deepEqual(decodeBackup(encodeBackup(values)), values);
});
test('invalid, unsafe and unsupported documents fail closed', () => {
  assert.throws(() => decodeDocument('{"schema":2,"entries":{},"devices":{}}'));
  assert.throws(() => decodeDocument('{"schema":1,"entries":{"__proto__":{"value":"x","clock":1,"writer":"a"}},"devices":{}}'));
  assert.throws(() => decodeBackup('{"type":"aiostreams-app-settings","schema":2,"values":{}}'));
  assert.throws(() => decodeBackup('{"type":"aiostreams-app-settings","schema":1,"values":{"constructor":"x"}}'));
  assert.throws(() => encodeBackup({ css: 'a'.repeat(500000) }));
});
