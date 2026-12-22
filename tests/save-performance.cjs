'use strict';
const assert=require('node:assert/strict');
const create=require('../scripts/save-performance.cjs');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 const service=create();
 const image='data:image/jpeg;base64,'+'a'.repeat(8*1024*1024);
 const original={root:{data:{text:'one',image},children:[]},view:{x:1},theme:{config:{color:'red'}}};
 const state={mindMapDataJson:JSON.stringify(original),kmindDocumentData:null,config:{enabled:true},localConfig:{isDark:false}};
 const full=service.fullDocument(state);full.root.data.text='mutated';assert.equal(service.fullDocument(state).root.data.text,'one');
 service.setDocument(state,original);original.root.data.text='outside';assert.equal(service.fullDocument(state).root.data.text,'one');
 const originalStringify=JSON.stringify,originalParse=JSON.parse;
 try {
  JSON.stringify=()=>{throw Error('Full serialization during view change')};JSON.parse=()=>{throw Error('Full parse during view change')};
  for(let i=0;i<100;i++){service.mergeDocument(state,{view:{x:i},layout:undefined},(a,b)=>({...a,...b}));assert.equal(service.fullDocument(state).view.x,i);}
 }finally{JSON.stringify=originalStringify;JSON.parse=originalParse;}
 assert.equal(service.fullDocument(state).root.data.image,image);
 service.resetDocument(state,'{"root":{"data":{"text":"replacement"}}}');assert.equal(service.fullDocument(state).root.data.text,'replacement');
 // Rapid automatic requests collapse to the most recent snapshot.
 const writes=[];const jobs=Array.from({length:30},(_,i)=>service.enqueue('same',async()=>{writes.push(i);return true;}));
 assert.equal(writes.length,0);await Promise.all(jobs);assert.deepEqual(writes,[29]);
 // One writer at a time; a newer manual request waits and remains the final disk version.
 let finish;const first=service.enqueue('serial',()=>new Promise(r=>{finish=r}),{manualSave:true});
 const skipped=service.enqueue('serial',async()=>{writes.push('stale');return true});
 const latest=service.enqueue('serial',async manual=>{assert.equal(manual,true);writes.push('latest');return true},{manualSave:true});
 assert.equal(writes.includes('latest'),false);finish(true);await Promise.all([first,skipped,latest]);assert.equal(writes.at(-1),'latest');assert.equal(writes.includes('stale'),false);
 await assert.rejects(service.enqueue('failure',async()=>{throw Error('disk full')},{manualSave:true}),/disk full/);
 assert.equal(await service.enqueue('failure',async()=>{throw Error('offline')}),false);
 await assert.rejects(service.enqueue('unconfirmed',async()=>undefined,{manualSave:true}),/not confirmed/);
 // Closing flushes queued writes without leaving their debounce timer alive.
 const closing=service.enqueue('closing',async()=>{writes.push('close');return true});service.flush();await closing;assert.equal(writes.at(-1),'close');
 const result=await service.serialize({root:{data:{image}}},true);assert.equal(JSON.parse(await result.blob.text()).root.data.image,image);assert.equal(result.text,await result.blob.text());
 const blocked=create({Blob,setTimeout,clearTimeout,URL:{createObjectURL(){return 'blob:test'},revokeObjectURL(){}},Worker:class{constructor(){throw Error('CSP blocked')}}});
 const blockedResult=await blocked.serialize({root:{data:{text:'fallback'}}},true);assert.equal(JSON.parse(blockedResult.text).root.data.text,'fallback');assert.equal(blocked.stats.fallbackSerializations,1);
 const broken=create({Blob,setTimeout,clearTimeout,URL:{createObjectURL(){return 'blob:test'},revokeObjectURL(){}},Worker:class{postMessage(){queueMicrotask(()=>this.onerror())}terminate(){}}});
 const recovered=await broken.serialize({root:{data:{text:'recovered'}}},true);assert.equal(JSON.parse(recovered.text).root.data.text,'recovered');
 assert.equal(service.resourceKey('doc',{type:'sy-doctree-doc-dom',syDocId:'id'}),service.resourceKey('doc',{type:'sy-doctree-doc',syDocId:'id'}));
 assert.equal(service.resourceKey('widget',{}, {id:'w',dataAssets:'assets/shared.kmind'}),service.resourceKey('doc',{doctreeDocPath:'assets/shared.kmind'}));
 let cameraCalls=0,contentCalls=0,history=0,published;
 const callbacks=new Map();const ctx={isNewKMind:true,dataChangeNum:2,senderId:'mirror',injectConfig:{type:'sy-doctree-doc-dom'},mindMap:{getData(){contentCalls++;return {root:{data:{text:'latest',image}}}}},$store:{commit(name,data){assert.equal(name,'setMindMapDataObject');service.setDocument(state,data)},getters:{get mindMapFullDataWithConfig(){return service.fullDocument(state)}}},handleSaveHistory(){history++},handlePublish(text){published=JSON.parse(text)},handleUpdateDocTreeKMindSearchBlock(){}};
 service.onData(ctx,{e(data,options){assert.equal(options.kmindIncludeText,true);assert.equal(data.root.data.text,'latest')}},{});
 service.onView(ctx,{d(data){cameraCalls++;assert.deepEqual(data,{view:{x:9}})}},{x:9});assert.equal(contentCalls,1);assert.equal(cameraCalls,1);
 service.disposeEditor(ctx);assert.equal(history,1);assert.equal(published.root.data.text,'latest');await wait(500);assert.equal(history,1);
 console.log('Save performance: 100 view changes without full JSON conversion, content isolation, 30 requests -> 1 write, ordered manual flush, errors, complete image fallback and closing synchronization passed.');
})().catch(error=>{console.error(error);process.exitCode=1});
