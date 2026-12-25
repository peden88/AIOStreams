import { settingsStore } from '../index.js';
import { SettingsRepository } from '../db/repositories/settings.js';
import { mock, before } from 'node:test';
before(async () => {
  mock.method(SettingsRepository, 'getAll', async () => []);
  mock.method(SettingsRepository, 'getVersion', async () => 0);
  await settingsStore.initialise();
});
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AIOStreams } from '../main/index.js';
import { getCatalogPage } from './library.js';

for (const merged of [true, false]) {
  test(
    merged
      ? 'merged pages wait for cursors'
      : 'independent pages remain concurrent',
    async () => {
      const catalog = {
        id: merged ? 'aiostreams.merged.a' : 'external.a',
        type: 'movie',
        name: 'A',
        extra: [{ name: 'skip' }],
      };
      const cursors = new Set([0]);
      let active = 0,
        peak = 0;
      const engine = {
        getUserData: () => ({ uuid: 'test' }),
        getCatalog: async (_: string, id: string, extras?: string) => {
          const skip = Number(new URLSearchParams(extras).get('skip'));
          if (merged && !cursors.has(skip)) return { data: [] };
          peak = Math.max(++active, peak);
          await new Promise((resolve) => setTimeout(resolve, 2));
          active--;
          cursors.add(skip + 20);
          return {
            data: Array.from({ length: 20 }, (_, i) => ({
              id: String(skip + i),
              type: 'movie',
            })),
          };
        },
      } as unknown as AIOStreams;
      for (const [startIndex, limit] of [
        [0, 20],
        [20, 60],
        [80, 60],
      ]) {
        const page = await getCatalogPage(engine, catalog, {
          startIndex,
          limit,
        });
        assert.deepEqual(
          page.items.map((x) => x.id),
          Array.from({ length: limit }, (_, i) => String(startIndex + i))
        );
        assert.ok(page.hasMore);
      }
      assert.equal(peak > 1, !merged);
    }
  );
}
