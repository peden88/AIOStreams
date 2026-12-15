import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { nativeHomeEligible, canResumeNativeHome, shouldWarmNativeSnapshot } from '../src/lib/performance/hybrid-policy.ts';

test('Hybrid never opens native Home over playback, unsupported devices or a failed renderer', () => {
  assert.equal(nativeHomeEligible(true,true,false,false),true);
  assert.equal(nativeHomeEligible(false,true,false,false),false);
  assert.equal(nativeHomeEligible(true,false,false,false),false);
  assert.equal(nativeHomeEligible(true,true,true,false),false);
  assert.equal(nativeHomeEligible(true,true,false,true),false);
});

test('Hybrid waits for IPTV, the hidden WebView and overlays before resuming Home', () => {
  assert.equal(canResumeNativeHome(false,false,false),true);
  assert.equal(canResumeNativeHome(true,false,false),false);
  assert.equal(canResumeNativeHome(false,true,false),false);
  assert.equal(canResumeNativeHome(false,false,true),false);
});

test('Hybrid warms cold rows once and never speculatively replaces expanded rows', () => {
  const state = {fetching:false,pages:0,updatedAt:10,invalidated:false,refreshAt:0};
  assert.equal(shouldWarmNativeSnapshot(state),true);
  assert.equal(shouldWarmNativeSnapshot({...state,pages:1}),false);
  assert.equal(shouldWarmNativeSnapshot({...state,pages:1,refreshAt:11}),true);
  assert.equal(shouldWarmNativeSnapshot({...state,pages:1,invalidated:true}),true);
  assert.equal(shouldWarmNativeSnapshot({...state,pages:2,refreshAt:11}),false);
  assert.equal(shouldWarmNativeSnapshot({...state,fetching:true}),false);
});

test('native movement, lifecycle and row ownership are connected to the shared scheduler', () => {
  const web = (file:string) => readFileSync(new URL('../src/' + file,import.meta.url),'utf8');
  const android = (file:string) => readFileSync(new URL('../../android/app/src/main/kotlin/io/github/viren070/aiostreams/' + file,import.meta.url),'utf8');
  const home = android('HybridHome.kt');
  assert.match(home, /event\(request, "motion", row, ""\)/);
  assert.match(home, /fun step\(delta: Int\) \{\s*noteMotion\(\)/);
  assert.match(home, /fun move\(delta: Int\) \{\s*noteMotion\(\)/);
  assert.match(home, /mode == "home" && !isDetail\) lastShelf = ids\[row\]/);
  assert.match(home, /adapter\.notifyItemRangeInserted/);
  assert.match(home, /holder\.tile\.releaseArtwork\(\)/);
  assert.match(home, /if \(disposed\) return/);
  assert.match(android('MainActivity.kt'), /put\("type", "tiviate-state"\); put\("open", true\)/);
  assert.match(web('app/home/native-home.tsx'), /m\.action === 'motion'.*noteHomeMotion\(\)/);
  assert.match(web('lib/performance/use-snapshot.ts'), /subscribeNativeHomeMotion\(\(\) => reset\(\)\)/);
  assert.match(web('app/home/native-home.tsx'), /pages: 1, retry: false/);
  assert.match(web('app/home/page.tsx'), /if \(handoff \|\| guideOpen\) return null/);
});
