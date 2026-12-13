import assert from 'node:assert/strict';
import test from 'node:test';
import { BackgroundQueue } from '../src/lib/performance/queue.ts';
import { ScrollDirection, readOnce } from '../src/lib/performance/viewport.ts';
import { profileData } from '../src/lib/settings/profile-data.ts';
import { readPinnedShows } from '../src/lib/jellyfin/pinned-shows.ts';
import { titleTarget, episodeWindow, prepareSeason } from '../src/lib/jellyfin/title-ready.ts';
import { addressOf } from '../src/lib/input/row-navigation.ts';
import { observeArtworkSize } from '../src/lib/artwork/observe-size.ts';

test('Home scrollers reverse independently and a horizontal step preserves vertical direction', () => {
  const page = new ScrollDirection();
  const hero = new ScrollDirection();
  assert.equal(page.read(0), false);
  assert.equal(hero.read(200), false);
  assert.equal(hero.read(500), false);
  assert.equal(hero.read(300), true);
  assert.equal(hero.read(300), true);
  assert.equal(page.read(0), false);
  assert.equal(hero.read(450), false);
});

test('three row windows share layout within one pass, including hidden targets', () => {
  let reads = 0;
  const pass = () => readOnce((key: number) => { reads++; return key === 0 ? null : key * 3; });
  const measure = pass();
  for (let i = 0; i < 3; i++) {
    for (let id = 0; id < 100; id++) assert.equal(measure(id), id === 0 ? null : id * 3);
  }
  assert.equal(reads, 100);
  pass()(1);
  assert.equal(reads, 101);
});

test('TV and browser cards share an address without matching by title text', () => {
  const link = (props: Record<string, string>) => ({ getAttribute: (key: string) => props[key] ?? null }) as Element;
  assert.equal(addressOf(link({ 'data-href': '#/item/x' })), '#/item/x');
  assert.equal(addressOf(link({ href: '#/item/y' })), '#/item/y');
  assert.equal(addressOf(link({})), null);
});

test('one snapshot and sync delivery serve 100 cards, remount and switch profile safely', () => {
  const events = new EventTarget();
  let reads = 0;
  let changed = 0;
  let renders = 0;
  const saved = new Map([['a', 'one'], ['b', 'two']]);
  const profiles = profileData(readPinnedShows, events, key => {
    reads++;
    return [{ Id: saved.get(key), Type: 'Series' }];
  });
  const sync = (key: string) => events.dispatchEvent(new CustomEvent('aiostreams-app-sync-profile-data', { detail: key }));
  const detach = Array.from({ length: 100 }, () => {
    const store = profiles('a', () => changed++);
    assert.equal(store.get()[0]?.Id, 'one');
    return store.subscribe(() => renders++);
  });
  assert.equal(reads, 1);
  sync('b');
  assert.equal(reads, 1);
  saved.set('a', 'new');
  sync('a');
  assert.equal(reads, 2);
  assert.equal(changed, 1);
  assert.equal(renders, 100);
  sync('a');
  assert.equal(changed, 1);
  assert.equal(renders, 100);
  assert.equal(profiles('b').get()[0]?.Id, 'two');
  detach.forEach(stop => stop());
  saved.set('a', 'restored');
  sync('a');
  assert.equal(changed, 1);
  assert.equal(profiles('a').get()[0]?.Id, 'restored');
});

test('artwork shares an observer, detaches old targets and ignores late deliveries', () => {
  const previous = globalThis.ResizeObserver;
  const elements = new Set<Element>();
  let batches = 0;
  let updates = 0;
  let deliver!: (entries: ResizeObserverEntry[]) => void;
  globalThis.ResizeObserver = class {
    constructor(callback: ResizeObserverCallback) {
      batches++;
      deliver = entries => callback(entries, this);
    }
    observe(el: Element) { elements.add(el); }
    unobserve(el: Element) { elements.delete(el); }
    disconnect() { elements.clear(); }
  };
  try {
    const cards = Array.from({length: 100}, () => ({} as Element));
    const detach = cards.map(el => observeArtworkSize(el, () => updates++));
    const entries = cards.map(target => ({ target } as ResizeObserverEntry));
    assert.equal(batches, 1);
    assert.equal(elements.size, 100);
    detach[0]();
    deliver(entries);
    assert.equal(updates, 99);
    detach.forEach(stop => stop());
    assert.equal(elements.size, 0);
    deliver(entries);
    assert.equal(updates, 99);
  } finally { globalThis.ResizeObserver = previous; }
});

test('title metadata uses the show identity and never a channel or orphan episode', () => {
  assert.deepEqual(titleTarget({Type:'Episode', Id:'e8', SeriesId:'s', SeasonId:'s3'}),
    { id:'s', show:true, season:'s3', episode:'e8' });
  assert.equal(titleTarget({Type:'Movie', Id:'movie'})?.show, false);
  assert.equal(titleTarget({Type:'Series', Id:'s'})?.show, true);
  assert.equal(titleTarget({Type:'TvChannel', Id:'channel'}), undefined);
  assert.equal(titleTarget({Type:'Episode', Id:'orphan'}), undefined);
});

test('an explicit season starts immediately, while an unknown one waits and respects cancellation', async () => {
  let unblock!: (id: string) => void;
  const list = new Promise<string>(resolve => { unblock = resolve; });
  const calls: string[] = [];
  const load = async (id: string) => { calls.push(id); };
  const signal = new AbortController().signal;
  const stale = new AbortController();
  const directed = prepareSeason('s3', () => list, load, signal);
  const inferred = prepareSeason(undefined, () => list, load, signal);
  const obsolete = prepareSeason(undefined, () => list, load, stale.signal);
  assert.deepEqual(calls, ['s3']);
  stale.abort();
  unblock('s1');
  await Promise.all([directed, inferred, obsolete]);
  assert.deepEqual(calls, ['s3', 's1']);
  await prepareSeason(undefined, async () => undefined, load, signal);
  assert.equal(calls.length, 2);
});

test('episode thumbnail lookahead follows the selected or resumed episode and stays bounded', () => {
  const items = Array.from({length: 1000}, (_, i) => ({ Id: 'e' + i }));
  const resume = () => 780;
  assert.equal(episodeWindow(items, 'e620', resume)[0].Id, 'e620');
  assert.equal(episodeWindow(items, 'missing', resume)[0].Id, 'e780');
  const end = episodeWindow(items, 'e999', resume);
  assert.equal(end.length, 6);
  assert.equal(end.at(-1)?.Id, 'e999');
  assert.deepEqual(episodeWindow([], undefined, resume), []);
});

test('queue promotions preserve FIFO, share owners and release the artwork slot on failure', async () => {
  let limit = 0;
  const q = new BackgroundQueue(() => limit, 4);
  const active = new AbortController();
  const stale = new AbortController();
  const started: string[] = [];
  const add = (key: string, priority: number, owner = active) =>
    q.enqueue(key, priority, owner.signal, async () => {
      started.push(key);
      if (key === 'art:1') throw Error('offline');
    });
  const first = add('art:1', 4);
  const second = add('art:2', 4);
  const promoted = add('picked', 5);
  const other = add('peer', 1);
  assert.equal(add('picked', 1), promoted);
  assert.equal(add('art:2', 0, stale), second);
  stale.abort();
  await add('discarded', 5);
  assert.equal(q.stats().discarded, 1);
  limit = 2;
  q.refresh();
  await Promise.all([first, second, promoted, other]);
  assert.deepEqual(started, ['picked', 'peer', 'art:1', 'art:2']);
  assert.deepEqual(q.stats(), { pending:0, running:0, completed:4, discarded:1 });
});
