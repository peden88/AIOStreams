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

test('night mode is attenuation-only, increasingly suppresses peaks and never adds makeup gain', () => {
  const read = (p: string) => readFileSync(new URL('../../android/' + p, import.meta.url), 'utf8');
  const native = read('exoplayer/src/main/cpp/sound_shaper.c');
  const mpv = read('mpv/src/main/kotlin/io/github/viren070/aiostreams/mpv/SoundFilters.kt');
  assert.match(native, /return powf\(10\.0f, -fmaxf\(over, 0\.0f\) \* \(1\.0f - 1\.0f \/ ratio\) \/ 20\.0f\);/);
  assert.match(native, /detector = fmaxf\(detector, fabsf\(s\[c\]\)\)/);
  assert.match(native, /detector = fmaxf\(detector, fabsf\(o\[k\]\)\)/);
  assert.match(native, /attack = coefficient\(5\.0f, rate\), release = coefficient\(400\.0f, rate\)/);
  const filters = [...mpv.matchAll(/([123]) -> "acompressor=([^"]+)"/g)];
  assert.equal(filters.length, 3);
  const curves = filters.map(([, , args]) => {
    const opts = Object.fromEntries(args.split(':').map(s => s.split('=')));
    assert.equal(opts.mode, 'downward');
    assert.equal(opts.makeup, '1');
    assert.equal(opts.detection, 'peak');
    assert.equal(opts.link, 'maximum');
    assert.equal(opts.attack, '5');
    assert.equal(opts.release, '400');
    assert.equal(opts.knee, '1');
    const threshold = 20 * Math.log10(Number(opts.threshold));
    const ratio = Number(opts.ratio);
    return (inputDb: number) => -Math.max(0, inputDb - threshold) * (1 - 1 / ratio);
  });
  for (const curve of curves) {
    assert.equal(curve(-36) + 0, 0);
    for (let db = -90; db <= 0; db++) assert.ok(curve(db) <= 0);
  }
  for (const db of [-12, -6, -3, 0]) {
    const gains = curves.map(curve => curve(db));
    assert.ok(gains[0] > gains[1] && gains[1] > gains[2]);
    assert.ok(gains[2] < -9);
  }
});
