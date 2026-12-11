import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p: string) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');

test('stepper moves focus to its own other button when an endpoint disables the focused action', () => {
  const source = read('web/src/features/player/options.tsx');
  assert.match(source, /document\.activeElement === buttons\(\)\?\.\[index\]/);
  assert.match(source, /index === null \|\| \(index === 0 \? less\.onClick : more\.onClick\)/);
  assert.match(source, /buttons\(\)\?\.\[1 - index\]\?\.focus/);
  assert.match(source, /button\(less, <LuMinus \/>, 0\)/);
  assert.match(source, /button\(more, <LuPlus \/>, 1\)/);
});

test('both sound menus edit the effective series override instead of changing masked globals', () => {
  const source = read('web/src/features/player/options.tsx');
  assert.match(source, /const boost = override\?\.dialogueBoost \?\? globalBoost/);
  assert.match(source, /const overall = override\?\.overallBoost \?\? globalOverall/);
  assert.match(source, /const strength = override\?\.nightStrength \?\? globalStrength/);
  assert.match(source, /sound: \{ \.\.\.current, \.\.\.patch \}/);
  assert.equal(source.match(/<SoundControls item=\{item\} \/>/g)?.length, 2);
});

test('decoded stereo gets virtual centre boost on both engines and Exo keeps DSP in its PCM path', () => {
  const base = 'android/exoplayer/src/main/';
  const kt = base + 'kotlin/io/github/viren070/aiostreams/exoplayer/';
  assert.match(read(kt + 'audio/SoundShaper.kt'), /channels == 2 \|\| channels in CENTRED/);
  assert.match(read(base + 'cpp/sound_shaper.c'), /\(s\[0\] \+ s\[1\]\) \* 0\.5f \* \(centre - 1\.0f\)/);
  const mpv = read('android/mpv/src/main/kotlin/io/github/viren070/aiostreams/mpv/SoundFilters.kt');
  assert.match(mpv, /count == 2 && channels in setOf\("stereo", "fl-fr"\)/);
  assert.match(mpv, /stereo\|c0=\$direct\*c0\+\$cross\*c1\|c1=\$cross\*c0\+\$direct\*c1/);
  assert.match(read(kt + 'audio/AudioOutput.kt'), /setEnableFloatOutput\(false\)/);
  assert.match(read(kt + 'ExoEngine.kt'), /requestedTunneling && !soundProcessing/);
});
