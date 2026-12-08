import assert from 'node:assert/strict';
import test from 'node:test';
import { forgetRowMove, nearRetainedCard, rowOrderChanged, homeRowSnapDelta } from '../src/lib/input/row-navigation.ts';

const title = (id: string) => ({ id });

test('returning to a reordered Continue Watching row forgets the old reverse neighbour', () => {
  const a = title('a'), b = title('b'), c = title('c'), d = title('d');
  const before = [a, b, c, d];
  const after = [c, a, b, d];
  const move = { from: b, to: c, dir: 'right' as const };
  assert.equal(rowOrderChanged(before, after), true);
  assert.equal(forgetRowMove(move, el => after.includes(el)), null);
  // The focused node is still C; its new right neighbour is A, not D or B.
  assert.equal(after[after.indexOf(c) + 1], a);
  assert.equal(after[after.indexOf(c) - 1], undefined);
});

test('reorder invalidates moves into or out of that row, but not unrelated rows', () => {
  const a = title('a'), b = title('b'), x = title('x'), y = title('y');
  const contains = (el: typeof a) => [a, b].includes(el);
  assert.equal(forgetRowMove({from: x, to: a, dir: 'down'}, contains), null);
  assert.equal(forgetRowMove({from: a, to: x, dir: 'up'}, contains), null);
  const unrelated = { from: x, to: y, dir: 'right' as const };
  assert.equal(forgetRowMove(unrelated, contains), unrelated);
  assert.equal(forgetRowMove(null, contains), null);
});

test('reorder detection uses stable keys, not metadata or re-created child objects', () => {
  assert.equal(rowOrderChanged(['a','b','c'], ['a','b','c']), false);
  assert.equal(rowOrderChanged(['a','b','c'], ['a','c','b']), true);
  assert.equal(rowOrderChanged(['a','b','c'], ['a','b']), true);
  assert.equal(rowOrderChanged(['a','b'], ['a','b','c']), true);
  assert.equal(rowOrderChanged([], []), false);
});

test('a retained card moving across a windowed row keeps neighbouring cards mounted', () => {
  // Previously drawn window is deep in the row; C has just moved to index 0.
  const drawn = (i: number) => i >= 32 && i < 60;
  const visible = (i: number) => drawn(i) || nearRetainedCard(i, 0, 12);
  assert.equal(visible(0), true);
  assert.equal(visible(1), true);
  assert.equal(visible(12), true);
  assert.equal(visible(13), false);
  assert.equal(visible(40), true);
  assert.equal(nearRetainedCard(0, -1, 12), false);
  assert.equal(nearRetainedCard(59, 58, 12), true);
});

test('shared home title address follows a premiere into Continue Watching, ignoring hidden pages', async () => {
  const { findHomeWatchCard } = await import('../src/lib/input/row-navigation.ts');
  const card = (address: string, hidden: boolean) => ({
    getAttribute: (key: string) => key === 'data-href' ? address : null,
    closest: (selector: string) => selector === '[inert]' && hidden ? {} : null,
  });
  const hidden = card('continue:series:demo', true);
  const other = card('continue:series:other', false);
  const visible = card('continue:series:demo', false);
  const before = Object.getOwnPropertyDescriptor(globalThis, 'document');
  try {
    Object.defineProperty(globalThis, 'document', { configurable:true, value: {
      querySelectorAll: (selector: string) => {
        assert.equal(selector, '[data-row="resume"] [data-href], [data-row="premieres"] [data-href]');
        return [hidden,other,visible];
      },
    }});
    assert.equal(findHomeWatchCard('continue:series:demo'),visible);
    assert.equal(findHomeWatchCard('continue:series:absent'),null);
    assert.equal(findHomeWatchCard('unrelated'),null);
  } finally {
    if (before) Object.defineProperty(globalThis, 'document', before);
    else Reflect.deleteProperty(globalThis, 'document');
  }
});

test('single-row Home snaps a whole shelf to the viewport, including an ongoing glide', () => {
  assert.equal(homeRowSnapDelta(396, 396, 0), 0);
  assert.equal(homeRowSnapDelta(720, 396, 0), 324);
  assert.equal(homeRowSnapDelta(72, 396, 0), -324);
  assert.equal(homeRowSnapDelta(556, 396, -160), 0);
  assert.equal(homeRowSnapDelta(880, 396, -160), 324);
});
