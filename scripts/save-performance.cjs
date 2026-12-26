'use strict';
function createSavePerformance(env = globalThis) {
  const parsed = new WeakMap(), tags = new WeakMap(), serialized = new WeakMap();
  const roots = new WeakMap(), queues = new Map(), editors = new WeakMap(), observers = new WeakMap();
  let serial = 0, worker = null, workerURL = null, disabled = false;
  const pending = new Map(), workerKeys = new Set();
  const stats = {serializations:0, workerSerializations:0, fullTransfers:0, metadataTransfers:0, fallbackSerializations:0, writes:0, coalesced:0};
  const clone = value => {
    if (!value || typeof value !== 'object') return value;
    if (Array.isArray(value)) return value.map(clone);
    const out = {}; for (const k of Object.keys(value)) Object.defineProperty(out,k,{value:clone(value[k]),writable:true,configurable:true,enumerable:true}); return out;
  };
  function documentData(state) {
    if (state.kmindDocumentData) return state.kmindDocumentData;
    const previous = parsed.get(state);
    if (previous && previous.raw === state.mindMapDataJson) return previous.data;
    const data = JSON.parse(state.mindMapDataJson || '{}');
    parsed.set(state,{raw:state.mindMapDataJson,data}); return data;
  }
  function setDocument(state, value) {
    // Freeze only this private snapshot's envelope so Vue does not observe image trees.
    state.kmindDocumentData = Object.freeze(clone(value));
    state.mindMapDataJson = '{}'; parsed.delete(state);
  }
  function mergeDocument(state, patch, merge) {
    const base = documentData(state), next = {...base};
    for (const key of Object.keys(patch)) {
      if (patch[key] === undefined) continue;
      next[key] = merge ? merge(clone(base[key]),clone(patch[key])) : clone(patch[key]);
    }
    state.kmindDocumentData = Object.freeze(next);
  }
  function fullDocument(state) {
    const doc = documentData(state), data = clone(doc);
    data.config = clone(state.config || {}); data.localConfig = clone(state.localConfig || {});
    const root = doc.roots || doc.root || doc;
    let key = roots.get(root); if (!key) {key='document-'+(++serial);roots.set(root,key);}
    tags.set(data,key); return data;
  }
  function resetDocument(state, text) {state.kmindDocumentData=null;state.mindMapDataJson=text;parsed.delete(state);}
  const workerSource = `const documents=new Map();onmessage=({data:m})=>{try{if(m.evict)documents.delete(m.evict);if(m.base)documents.set(m.key,m.base);const base=documents.get(m.key);if(!base)throw Error('Missing document');const text=JSON.stringify({...base,...m.meta});const blob=new Blob([text],{type:'application/json'});postMessage({id:m.id,text:m.text?text:null,blob});}catch(error){postMessage({id:m.id,error:String(error.message||error)})}};`;
  function failWorker() {
    disabled=true;
    if(worker)worker.terminate();worker=null;
    if(workerURL)env.URL.revokeObjectURL(workerURL);workerURL=null;workerKeys.clear();
    for(const entry of pending.values()){env.clearTimeout(entry.timer);entry.reject(Error('Background serializer unavailable'));}pending.clear();
  }
  function getWorker() {
    if(worker || disabled)return worker;
    if(!env.Worker || !env.URL || !env.Blob){disabled=true;return null;}
    try {
      workerURL=env.URL.createObjectURL(new env.Blob([workerSource],{type:'text/javascript'}));
      worker=new env.Worker(workerURL);
      worker.onmessage=({data})=>{const job=pending.get(data.id);if(!job)return;pending.delete(data.id);env.clearTimeout(job.timer);data.error?job.reject(Error(data.error)):job.resolve(data);};
      worker.onerror=failWorker;
    } catch(error) {failWorker();}
    return worker;
  }
  async function serialize(data, includeText=false) {
    const key=tags.get(data);
    let entry=key && serialized.get(data);
    if(entry && (!includeText || entry.text))return entry.promise;
    entry={text:includeText,promise:null};
    entry.promise=(async()=>{
      stats.serializations++;
      const target=getWorker();
      if(target)try{
        const meta={};for(const k of Object.keys(data))if(k!=='root'&&k!=='roots')meta[k]=data[k];
        const cacheKey=key || 'uncached-'+(++serial), id=++serial;
        // Messages are ordered in the worker. Evict only the least recently used
        // root version in the new message; never terminate pending writes.
        let evict;
        if(workerKeys.size>=4&&!workerKeys.has(cacheKey)){evict=workerKeys.values().next().value;workerKeys.delete(evict);}
        const full=!workerKeys.has(cacheKey);
        const message={id,key:cacheKey,meta,text:includeText,evict};
        if(full){message.base={root:data.root,roots:data.roots};workerKeys.add(cacheKey);stats.fullTransfers++;}else {workerKeys.delete(cacheKey);workerKeys.add(cacheKey);stats.metadataTransfers++;}
        stats.workerSerializations++;
        return await new Promise((resolve,reject)=>{
          const timer=env.setTimeout(failWorker,30000);pending.set(id,{resolve,reject,timer});
          try{target.postMessage(message);}catch(error){pending.delete(id);env.clearTimeout(timer);workerKeys.delete(cacheKey);reject(error);}
        });
      }catch(error){failWorker();}
      return serializeFallback(data,includeText);
    })();
    if(key)serialized.set(data,entry);
    return entry.promise;
  }
  function serializeFallback(data,includeText) {stats.fallbackSerializations++;const text=JSON.stringify(data);return {text:includeText?text:null,blob:new env.Blob([text],{type:'application/json'})};}
  function resourceKey(kind,options={},widget={}) {
    if(kind==='widget')return '/data/'+(widget.dataAssets||('assets/kmind-'+widget.id+'.kmind'));
    if(kind==='plugin')return '/data/storage/petal/kmind/'+options.name+'.kmind';
    return '/data/'+(options.doctreeDocPath||('assets/kmind-doctree-'+(options.type==='sy-doctree-outlinedoc-dom'?'outlinedoc':'doc')+'-'+options.syDocId+'.kmind'));
  }
  // Notify only for the snapshot actually written by the queue, never for a
  // coalesced caller's discarded snapshot. A resource task cannot delay a save.
  function observe(map,listener) {observers.set(map,listener);return ()=>observers.delete(map);}
  async function observedWrite(data,options,write) {
    let result;
    try {result=await write();return result;}
    finally {
      const listener=options.app&&observers.get(options.app);
      if(listener)try {listener(data,result===true,options);}catch(error){console.error('[KMind] Save observer',error);}
    }
  }
  function enqueue(key,write,options={}) {
    let q=queues.get(key);
    if(!q){q={pending:null,running:false,timer:null,first:0};queues.set(key,q);}
    return new Promise((resolve,reject)=>{
      if(q.pending){q.pending.write=write;q.pending.manual ||= !!options.manualSave;q.pending.waiters.push({resolve,reject,manual:!!options.manualSave});stats.coalesced++;}
      else {q.pending={write,manual:!!options.manualSave,waiters:[{resolve,reject,manual:!!options.manualSave}]};q.first=Date.now();}
      if(q.timer)env.clearTimeout(q.timer);
      q.timer=null;
      if(q.pending.manual){void drain(key,q);}else if(!q.running)q.timer=env.setTimeout(()=>drain(key,q),Math.max(0,Math.min(450,1500-(Date.now()-q.first))));
    });
  }
  async function drain(key,q) {
    if(q.running||!q.pending)return;
    if(q.timer)env.clearTimeout(q.timer);q.timer=null;
    const job=q.pending;q.pending=null;q.running=true;
    try {stats.writes++;const result=await job.write(job.manual);for(const w of job.waiters){if(w.manual&&result!==true)w.reject(Error('KMind write was not confirmed'));else w.resolve(result);}}
    catch(error){for(const w of job.waiters)w.manual?w.reject(error):w.resolve(false);}
    finally{q.running=false;if(q.pending)void drain(key,q);else queues.delete(key);}
  }
  function flush() {for(const [key,q]of queues)void drain(key,q);}
  function editorState(ctx) {
    let e=editors.get(ctx);if(!e){e={timer:null,publish:0,disposed:false};editors.set(ctx,e);}return e;
  }
  function publish(ctx) {
    const e=editorState(ctx),version=++e.publish;
    if(!ctx.senderId)return;
    // Use the same immutable getter snapshot as the file writer.
    const data=ctx.$store.getters.mindMapFullDataWithConfig;
    serialize(data,true).then(result=>{if(!e.disposed&&version===e.publish)ctx.handlePublish(result.text);}).catch(error=>console.error('[KMind] Synchronization failed',error));
  }
  function onData(ctx,storage,event) {
    const first=!ctx.isNewKMind&&ctx.dataChangeNum===0;
    ctx.dataChangeNum++;
    if(first&&!ctx.kmindResourcesRecordEdit)return;
    const data=ctx.mindMap.getData(true);
    const edited=ctx.kmindResourcesRecordEdit?.(data);
    if(first&&!edited||!edited&&ctx.kmindResourcesProtectView?.())return;
    ctx.$store.commit('setMindMapDataObject',data);
    const e=editorState(ctx);e.publish++;
    void storage.e(data,{...ctx.injectConfig,app:ctx.mindMap,kmindIncludeText:!!ctx.senderId});
    if(e.timer)env.clearTimeout(e.timer);
    e.timer=env.setTimeout(()=>{e.timer=null;if(e.disposed)return;ctx.handleSaveHistory();publish(ctx);ctx.handleUpdateDocTreeKMindSearchBlock(ctx.injectConfig);},450);
  }
  function onView(ctx,storage,view) {
    ctx.kmindResourcesViewChanged?.();
    if(ctx.dataChangeNum===1||ctx.kmindResourcesProtectView?.())return;
    // No getData(), JSON round trip, history entry, or mirror payload for camera moves.
    void storage.d({view},{...ctx.injectConfig,app:ctx.mindMap});
  }
  function disposeEditor(ctx) {
    const e=editors.get(ctx);
    if(e){if(e.timer){env.clearTimeout(e.timer);e.timer=null;
      // Closing cannot wait for an asynchronous worker before the message channel is destroyed.
      try {ctx.handleSaveHistory();
        if(ctx.senderId)ctx.handlePublish(JSON.stringify(ctx.$store.getters.mindMapFullDataWithConfig));
      } catch(error) {console.error('[KMind] Closing synchronization failed',error);}
    }e.disposed=true;e.publish++;editors.delete(ctx);}
    flush();
  }
  if(env.addEventListener){env.addEventListener('pagehide',flush);env.addEventListener('beforeunload',flush);}
  return {stats,clone,documentData,setDocument,mergeDocument,fullDocument,resetDocument,serialize,resourceKey,enqueue,observe,observedWrite,flush,publish,onData,onView,disposeEditor,failWorker};
}
module.exports = createSavePerformance;
