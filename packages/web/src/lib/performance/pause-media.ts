import type { MediaStream } from '../jellyfin/types';
import type { Track } from '../playback/controller';
import type { PauseScreenOptions } from './visual-polish';

/** Only use a selected audio stream if its identity is known: never guess
 * from the language alone when multiple tracks share that language. */
export function selectedAudioStream(
  streams: readonly MediaStream[],
  tracks: readonly Pick<Track, 'id'>[],
  selected: string | null
): MediaStream | undefined {
  if (!selected) return undefined;
  const audio = streams.filter(s => s.Type === 'Audio' && !s.IsExternal);
  const server = /^server:(\d+)$/.exec(selected);
  if (server) return audio.find(s => s.Index === Number(server[1]));
  const index = tracks.findIndex(track => track.id === selected);
  return index >= 0 && tracks.length === audio.length ? audio[index] : undefined;
}

/* eslint-disable lingui/no-unlocalized-strings -- standardized media format names */
const CODECS: Record<string, string> = {
  h264: 'H.264', avc: 'H.264', hevc: 'HEVC', h265: 'HEVC',
  av1: 'AV1', vp9: 'VP9', vp8: 'VP8', mpeg2video: 'MPEG-2',
  mpeg4: 'MPEG-4', vc1: 'VC-1',
  aac: 'AAC', ac3: 'AC-3', eac3: 'E-AC-3', dts: 'DTS',
  truehd: 'TrueHD', flac: 'FLAC', opus: 'Opus', mp3: 'MP3',
};
const RANGES: Record<string, string> = {
  SDR: 'SDR', HDR10: 'HDR10', HDR10Plus: 'HDR10+', HLG: 'HLG',
  DOVI: 'Dolby Vision', DOVIWithHDR10: 'Dolby Vision / HDR10',
  DOVIWithHLG: 'Dolby Vision / HLG', DOVIWithSDR: 'Dolby Vision / SDR',
  DOVIWithEL: 'Dolby Vision', DOVIWithHDR10Plus: 'Dolby Vision / HDR10+',
  DOVIWithELHDR10Plus: 'Dolby Vision / HDR10+',
};
const codec = (stream?: MediaStream) => CODECS[stream?.Codec?.toLowerCase() ?? ''];
function resolution(video?: MediaStream): string | undefined {
  const width = video?.Width, height = video?.Height;
  if (width && width > 0 && height && height > 0) {
    if (width >= 3800 && width <= 4096 && height <= 2160) return '4K';
    if (height === 1080 && video?.IsInterlaced === false) return '1080p';
    if (height === 720 && video?.IsInterlaced === false) return '720p';
    return `${width} × ${height}`;
  }
  return height && height > 0 && video?.IsInterlaced === false ? `${height}p` : undefined;
}
function audioLayout(audio?: MediaStream): string | undefined {
  const layout = audio?.ChannelLayout?.trim();
  if (layout && /^\d+\.\d+(?:\.\d+)?$/.test(layout)) return layout;
  if (layout === 'stereo' || audio?.Channels === 2) return '2.0';
  if (layout === 'mono' || audio?.Channels === 1) return '1.0';
  return undefined;
}

/** Source metadata, not an assertion about display output or AVR decoding.
 * A transcoded stream has different media and must not reuse original tags. */
export function pauseMediaTags(
  streams: readonly MediaStream[],
  tracks: readonly Pick<Track, 'id'>[],
  selectedAudio: string | null,
  transcoded: boolean,
  fields?: Pick<PauseScreenOptions, 'resolution' | 'dynamicRange' | 'videoCodec' | 'audio'>
): string[] {
  if (transcoded) return [];
  const videos = streams.filter(s => s.Type === 'Video');
  const video = videos.length === 1 ? videos[0] : undefined;
  const audio = fields?.audio === false ? undefined : selectedAudioStream(streams, tracks, selectedAudio);
  const audioTag = [codec(audio), audioLayout(audio)].filter(Boolean).join(' ');
  return [
    fields?.resolution !== false && resolution(video),
    fields?.dynamicRange !== false && video && RANGES[video.VideoRangeType ?? ''],
    fields?.videoCodec !== false && codec(video),
    audioTag,
  ]
    .filter((tag): tag is string => !!tag);
}
/* eslint-enable lingui/no-unlocalized-strings */
