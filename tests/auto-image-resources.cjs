'use strict';
const assert=require('node:assert/strict');
const {webcrypto}=require('node:crypto');
const createResources=require('../scripts/image-resources.cjs');
const createSave=require('../scripts/save-performance.cjs');
const a='data:image/png;base64,AAECAwQ=', b='data:image/png;base64,BQYHCAk=', c='data:image/png;base64,CgsMDQ4=';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const until=async(fn,label)=>{for(let i=0;i<300;i++){if(fn())return;await sleep(5);}throw Error('Timed out: '+label);};
const clone=o=>structuredClone(o);
const sample=()=>({multiRoot:true,roots:[{data:{text:'root',image:a,imageSize:{width:300,height:240,custom:true},expand:false},children:[{data:{text:'<p>rich<img src="'+a+'" width="100" height="80"><img src="'+b+'"></p>',richText:true},children:[]},{data:{text:'external',image:'https://example.invalid/p.png'},children:[]}]},{data:{text:'second',image:a},children:[]}],layout:'logicalStructure',theme:{template:'default'},view:{x:0}});
function harness({doc=sample(),disabled=false,isNew=false,type='sy-doctree-doc-dom'}={}){
 const env={...globalThis,crypto:webcrypto,fetch,Blob,FormData,URL,TextEncoder,setTimeout:(fn,ms)=>setTimeout(fn,Math.min(12,ms)),clearTimeout,kmindApi:{globalConfig:{autoOptimizeImageResources:!disabled}}};
 const resource=createResources(env),save=createSave(env),files=new Map(),events=[],messages=[],listeners=new Map(),writes=[],flags={};
 let registryMarkdown='',registryTitle='',disk=null,baseline=clone(doc),view=clone(doc.view),renderCount=0;
 Object.assign(resource.io,{
   async read(path){if(!files.has(path)){const e=Error('missing');e.code=404;throw e;}return files.get(path);},
   async put(path,blob){
     events.push(['put',path]);if(flags.beforePut)await flags.beforePut(path);
     if(flags.failBackup&&path.includes('/image-backups/'))throw Error('disk full');
     if(flags.failAsset&&path.startsWith('/data/assets/'))throw Error('asset write failed');
     files.set(path,blob);
   },
   async post(path,body){
     events.push(['post',path]);
     if(path.endsWith('getBlockInfo'))return {rootTitle:'文档标题'};
     if(path.endsWith('listDocsByPath'))return {files:registryTitle?[{name:registryTitle,id:'doc'}]:[]};
     if(path.endsWith('appendBlock')){if(flags.failAppend)throw Error('append failed');registryMarkdown+='\n\n'+body.data;return [];}
     if(path.endsWith('renameDocByID')){registryTitle=body.title;return;}
     if(path.endsWith('lsNotebooks'))return {notebooks:[{name:resource.REGISTRY,id:'book'}]};
     if(path.endsWith('createDocWithMd')){if(flags.failIndex)throw Error('index failed');registryTitle=body.path.slice(1);registryMarkdown=body.markdown;return 'doc';}
     if(path.endsWith('getBlockKramdown'))return {kramdown:registryMarkdown};
     throw Error(path);
   }
 });
 const state={mindMapDataJson:'{}',config:{},localConfig:{},kmindImageResourceStatus:''};
 const store={state,get getters(){return {mindMapFullDataWithConfig:save.fullDocument(state)};},commit(name,next){
   if(name==='setMindMapDataObject')save.setDocument(state,next);
   else if(name==='setKmindImageResourceStatus')state.kmindImageResourceStatus=next;
   else if(name==='setConfig')state.config=next||state.config;
   else if(name==='setLocalConfig')state.localConfig=next||state.localConfig;
 }};
 const map={opt:{readonly:false},el:{isConnected:true},renderer:{renderTree:clone(doc.roots||doc.root),activeNodeList:['selected'],textEdit:{isShowTextEdit:()=>!!flags.editing}},command:{history:[clone(doc.roots||doc.root)],activeHistoryIndex:0},
   getData(){return {...(Array.isArray(this.renderer.renderTree)?{multiRoot:true,roots:clone(this.renderer.renderTree)}:{root:clone(this.renderer.renderTree)}),layout:baseline.layout,theme:baseline.theme,view:clone(view)};},
   render(){renderCount++;},view:{getTransformData:()=>view,setTransformData:v=>{view=clone(v);}}
 };
 store.commit('setMindMapDataObject',map.getData(true));
 const key=save.resourceKey(type==='sy-widget'?'widget':'doc',{type,syDocId:'owner'},{id:'widget'});
 const send=(data,options)=>save.enqueue(key,manual=>save.observedWrite(data,options,async()=>{
   writes.push(clone(data));
   if(flags.beforeWrite)await flags.beforeWrite(data,options);
   if(flags.failSave||flags.failCommit&&options.kmindResourceCommit)throw Error('save failed');
   disk=clone(data);events.push(['save',data.roots?.[0]?.data.text||data.root?.data.text]);return true;
 }),options);
 const storage={e:(_data,options)=>send(store.getters.mindMapFullDataWithConfig,options),d:(patch,options)=>{
   save.mergeDocument(state,patch);return send(store.getters.mindMapFullDataWithConfig,options);
 }};
 const ctx={mindMap:map,$store:store,injectConfig:{type,syDocId:'owner',name:'test'},dataChangeNum:0,isNewKMind:isNew,senderId:null,
   $bus:{$on:(name,fn)=>listeners.set(name,fn),$off:name=>listeners.delete(name)},$message:Object.fromEntries(['info','warning','error','success'].map(k=>[k,msg=>messages.push([k,msg])])),
   handleSaveHistory(){},handleUpdateDocTreeKMindSearchBlock(){}
 };
 const backend={getWidgetBlockInfo:()=>({id:'widget',dataAssets:'assets/kmind-widget.kmind'})};
 resource.bind(ctx,storage,save,backend);
 const first=()=>Array.isArray(map.renderer.renderTree)?map.renderer.renderTree[0]:map.renderer.renderTree;
 const edit=fn=>{fn(first());map.command.history.push(clone(map.renderer.renderTree));map.command.activeHistoryIndex=map.command.history.length-1;save.onData(ctx,storage);};
 const pan=()=>{view.x++;save.onView(ctx,storage,view);};
 const dispose=()=>{resource.dispose(ctx);save.disposeEditor(ctx);map.el.isConnected=false;};
 return {resource,save,env,ctx,map,store,files,events,messages,flags,writes,edit,pan,dispose,first,backend,storage,get disk(){return disk;},get renders(){return renderCount;},get backups(){return [...files.keys()].filter(p=>p.includes('/image-backups/'));},get assets(){return [...files.keys()].filter(p=>p.startsWith('/data/assets/'));}};
}
const managed=src=>typeof src==='string'&&src.startsWith('/assets/kmind-image-');
(async()=>{
 // Existing old map: open, first automatic data event, view and selection/collapse alone do nothing.
 const h=harness();
 saveInitial(h);h.pan();await sleep(60);
 assert.equal(h.writes.length,0);assert.equal(h.events.length,0);
 h.edit(r=>{r.data.text='edited';});
 await until(()=>managed(h.disk?.roots[0].data.image),'first optimization');
 assert.equal(h.backups.length,1);assert.equal(h.assets.length,2);assert.equal(h.writes.length,2);
 const old=JSON.parse(await h.files.get(h.backups[0]).text());assert.equal(old.roots[0].data.text,'edited');assert.equal(old.roots[0].data.image,a);
 assert.equal(h.disk.roots[0].children[0].data.text.includes(a),false);
 assert.equal(h.disk.roots[0].children[1].data.image,'https://example.invalid/p.png');
 assert.equal(h.disk.roots[1].data.image,h.disk.roots[0].data.image);
 assert.deepEqual(h.disk.roots[0].data.imageSize,{width:300,height:240,custom:true});
 assert.equal(h.disk.roots[0].data.expand,false);assert.deepEqual(h.map.renderer.activeNodeList,['selected']);
 assert.equal(h.map.command.history.length,2);assert.equal(h.map.command.activeHistoryIndex,1);
 assert.ok(h.map.command.history.every(tree=>managed(tree[0].data.image)));
 assert.equal(h.messages.length,0);
 h.edit(r=>{r.data.text='second edit';});await until(()=>h.disk.roots[0].data.text==='second edit','optimized map saved');
 h.edit(r=>{r.data.image=c;});assert.equal(h.first().data.image,c);
 await until(()=>managed(h.disk?.roots[0].data.image)&&h.assets.length===3,'replacement saved');
 assert.equal(h.backups.length,1);
 assert.equal(h.events.filter(e=>e[1].endsWith('createDocWithMd')).length,1);
 assert.equal(h.events.filter(e=>e[1].endsWith('appendBlock')).length,1);
 h.dispose();
 // New pure text map should not create an index/backup; preference off persists via global config.
 let pure=harness({doc:{root:{data:{text:'root'},children:[]},layout:'logicalStructure',view:{x:0}},isNew:true,type:'sy-widget'});
 pure.edit(r=>{r.data.text='new';});await until(()=>pure.disk?.root.data.text==='new','pure text save');
 await sleep(40);assert.equal(pure.files.size,0);assert.equal(pure.events.filter(e=>e[0]==='post').length,0);
 pure.edit(r=>{r.data.image=a;});await until(()=>managed(pure.disk?.root.data.image),'new widget auto');pure.dispose();
 let off=harness({disabled:true,type:'sy-widget'});off.edit(r=>r.data.text='off');await until(()=>off.disk?.roots[0].data.text==='off','disabled save');await sleep(40);
 assert.equal(off.files.size,0);assert.equal(off.disk.roots[0].data.image,a);
 off.env.kmindApi.globalConfig.autoOptimizeImageResources=true;off.pan();await sleep(40);assert.equal(off.files.size,0);
 off.edit(r=>r.data.text='on');await until(()=>managed(off.disk?.roots[0].data.image),'reenabled on edit');off.dispose();
 // Active resize/text editing does not get interrupted by a source-switch render.
 const drag=harness();drag.map.nodeImgAdjust={drag:{}};drag.edit(r=>r.data.text='resize active');
 await until(()=>drag.disk?.roots[0].data.text==='resize active','drag save');await sleep(55);
 assert.equal(drag.files.size,0);assert.equal(drag.renders,0);
 drag.map.nodeImgAdjust.drag=null;
 await until(()=>managed(drag.disk?.roots[0].data.image),'resize ended');drag.dispose();
 // Initial save, backup, asset and registry failures must never commit references.
 for(const mode of ['failSave','failBackup','failAsset','failIndex']){
   const x=harness();x.flags[mode]=true;x.edit(r=>r.data.text=mode);
   await until(()=>x.messages.some(m=>m[0]==='warning'||m[0]==='error'),mode);
   assert.equal(x.first().data.image,a);if(mode==='failSave')assert.equal(x.files.size,0);else assert.equal(x.disk.roots[0].data.image,a);
   x.flags[mode]=false;
   await x.ctx.kmindResourcesRetry();
   await until(()=>managed(x.disk?.roots[0].data.image),'retry '+mode);x.dispose();
 }
 // A new edit during staging invalidates old work; the latest confirmed version wins.
 const conflict=harness();let interrupted=false;
 conflict.flags.beforePut=async path=>{if(!interrupted&&path.includes('/data/assets/')){interrupted=true;conflict.edit(r=>{r.data.text='newer';r.data.imageSize.width=444;});await sleep(35);}};
 conflict.edit(r=>r.data.text='older');
 await until(()=>managed(conflict.disk?.roots[0].data.image)&&conflict.disk.roots[0].data.text==='newer','revision retry');
 assert.equal(conflict.disk.roots[0].data.imageSize.width,444);assert.equal(conflict.first().data.text,'newer');conflict.dispose();
 // A new edit during final write must not be rolled back by the migration.
 const commit=harness();let duringCommit=false;
 commit.flags.beforeWrite=async(_data,opt)=>{if(opt.kmindResourceCommit&&!duringCommit){duringCommit=true;commit.edit(r=>r.data.text='after commit began');await sleep(30);}};
 commit.edit(r=>r.data.text='before commit');await until(()=>commit.disk?.roots[0].data.text==='after commit began','ordered commit');
 assert.ok(managed(commit.disk.roots[0].data.image));commit.dispose();
 // Closing during staging leaves the original successful save usable.
 const close=harness();let closed=false;
 close.flags.beforePut=async path=>{if(!closed&&path.includes('/data/assets/')){closed=true;close.dispose();}};
 close.edit(r=>r.data.text='saved before close');await until(()=>closed,'close during asset');await sleep(50);
 assert.equal(close.disk.roots[0].data.image,a);assert.equal(close.disk.roots[0].data.text,'saved before close');
 // Optimized file write fails, the verified original save stays usable; retry saves the current reference.
 const final=harness();final.flags.failCommit=true;final.edit(r=>r.data.text='original');
 await until(()=>final.messages.some(m=>m[0]==='warning'),'final write failure');assert.equal(final.disk.roots[0].data.image,a);
 assert.ok(managed(final.first().data.image));final.flags.failCommit=false;await final.ctx.kmindResourcesRetry();
 await until(()=>managed(final.disk?.roots[0].data.image),'retry final save');final.dispose();
 console.log('Automatic image resources: default legacy/new/widget, view protection, rich/duplicate/folded/multi-root, global toggle, backups, save/backup/asset/index failure and retry, revision conflict, commit ordering, closing and undo invariants passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});
function saveInitial(h){h.save.onData(h.ctx,h.storage);}
