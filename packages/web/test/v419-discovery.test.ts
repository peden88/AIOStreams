import test from 'node:test';
import assert from 'node:assert/strict';
import {readLibraryStatuses,setLibraryStatus,readExcludedGenres,genreExcluded,readCatalogLayouts,transferListTitles,readPersonalLists,creditMatches,MAX_LIST_ITEMS} from '../src/lib/performance/personal-library.ts';
const title=(Id:string)=>({Id,Type:'Series',Name:Id});
test('personal watch status is exclusive and independent of playback history',()=>{
 let rows=setLibraryStatus([],title('a'),'watching');
 rows=setLibraryStatus(rows,title('a'),'on-hold');
 assert.equal(rows.length,1);assert.equal(rows[0].status,'on-hold');
 assert.deepEqual(setLibraryStatus(rows,title('a')),[]);
 assert.deepEqual(readLibraryStatuses([{...title('b'),status:'invalid'}]),[]);
});
test('genre exclusions match explicit genre metadata, not missing data',()=>{
 const genres=readExcludedGenres([' Drama ','drama','Action']);
 assert.deepEqual(genres,['drama','action']);
 assert.equal(genreExcluded({Genres:['DRAMA']},genres),true);
 assert.equal(genreExcluded({},genres),false);
});
test('catalogue layouts are isolated by id and validated',()=>{
 assert.deepEqual(readCatalogLayouts([{id:'a',layout:'list'},{id:'b',layout:'wide'},{id:'a',layout:'grid'},{id:'c',layout:'invalid'}]),[{id:'a',layout:'grid'},{id:'b',layout:'wide'}]);
});
test('bulk move retains titles that do not fit and copy preserves source',()=>{
 const lists=readPersonalLists([{id:'a',name:'A',items:[title('x'),title('y')]},{id:'b',name:'B',items:Array.from({length:MAX_LIST_ITEMS-1},(_,i)=>title(String(i)))}]);
 const copied=transferListTitles(lists,'a','b',['x','y'],false);
 assert.equal(copied[0].items.length,2);
 const moved=transferListTitles(lists,'a','b',['x','y'],true);
 assert.deepEqual(moved[0].items.map(t=>t.Id),['y']);
 assert.equal(moved[1].items.length,MAX_LIST_ITEMS);
});
test('filmography role requires matching person id and explicit credit',()=>{
 const item={People:[{Id:'a',Type:'Actor'},{Id:'b',Type:'Director'}]};
 assert.equal(creditMatches(item,'a','actor'),true);assert.equal(creditMatches(item,'a','director'),false);
 assert.equal(creditMatches(item,'b','director'),true);assert.equal(creditMatches({},'a','actor'),false);
});
