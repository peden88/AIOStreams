import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {multiscreenAttempts,usableSecondarySource} from '../src/features/player/multiscreen-policy.ts';
import type {SourceInfo} from '../src/lib/jellyfin/types';
const read=(p:string)=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');
test('channel sources need not have an infinite stream flag in their listing',()=>{
 assert.ok(usableSecondarySource({Id:'a'} as SourceInfo));
 assert.ok(!usableSecondarySource({Id:'a',Type:'Placeholder'} as SourceInfo));
 assert.ok(!usableSecondarySource({Id:'a',aiostreams:{ytId:'x'}} as SourceInfo));
 assert.ok(!usableSecondarySource({} as SourceInfo));
});
test('second decoder retry keeps the original URL and headers and is bounded',()=>{
 const a={url:'https://example.test/a',headers:{Referer:'https://example.test'}},b={url:'https://example.test/b',headers:undefined};
 assert.deepEqual(multiscreenAttempts([]),[]);
 assert.deepEqual(multiscreenAttempts([a,b,b]),[{...a,engine:'exoplayer'},{...a,engine:'mpv'},{...b,engine:'exoplayer'}]);
});
test('selection waits for a stable primary and resolves the actual named source',()=>{
 const s=read('web/src/features/player/multiscreen.ts');
 assert.match(s,/player.state.started\|\|player.state.paused\|\|player.state.waiting/);
 assert.match(s,/info\(picked.Id,source.Id!,\{full:true\}\)/);
 assert.match(s,/find\(s=>s.Id===source.Id\)/);
 assert.match(s,/scope,selection\]/);
 const n=read('android/app/src/main/kotlin/io/github/viren070/aiostreams/Playback.kt');
 assert.match(n,/preferred==MPV && name!=MPV/);
 assert.match(n,/stage.post \{ if\(secondary===next\)layoutMultiscreen\(\) \}/);
});
