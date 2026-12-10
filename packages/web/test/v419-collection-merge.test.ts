import test from 'node:test';
import assert from 'node:assert/strict';
import {mergeCollection} from '../src/lib/settings/collection-merge.ts';
import {same} from '../src/lib/settings/app-sync-model.ts';
const json=JSON.stringify;
const merge=(key:string,b:unknown,l:unknown,r:unknown,win=true)=>JSON.parse(mergeCollection(key,json(b),json(l),json(r),win)!);
test('independent edits and deletion survive concurrent collection changes',()=>{
 const a={Id:'a'},b={Id:'b'},c={Id:'c'};
 assert.deepEqual(merge('followedSeries',[a],[a,b],[a,c]),[a,b,c]);
 assert.deepEqual(merge('followedSeries',[a,b],[b],[a,b,c]),[b,c]);
});
test('same-field conflict uses winning side, different series fields combine',()=>{
 const b={seriesId:'a',audio:{lang:'en'},subtitle:null};
 const l={...b,audio:{lang:'ja'}},r={...b,subtitle:{lang:'en'}};
 assert.deepEqual(merge('seriesTracks',[b],[l],[r]),[{...l,subtitle:r.subtitle}]);
 assert.deepEqual(merge('libraryStatuses',[{Id:'a',status:'watching'}],[{Id:'a',status:'completed'}],[{Id:'a',status:'dropped'}],false),[{Id:'a',status:'dropped'}]);
});
test('list rename, membership additions and deletions merge independently',()=>{
 const a={Id:'a'},b={Id:'b'},c={Id:'c'},base={id:'x',name:'Old',home:false,items:[a,b]};
 assert.deepEqual(merge('personalLists',[base],[{...base,name:'New',items:[b]}],[{...base,home:true,items:[a,b,c]}]),[{...base,name:'New',home:true,items:[b,c]}]);
});
test('unknown or duplicate identities are not merged; object order is immaterial',()=>{
 assert.equal(mergeCollection('unknown','[]','[]','[]',true),undefined);
 assert.equal(mergeCollection('followedSeries','[]','[{"Id":"x"},{"Id":"x"}]','[]',true),undefined);
 assert.ok(same({a:1,b:2},{b:2,a:1}));
 assert.ok(!same([1,2],[2,1]));
});
