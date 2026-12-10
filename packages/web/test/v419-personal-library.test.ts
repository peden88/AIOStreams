import test from 'node:test';
import assert from 'node:assert/strict';
import { readPersonalLists,toggleListTitle,readSavedSearches,readFeedback,setFeedback,libraryKey,MAX_LISTS,MAX_LIST_ITEMS } from '../src/lib/performance/personal-library.ts';
const title=(Id:string)=>({Id,Type:'Series',Name:'Title '+Id});
test('personal lists contain bounded identities without stream secrets',()=>{
 const list=readPersonalLists([{id:'1',name:' Anime ',home:true,items:[{...title('a'),url:'secret'},title('a'),{Id:'bad',Type:'Episode'}]}]);
 assert.deepEqual(list,[{id:'1',name:'Anime',home:true,items:[title('a')]}]);
 assert.equal(readPersonalLists(Array.from({length:MAX_LISTS+2},(_,i)=>({id:String(i),name:'List',items:[]}))).length,MAX_LISTS);
 assert.equal(readPersonalLists([{id:'a',name:'List',items:Array.from({length:MAX_LIST_ITEMS+2},(_,i)=>title(String(i)))}])[0].items.length,MAX_LIST_ITEMS);
});
test('list membership is independent and reversible',()=>{
 let lists=readPersonalLists([{id:'a',name:'A',items:[]},{id:'b',name:'B',items:[]}]);
 lists=toggleListTitle(lists,'a',title('1'));
 assert.equal(lists[0].items.length,1);assert.equal(lists[1].items.length,0);
 assert.equal(toggleListTitle(lists,'a',title('1'))[0].items.length,0);
});
test('saved searches deduplicate and never save URLs or magnets',()=>{
 assert.deepEqual(readSavedSearches(['Anime','anime',' https://secret.example/ ','magnet:?xt=abc','Sci-fi']),['Anime','Sci-fi']);
 assert.notEqual(libraryKey('a','1','lists'),libraryKey('a','2','lists'));
 assert.notEqual(libraryKey('a','1','lists'),libraryKey('a','1','feedback'));
});
test('recommendation feedback is reversible and does not modify list membership',()=>{
 let feedback=setFeedback([],title('1'),'more');
 assert.equal(feedback[0].direction,'more');
 feedback=setFeedback(feedback,title('1'),'less');
 assert.equal(feedback.length,1);assert.equal(feedback[0].direction,'less');
 assert.deepEqual(setFeedback(feedback,title('1')),[]);
 assert.deepEqual(readFeedback([{...title('1'),direction:'invalid'}]),[]);
});
