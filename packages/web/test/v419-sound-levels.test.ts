import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { nightStrength, audioBoost, NIGHT_STRENGTHS } from '../src/lib/playback/sound-levels.ts';
test('legacy night mode preserves high and off until an explicit level is selected',()=>{
  assert.equal(nightStrength(-1,true),3);
  assert.equal(nightStrength(-1,false),0);
  for(const n of NIGHT_STRENGTHS) for(const legacy of [true,false]) assert.equal(nightStrength(n,legacy),n);
  assert.equal(nightStrength(NaN,true),3);
});
test('overall boost is bounded independently of compression',()=>{
  for(const n of [0,3,6,9,12]) assert.equal(audioBoost(n),n);
  for(const n of [-1,13,NaN,Infinity]) assert.equal(audioBoost(n),0);
});
test('native processing uses independent gain and three compression curves',()=>{
  const read=(p:string)=>readFileSync(new URL('../../android/'+p,import.meta.url),'utf8');
  const native=read('exoplayer/src/main/cpp/sound_shaper.c');
  const mpv=read('mpv/src/main/kotlin/io/github/viren070/aiostreams/mpv/SoundFilters.kt');
  const shaper=read('exoplayer/src/main/kotlin/io/github/viren070/aiostreams/exoplayer/audio/SoundShaper.kt');
  assert.match(native,/jint night/);
  assert.match(native,/night == 1 \? -15\.0f : night == 2 \? -20\.0f : -24\.0f/);
  assert.match(shaper,/levels\.gain \* levels\.overallGain/);
  assert.match(mpv,/compressor\(sound\.nightStrength\)/);
  assert.match(mpv,/volume=\$\{it\}dB/);
  assert.match(mpv,/filters \+ LIMITER/);
});
