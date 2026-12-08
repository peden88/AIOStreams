import test from 'node:test';
import assert from 'node:assert/strict';
import type { MediaStream } from '../src/lib/jellyfin/types.ts';
import { pauseMediaTags, selectedAudioStream } from '../src/lib/performance/pause-media.ts';

const video: MediaStream = { Type: 'Video', Width: 3840, Height: 1608, Codec: 'hevc', VideoRangeType: 'HDR10' };
const audio: MediaStream = { Type: 'Audio', Index: 3, Codec: 'eac3', Channels: 6, ChannelLayout: '5.1' };
const second: MediaStream = { Type: 'Audio', Index: 4, Codec: 'aac', Channels: 2 };
test('pause source tags identify video and the selected audio, not the first audio by default', () => {
  const streams = [video, audio, second];
  assert.deepEqual(pauseMediaTags(streams, [{ id: 'a' }, { id: 'b' }], 'a', false), ['4K', 'HDR10', 'HEVC', 'E-AC-3 5.1']);
  assert.deepEqual(pauseMediaTags(streams, [{ id: 'a' }, { id: 'b' }], 'b', false), ['4K', 'HDR10', 'HEVC', 'AAC 2.0']);
  assert.equal(selectedAudioStream(streams, [], 'server:4'), second);
  assert.equal(selectedAudioStream(streams, [{ id: 'a' }], 'a'), undefined);
});
test('unknown, ambiguous and transcoded media never imply unsupported source details', () => {
  assert.deepEqual(pauseMediaTags([], [], null, false), []);
  assert.deepEqual(pauseMediaTags([video, audio], [{ id: 'a' }], 'a', true), []);
  assert.deepEqual(pauseMediaTags([video, { ...video }, audio], [], null, false), []);
  assert.deepEqual(pauseMediaTags([{ Type: 'Video', Codec: 'h264', VideoRangeType: 'Unknown' }], [], null, false), ['H.264']);
});

test('source tag visibility is independent and omits unavailable metadata', () => {
  const streams = [video, audio];
  const tracks = [{ id: 'a' }];
  const fields = { resolution: true, dynamicRange: true, videoCodec: true, audio: true };
  for (const [field, tag] of [
    ['resolution', '4K'], ['dynamicRange', 'HDR10'], ['videoCodec', 'HEVC'], ['audio', 'E-AC-3 5.1'],
  ] as const) {
    assert.deepEqual(pauseMediaTags(streams, tracks, 'a', false, { ...fields, [field]: false }),
      ['4K', 'HDR10', 'HEVC', 'E-AC-3 5.1'].filter(value => value !== tag));
  }
  assert.deepEqual(pauseMediaTags(streams, tracks, 'a', false, {
    resolution: false, dynamicRange: false, videoCodec: false, audio: false,
  }), []);
  assert.deepEqual(pauseMediaTags(streams, tracks, 'a', true, fields), []);
  assert.deepEqual(pauseMediaTags([{ Type: 'Video', Codec: 'h264' }], [], null, false,
    { ...fields, resolution: true, videoCodec: false }), []);
});
