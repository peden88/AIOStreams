import { QueryClient } from '@tanstack/react-query';
import test from 'node:test';
import assert from 'node:assert/strict';
import { homePage } from '../src/lib/jellyfin/home-page.ts';
import type { JellyfinClient } from '../src/lib/jellyfin/client.ts';

test('two consumers share a page but never cross users, views or types', async () => {
  let calls = 0;
  const client = { base:'server', get: async () => { calls++; return {Items:[{Id:'m'}]}; } } as unknown as JellyfinClient;
  const cache = new QueryClient();
  try {
    const load = (id='a', view='movies', type='Movie') => homePage(cache, client,id,view,type);
    await Promise.all([load(), load()]);
    await load();
    assert.equal(calls,1);
    await Promise.all([load('b'),load('a','tv'),load('a','movies','Series')]);
    assert.equal(calls,4);
    await cache.invalidateQueries({queryKey:['jf','server','a']});
    await load();
    assert.equal(calls,5);
  } finally { cache.clear(); }
});
