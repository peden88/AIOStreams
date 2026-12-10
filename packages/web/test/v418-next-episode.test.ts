import test from 'node:test';
import assert from 'node:assert/strict';
import { continuationDecision, withAvailabilityDeadline } from '../src/features/player/next-episode-policy.ts';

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
