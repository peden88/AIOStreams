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
 assert.doesNotMatch(ui,/onFocus=/);
 assert.match(ui,/setPicker\(side\)/);
 assert.match(ui,/onAction\('nav.left'/);assert.match(ui,/onAction\('nav.right'/);
 assert.match(ui,/onAction\('nav.up',consume\)/);assert.match(ui,/onAction\('nav.down',consume\)/);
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
