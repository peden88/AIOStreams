import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { orderTitleMenu, titleMenuContext, type TitleMenuContext } from '../src/components/media/item-menu-order.ts';

const separator = { id: 'separator' };
const order = (ids: string[], context: TitleMenuContext) =>
  orderTitleMenu(ids.map(id => ({ id })), context, separator).map(e => e.id);
const pin = ['random-episode', 'release-offset', 'pin-show', 'pinned-play',
  'pinned-version', 'pinned-mark-watched', 'pinned-move-first', 'download-entry',
  'open', 'separator', 'watched', 'favourite'];

test('ready pinned title promotes the episode action, never the series action', () => {
  assert.deepEqual(order(pin, 'pinned'), ['pinned-mark-watched', 'pinned-version',
    'open', 'separator', 'random-episode', 'release-offset', 'pin-show',
    'pinned-play', 'pinned-move-first', 'download-entry', 'watched', 'favourite']);
});
test('unavailable pinned episode promotes only Open', () => {
  assert.deepEqual(order(['random-episode', 'open', 'separator', 'watched'], 'pinned'),
    ['open', 'separator', 'random-episode', 'watched']);
});
test('continue prioritises actual stream selection in both playback modes', () => {
  assert.deepEqual(order(['play', 'choose-version', 'open', 'separator', 'watched', 'remove-resume'], 'continue'),
    ['watched', 'choose-version', 'open', 'separator', 'play', 'remove-resume']);
  assert.deepEqual(order(['play', 'play-now', 'open', 'separator', 'watched'], 'continue'),
    ['watched', 'play', 'open', 'separator', 'play-now']);
});
test('standard movie and series retain availability and all remaining actions', () => {
  assert.deepEqual(order(['play', 'choose-version', 'play-on', 'future-action', 'open', 'separator', 'watched'], 'standard'),
    ['watched', 'play', 'choose-version', 'open', 'separator', 'play-on', 'future-action']);
  assert.deepEqual(order(['random-episode', 'open', 'separator', 'watched', 'favourite'], 'standard'),
    ['watched', 'open', 'separator', 'random-episode', 'favourite']);
  assert.deepEqual(order(['play', 'play-now', 'open', 'separator', 'watched'], 'standard'),
    ['watched', 'play', 'open', 'separator', 'play-now']);
  assert.deepEqual(order(['open', 'separator', 'watched'], 'standard'), ['watched', 'open']);
});
test('disabled mode preserves exact list and action identity', () => {
  const original = pin.map(id => ({ id, run: () => id }));
  assert.equal(orderTitleMenu(original, 'original', { id: 'separator', run: () => '' }), original);
  const ordered = orderTitleMenu(original, 'pinned', { id: 'separator', run: () => '' });
  for (const action of original.filter(e => e.id !== 'separator'))
    assert.equal(ordered.filter(e => e === action).length, 1);
});
test('context only applies to enabled title cards; pin wins and resume works outside Home', () => {
  const common = { enabled: true, cardContext: 'standard' as const, itemType: 'Movie', pinned: false, resumeMs: 0 };
  assert.equal(titleMenuContext(common), 'standard');
  assert.equal(titleMenuContext({ ...common, resumeMs: 1000 }), 'continue');
  assert.equal(titleMenuContext({ ...common, cardContext: 'continue' }), 'continue');
  assert.equal(titleMenuContext({ ...common, pinned: true }), 'pinned');
  assert.equal(titleMenuContext({ ...common, enabled: false }), 'original');
  assert.equal(titleMenuContext({ ...common, cardContext: undefined }), 'original');
  assert.equal(titleMenuContext({ ...common, onPage: true }), 'original');
  assert.equal(titleMenuContext({ ...common, itemType: 'TvChannel' }), 'original');
});
test('ordering is TV gated, device toggle is reversible, pinned revalidation is retained', () => {
  const read = (path: string) => readFileSync(new URL('../src/' + path, import.meta.url), 'utf8');
  assert.match(read('components/media/item-menu.tsx'), /useTvOption\(settings\.performance\.prioritiseTitleMenu\)/);
  assert.match(read('components/media/item-menu.tsx'), /current\.Id !== episode\?\.Id/);
  assert.match(read('lib/settings/index.ts'), /prioritiseTitleMenu: local\(device<boolean>\('aiostreams-tv-prioritise-title-menu', true\)\)/);
  assert.match(read('app/settings/interface.tsx'), /onValueChange=\{setPrioritiseTitleMenu\}/);
  assert.match(read('app/home/page.tsx'), /cardContext=\{id === 'resume' \|\| id === 'next-up'/);
});
