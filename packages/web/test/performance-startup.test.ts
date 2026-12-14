import assert from 'node:assert/strict';
import test from 'node:test';
import { StartupReads, homeStartupKeys, coreHomeQuery, artworkReadRefused } from '../src/lib/performance/startup.ts';

test('startup reads are bounded, single-use, profile-specific and expire', async () => {
  const reads = new StartupReads<string>(100, 3);
  const keys = homeStartupKeys('server-a', 'profile-a').map(key => JSON.stringify(key));
  let calls = 0;
  reads.prime([...keys, 'extra'], async key => { calls++; return key; }, 0);
  assert.equal(calls, 3);
  assert.equal(await reads.take(keys[0], 99), keys[0]);
  assert.equal(reads.take(keys[0], 99), undefined);
  assert.equal(reads.take(JSON.stringify(['jf','server-a','profile-b','resume']), 10), undefined);
  assert.equal(reads.take(keys[1], 100), undefined);
  assert.equal(reads.take('extra', 10), undefined);
  reads.clear();
  assert.equal(reads.take(keys[2], 10), undefined);
});
test('fast persistence excludes extended release keys and large item pages', () => {
  assert.ok(homeStartupKeys('s','u').every(coreHomeQuery));
  assert.equal(coreHomeQuery(['jf','s','u','next-up','release-offsets',[]]), false);
  assert.equal(coreHomeQuery(['jf','s','u','items','library']), false);
});
test('blocked artwork origin recovers after cooldown without banning a readable origin', () => {
  assert.equal(artworkReadRefused(7,0,0,1), false);
  assert.equal(artworkReadRefused(8,0,0,119999), true);
  assert.equal(artworkReadRefused(8,0,0,120000), false);
  assert.equal(artworkReadRefused(8,1,0,1), false);
});

import { initialHomeRead } from '../src/lib/performance/startup.ts';
test('fresh network data does not wait for blocked IndexedDB', async () => {
  assert.equal(await initialHomeRead(new Promise(()=>{}), Promise.resolve('online')), null);
});
test('a saved copy is served during a slow request and after an early failure', async () => {
  assert.equal(await initialHomeRead(Promise.resolve('saved'), new Promise(()=>{})), 'saved');
  const saved = new Promise<string>(resolve=>setImmediate(()=>resolve('offline')));
  assert.equal(await initialHomeRead(saved,Promise.reject(Error('offline'))), 'offline');
});
