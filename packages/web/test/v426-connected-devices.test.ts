import test from 'node:test';
import assert from 'node:assert/strict';
import {parseExtendedRemote,EXTENDED_REMOTE,QUEUE_REMOTE,REMOTE_ACTIONS,supportsRemoteCommand} from '../src/lib/remote/extended.ts';
import {webRemoteAddress} from '../src/lib/remote/web-address.ts';
import {mergeCollection} from '../src/lib/settings/collection-merge.ts';
import {readFileSync} from 'node:fs';
test('QR link shares only the existing HTTPS web entry point without credentials',()=>{
 assert.equal(webRemoteAddress('https://example.com/jellyfin'),'https://example.com/jellyfin/web/');
 for(const bad of ['http://example.com','https://user:secret@example.com','https://example.com?token=secret','https://example.com/#token','not a URL'])assert.equal(webRemoteAddress(bad),null);
});
test('extended remote commands are opt-in, allowlisted and restricted to same profile',()=>{
 const msg={Name:EXTENDED_REMOTE,ControllingUserId:'own',Arguments:{Action:'nav.up'}};
 assert.deepEqual(parseExtendedRemote('GeneralCommand',msg,'own',true),{kind:'action',action:'nav.up'});
 assert.equal(parseExtendedRemote('GeneralCommand',msg,'other',true),undefined);
 assert.equal(parseExtendedRemote('GeneralCommand',msg,'own',false),undefined);
 assert.equal(parseExtendedRemote('GeneralCommand',{...msg,Arguments:{Action:'shell'}},'own',true),undefined);
 assert.equal(parseExtendedRemote('GeneralCommand',{...msg,Arguments:{Action:'search-text',Text:'https://example.com'}},'own',true),undefined);
 assert.deepEqual(parseExtendedRemote('GeneralCommand',{...msg,Arguments:{Action:'search-text',Text:'  Anime  '}},'own',true),{kind:'search',text:'Anime'});
 assert.ok(REMOTE_ACTIONS.includes('player.mute'));
});
test('smart row merge preserves independent field edits, additions and deletions',()=>{
 const b=[{id:'a',name:'Original',limit:20},{id:'b',name:'Delete'}];
 const l=[{id:'a',name:'Renamed',limit:20},{id:'c',name:'New'}];
 const r=[{id:'a',name:'Original',limit:50},{id:'b',name:'Delete'}];
 const result=JSON.parse(mergeCollection('smartRows',JSON.stringify(b),JSON.stringify(l),JSON.stringify(r),true)!);
 assert.deepEqual(result,[{id:'a',name:'Renamed',limit:50},{id:'c',name:'New'}]);
});
test('app-only scope retains existing preferences and session APIs',()=>{
 const read=(path:string)=>readFileSync(new URL('../src/'+path,import.meta.url),'utf8');
 const sync=read('lib/settings/app-sync.ts');
 assert.match(sync,/extra\('smartRows'/);
 assert.match(sync,/policy\.overrides\.includes\(key\)/);
 assert.match(sync,/\/DisplayPreferences\//);
 assert.match(read('features/remote/remote-sheet.tsx'),/confirmedHandoff\(prior,sample,startMs\)/);
 assert.match(read('features/remote/server-events.ts'),/parseExtendedRemote\(message\.MessageType,message\.Data,user\.Id!/);
});

test('capability detection accepts standard and extension command strings without unsafe casts',()=>{
 const standard=['DisplayContent','SetAudioStreamIndex'] as const;
 assert.equal(supportsRemoteCommand(standard,'DisplayContent'),true);
 assert.equal(supportsRemoteCommand(standard,EXTENDED_REMOTE),false);
 assert.equal(supportsRemoteCommand([...standard,EXTENDED_REMOTE,QUEUE_REMOTE],EXTENDED_REMOTE),true);
 assert.equal(supportsRemoteCommand([QUEUE_REMOTE],QUEUE_REMOTE),true);
 assert.equal(supportsRemoteCommand(undefined,QUEUE_REMOTE),false);
 assert.equal(supportsRemoteCommand(null,QUEUE_REMOTE),false);
 assert.equal(supportsRemoteCommand(['aiostreamsqueue'],QUEUE_REMOTE),false);
});
