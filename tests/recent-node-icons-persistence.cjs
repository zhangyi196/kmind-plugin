const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
(async()=>{
 for(const file of ['index.js','app/js/chunk-df089062.js']){
  const source=fs.readFileSync(file,'utf8'),start=source.indexOf('kmindRecentIcons=')+'kmindRecentIcons='.length,end=source.indexOf('})()',start)+4,helper=source.slice(start,end);
  let disk=null,delayRead=null,releaseRead=null;
  function open(storageUnavailable=false){
   const listeners=new Map(),local=new Map();
   const window={addEventListener(key,fn){if(!listeners.has(key))listeners.set(key,new Set());listeners.get(key).add(fn)},removeEventListener(key,fn){listeners.get(key)?.delete(fn)},dispatchEvent(event){for(const fn of listeners.get(event.type)||[])fn(event)}};
   const fetch=async(url,options)=>{
    if(url.endsWith('getFile')){const snapshot=disk;if(delayRead)await delayRead;return{ok:snapshot!==null,status:snapshot===null?404:200,json:async()=>snapshot}}
    assert.equal(options.body.get('path'),'/data/storage/petal/kmind/config/recent-node-icons.json');
    disk=JSON.parse(await options.body.get('file').text());return{ok:true,json:async()=>({code:0})};
   };
   const context={window,fetch,FormData,Blob,console,CustomEvent:class{constructor(type){this.type=type}},localStorage:{getItem:key=>local.get(key)||null,setItem(key,value){if(storageUnavailable)throw Error('blocked browser storage');local.set(key,value)}}};
   return vm.runInNewContext(helper,context);
  }
  const first=open(true);for(let i=0;i<7;i++)first.remember({id:'status_'+i,src:'data:image/svg+xml,'+i});await first.flush();assert.equal(disk.length,5);
  // A new editor with EMPTY browser storage must recover the saved list.
  const reopened=open();assert.equal(reopened.read().length,0);await reopened.hydrate();assert.deepEqual(Array.from(reopened.read(),item=>item.id),['status_6','status_5','status_4','status_3','status_2']);
  // Opening while the first read is pending must not lose newly selected icons.
  const concurrent=open();delayRead=new Promise(resolve=>releaseRead=resolve);const loading=concurrent.hydrate();concurrent.remember({id:'status_new',src:'data:image/svg+xml,new'});releaseRead();await loading;await concurrent.flush();delayRead=null;assert.equal(disk[0].id,'status_new');assert.equal(disk.length,5);
  // Restore through the toolbar subscription, as happens when a map opens.
  const final=open();let visible=[];const stop=final.subscribe(items=>{visible=items});await final.hydrate();assert.equal(visible[0].id,'status_new');stop();
  console.log(file+': workspace persistence survives browser storage failure and reopening; initial read races and toolbar restore passed');
 }
})().catch(error=>{console.error(error);process.exitCode=1});
