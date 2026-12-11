import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {beginPrimaryHandoff,primaryHandoffToken,takePrimaryHandoff,clearPrimaryHandoff} from '../src/features/player/multiscreen-handoff.ts';
const read=(p:string)=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');
test('primary channel transfer is scoped, target-bound, one-shot and expires',()=>{
 const next={scope:'a',target:'new',request:'r',second:{Id:'right',Type:'TvChannel'} as const,rightAudio:true,muted:false,volume:0.5};
 beginPrimaryHandoff(next,100);
 assert.equal(primaryHandoffToken('old',101),undefined);
 assert.equal(primaryHandoffToken('new',101),'r');
 assert.equal(takePrimaryHandoff('b','new',101),undefined);
 assert.equal(takePrimaryHandoff('a','old',101),undefined);
 assert.equal(takePrimaryHandoff('a','new',101)?.second.Id,'right');
 assert.equal(takePrimaryHandoff('a','new',102),undefined);
 beginPrimaryHandoff(next,100);
 assert.equal(primaryHandoffToken('new',60100),undefined);
 beginPrimaryHandoff(next,100);clearPrimaryHandoff('r');assert.equal(primaryHandoffToken('new',101),undefined);
});
test('pane focus is separate from audio selection and holds open a targeted channel picker',()=>{
 const ui=read('web/src/features/player/multiscreen-panes.tsx');
 assert.match(ui,/onClick=\{\(\)=>onAudio\(side==='right'\)\}/);
 assert.match(ui,/onFocus=\{\(\)=>setFocused\(side\)\}/);
 assert.doesNotMatch(ui,/onFocus=[^\n]*onAudio/);
 assert.match(ui,/setPicker\(side\)/);
 const dispatch=read('web/src/lib/input/dispatch.ts');
 assert.match(dispatch,/input === 'ArrowLeft'/);assert.match(dispatch,/input === 'ArrowRight'/);
 assert.match(dispatch,/input === 'ArrowUp' \|\| input === 'ArrowDown'/);
 assert.match(dispatch,/if \(paneRoot && multiscreenInput\(paneRoot, ids, input, repeat\)\) return true;/);
 const controls=read('web/src/features/player/controls.tsx');
 assert.match(controls,/!channels && !multiview/);
 assert.match(controls,/zap: !multiview && channel/);
 assert.match(controls,/return <MultiscreenPanes/);
 assert.doesNotMatch(controls,/t`Left audio`|t`Right audio`/);
});
test('left replacement retains the native secondary surface while ordinary loads still close it',()=>{
 const native=read('android/app/src/main/kotlin/io/github/viren070/aiostreams/Playback.kt');
 const activity=read('android/app/src/main/kotlin/io/github/viren070/aiostreams/MainActivity.kt');
 assert.match(native,/if\(keepRight\)stage.removeViewAt\(0\)/);
 assert.match(native,/if\(!shown&&changingPrimary\)return/);
 assert.match(activity,/!playback.acceptsPrimaryHandoff/);
 assert.match(activity,/multiscreen-adopt-primary/);
 assert.match(read('web/src/lib/hosts/shell/player.ts'),/primaryHandoffToken\(file\?\.item\.Id/);
});

test('primary adoption does not shadow the secondary ref and uses the loaded file identity',()=>{
 const hook=read('web/src/features/player/multiscreen.ts');
 assert.match(hook,/second\.current=transfer\.second/);
 assert.match(hook,/const queuedSecond=takeMultiscreenSecond\(scope,item.Id\)/);
 assert.doesNotMatch(hook,/const second=takeMultiscreenSecond/);
 const shell=read('web/src/lib/hosts/shell/player.ts');
 assert.match(shell,/!external && !append \? primaryHandoffToken\(file\?\.item\.Id \?\? undefined\)/);
 assert.doesNotMatch(shell,/primaryHandoffToken\(played\.item/);
});

test('pane Select is isolated from player actions, and a direction drops a held Select',()=>{
 const s=read('web/src/lib/input/dispatch.ts');
 assert.match(s,/if \(pane\?\.isConnected && document.activeElement === pane\) pane.click\(\)/);
 assert.match(s,/holding.key !== e.key\) \{\s*holding.release\(true\)/);
 assert.match(s,/return overlayOpen\(\) \? null : document.querySelector/);
 const native=read('android/app/src/main/kotlin/io/github/viren070/aiostreams/Playback.kt');
 assert.match(native,/if\(multiscreenOpen\)primaryMuted else it/);
 assert.match(native,/fun pauseMultiscreen\(paused:Boolean\)\{secondary\?\.change/);
 const activity=read('android/app/src/main/kotlin/io/github/viren070/aiostreams/MainActivity.kt');
 assert.match(activity,/reportMute = playback::reportedMute/);
 assert.match(activity,/playback.pauseMultiscreen\(true\);player.change/);
 const hook=read('web/src/features/player/multiscreen.ts');
 assert.match(hook,/if\(player.state.error\)stop\(\)/);
 assert.doesNotMatch(hook,/if\(player.state.error\|\|player.state.paused\)stop/);
 assert.match(hook,/audio.current===right\)return/);
});
