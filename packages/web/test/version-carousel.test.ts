import assert from 'node:assert/strict';
import test from 'node:test';
import { classicVersionRowTarget } from '../src/features/versions/carousel-focus.ts';
import { versionCarouselStart, versionCarouselIndex, versionCarouselStep } from '../src/lib/performance/version-carousel.ts';

test('version carousel shows two complete cards and scrolls only past the visible pair', () => {
  assert.equal(versionCarouselStart(8, 0), 0);
  assert.equal(versionCarouselStart(8, 1, 0), 0);
  assert.equal(versionCarouselStart(8, 2, 0), 1);
  assert.equal(versionCarouselStart(8, 7, 5), 6);
  assert.equal(versionCarouselStart(8, 5, 6), 5);
  assert.equal(versionCarouselStart(1, 0, 6), 0);
  assert.equal(versionCarouselStart(0, 0, 6), 0);
  for (let count = 2; count < 60; count++) for (let selected = 0; selected < count; selected++) {
    for (const previous of [undefined, 0, count - 2, selected]) {
      const start = versionCarouselStart(count, selected, previous);
      assert.ok(start >= 0 && start + 1 < count);
      assert.ok(selected >= start && selected <= start + 1);
    }
  }
});

test('version selection starts at the playing source, preserves identity through refresh, and clamps at the ends', () => {
  const sources = ['a', 'b', 'c', 'd'].map(Id => ({ Id }));
  assert.equal(versionCarouselIndex(sources, undefined, 'c'), 2);
  assert.equal(versionCarouselIndex(sources, 'b', 'c'), 1);
  assert.equal(versionCarouselIndex(sources.slice(2), 'b', 'c', 3), 1);
  assert.equal(versionCarouselIndex([], 'b', 'c'), 0);
  assert.equal(versionCarouselStep(4, 0, -1), 0);
  assert.equal(versionCarouselStep(4, 3, 1), 3);
  assert.equal(versionCarouselStep(4, 1, 1), 2);
  assert.equal(versionCarouselStep(0, 0, 1), 0);
});

test('the player carousel connects all four navigation directions and includes the drawer close button in its toolbar', async () => {
  const { readFile } = await import('node:fs/promises');
  const read = (name: string) => readFile(new URL(`../src/features/versions/${name}`, import.meta.url), 'utf8');
  const [list, picker, focus] = await Promise.all(['version-list.tsx', 'version-picker.tsx', 'carousel-focus.ts'].map(read));
  assert.match(list, /data-version-carousel-toolbar=\{carousel \|\| undefined\}/);
  assert.match(picker, /closeButton=\{carouselSheet \? <CloseButton data-version-carousel-close/);
  assert.match(focus, /const control = `\$\{toolbar\} button, \[data-version-carousel-close\]`/);
  for (const direction of ['up', 'down', 'left', 'right']) {
    assert.ok(list.includes(`useAction('nav.${direction}', () => moveFocus('${direction}')`));
  }
});

test('classic version navigation crosses the filter boundary with or without resume controls', () => {
  const header = ['details', 'refresh', 'close'];
  const filters = ['all', '4k'];
  const resume = ['resume', 'restart'];
  const versions = ['first'];
  const choose = (row: string[]) => row[0] ?? null;
  const move = (rows: string[][], from: string, direction: 'up' | 'down') =>
    classicVersionRowTarget(rows, from, direction, choose);
  assert.equal(move([header, filters, versions], '4k', 'up'), 'details');
  assert.equal(move([header, ['all'], versions], 'all', 'up'), 'details');
  assert.equal(move([['close'], ['all'], versions], 'all', 'up'), 'close');
  assert.equal(move([header, [], versions], 'first', 'up'), 'details');
  assert.equal(move([header, resume, filters, versions], '4k', 'up'), 'resume');
  assert.equal(move([header, resume, filters, versions], 'resume', 'up'), 'details');
  assert.equal(move([header, filters, resume, versions], '4k', 'down'), 'resume');
  assert.equal(move([header, filters, resume, versions], 'resume', 'up'), 'all');
  assert.equal(move([header, filters, versions], 'close', 'down'), 'all');
  assert.equal(move([header, filters, versions], 'all', 'down'), 'first');
  assert.equal(move([header, filters, []], 'all', 'down'), null);
  assert.equal(move([header, filters, versions], 'second', 'up'), null);
});

test('classic picker is wired only for TV and identifies both close buttons', async () => {
  const { readFile } = await import('node:fs/promises');
  const read = (name: string) => readFile(new URL(`../src/features/versions/${name}`, import.meta.url), 'utf8');
  const [list, picker, focus] = await Promise.all(['version-list.tsx', 'version-picker.tsx', 'carousel-focus.ts'].map(read));
  assert.ok(list.includes('const pickerNav = carousel || tvLayout()'));
  assert.ok(list.includes('carousel ? moveVersionCarouselFocus : moveClassicVersionFocus'));
  assert.equal(picker.match(/data-version-picker-close/g)?.length, 2);
  assert.ok(focus.includes('.filter(available)'));
  assert.ok(focus.includes('!!width && !!height'));
});
