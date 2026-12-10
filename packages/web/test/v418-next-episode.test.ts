import test from 'node:test';
import assert from 'node:assert/strict';
import { continuationDecision, continuationEligible, continuationShowsPicker, episodeAvailability, withAvailabilityDeadline } from '../src/features/player/next-episode-policy.ts';

test('metadata-only and placeholder-only next episodes cannot continue', () => {
  assert.deepEqual(continuationDecision([], 'group', true), { kind: 'unavailable' });
  assert.deepEqual(continuationDecision([{ Id: 'notice', Type: 'Placeholder' }, { Type: 'Default' }], undefined, true), { kind: 'unavailable' });
});
test('a matching binge group wins over the first version', () => {
  const first = { Id: 'first', aiostreams: { bingeGroup: 'other' } };
  const match = { Id: 'match', aiostreams: { bingeGroup: 'group' } };
  assert.deepEqual(continuationDecision([first, match], 'group', true), { kind: 'play', source: match });
});
test('unmatched versions respect the fallback preference', () => {
  const first = { Id: 'first' }, second = { Id: 'second' };
  assert.deepEqual(continuationDecision([first, second], 'group', false), { kind: 'selection-required' });
  assert.deepEqual(continuationDecision([first, second], 'group', true), { kind: 'play', source: first });
  assert.deepEqual(continuationDecision([first], 'group', false), { kind: 'play', source: first });
});
test('availability deadline resolves success and propagates failure', async () => {
  assert.equal(await withAvailabilityDeadline(Promise.resolve(7), 50), 7);
  await assert.rejects(withAvailabilityDeadline(Promise.reject(new Error('network')), 50), /network/);
  await assert.rejects(withAvailabilityDeadline(new Promise(() => {}), 5), /timed out/);
});

test('manual Next can offer valid unmatched versions without enabling unattended fallback', () => {
  const versions = [{ Id: 'one' }, { Id: 'two' }];
  assert.equal(continuationDecision(versions, 'other', false).kind, 'selection-required');
  assert.equal(continuationDecision(versions, 'other', true).kind, 'play');
  assert.equal(continuationDecision([{ Id: 'notice', Type: 'Placeholder' }], 'other', true).kind, 'unavailable');
});

test('future and virtual metadata cannot drive continuation, even with cached sources', () => {
  const now = Date.parse('2026-12-10T12:00:00Z');
  const next = { Id: 'episode', Type: 'Episode', PremiereDate: '2026-12-14T00:00:00Z' };
  const ready = { status: 'success' as const, sources: [{ Id: 'source' }] };
  assert.equal(continuationEligible(next, now), false);
  assert.equal(episodeAvailability(next, ready, now), 'upcoming');
  const offset = { ...next, PremiereDate: '2026-12-10T00:00:00Z' };
  assert.equal(episodeAvailability(offset, ready, now), 'available');
  assert.equal(episodeAvailability({ ...offset, LocationType: 'Virtual' }, ready, now), 'unavailable');
});

test('release availability distinguishes source lookup errors from empty results', () => {
  const item = { Id: 'episode', Type: 'Episode' };
  assert.equal(episodeAvailability(item, { status: 'pending', sources: [] }), 'unverified');
  assert.equal(episodeAvailability(item, { status: 'error', sources: [{ Id: 'old' }] }), 'temporarily-failed');
  assert.equal(episodeAvailability(item, { status: 'success', sources: [{ Id: 'notice', Type: 'Placeholder' }] }), 'awaiting-sources');
  assert.equal(episodeAvailability(null, { status: 'success', sources: [] }), 'unavailable');
});

test('stale Next cannot open an empty picker but manual explicit selection can', () => {
  const empty = continuationDecision([], undefined, false);
  const choices = continuationDecision([{ Id: 'a' }, { Id: 'b' }], undefined, false);
  assert.equal(continuationShowsPicker(empty, false, false), false);
  assert.equal(continuationShowsPicker(empty, false, true), true);
  assert.equal(continuationShowsPicker(choices, false, false), true);
  assert.equal(continuationShowsPicker(choices, true, true), false);
});
