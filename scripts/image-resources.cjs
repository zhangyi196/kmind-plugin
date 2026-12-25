'use strict';
// Opt-in resource separation. Keep the actual originals in SiYuan assets, with
// ordinary Markdown links in a dedicated registry notebook for asset cleanup.
function createImageResources(env = globalThis) {
  const MIME = {png:'image/png',jpg:'image/jpeg',gif:'image/gif',webp:'image/webp',bmp:'image/bmp',avif:'image/avif',apng:'image/apng'};
  const embedded = /^data:image\/(png|jpe?g|gif|webp|bmp|avif|apng);base64,([A-Za-z0-9+/]+={0,2})$/i;
  function localPath(src) {
    if(typeof src!=='string'||!src)return null;
    let path=src;
    try {
      if(/^https?:\/\//i.test(path)){
        const url=new env.URL(path);
        if(url.origin!==env.location?.origin)return null;
        path=url.pathname;
      }else path=path.split(/[?#]/,1)[0];
      path=decodeURIComponent(path).replace(/^\//,'');
      if(!path.startsWith('assets/')||/[\\\x00-\x1f]/.test(path)||path.split('/').some(p=>!p||p==='.'||p==='..'))return null;
      return '/data/'+path;
    }catch(_){return null;}
  }
  const managed = /^\/assets\/kmind-image-([a-f0-9]{64})-20000101000000-[a-f0-9]{7}\.(png|jpg|gif|webp|bmp|avif|apng)$/;
  const REGISTRY = 'KMind 图片资源索引（请勿删除）';
  const BACKUPS = '/data/storage/petal/kmind/image-backups/';
  const enabledField = 'kmindImageResourcesEnabled';
  const editors = new WeakMap();
  let registryQueue = Promise.resolve();
  const clone = x => !x || typeof x !== 'object' ? x : Array.isArray(x) ? x.map(clone) : Object.fromEntries(Object.keys(x).map(k=>[k,clone(x[k])]));
  const equal = (a,b) => a===b || !!(a&&b&&typeof a==='object'&&typeof b==='object'&&Array.isArray(a)===Array.isArray(b)&&Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(k=>Object.prototype.hasOwnProperty.call(b,k)&&equal(a[k],b[k])));
  const roots = doc => Array.isArray(doc.roots) ? doc.roots : doc.root ? [doc.root] : [];
  const visit = (doc,fn) => { const stack=roots(doc).slice().reverse(); while(stack.length){const node=stack.pop();if(!node||!node.data)continue;fn(node.data);for(let i=(node.children||[]).length-1;i>=0;i--)stack.push(node.children[i]);} };
  const enabled = doc => !!(roots(doc)[0] && roots(doc)[0].data && roots(doc)[0].data[enabledField]===true);
  const enable = doc => {if(roots(doc)[0])roots(doc)[0].data[enabledField]=true;return doc;};
  function supported(type) {return ['sy-plugin','sy-widget','sy-doctree-doc','sy-doctree-doc-dom','sy-doctree-outlinedoc-dom'].includes(type);}
  // Deliberately conservative HTML scanner. Only replace exactly one quoted src
  // on an img without srcset, preserving every other character of the document.
  function richSources(html,replace,onSkip=()=>{}) {
    if(typeof html!=='string'||!/<img\b/i.test(html))return html;
    return html.replace(/<img\b(?:[^"'<>]|"[^"]*"|'[^']*')*>/gi,tag=>{
      const attrs=Array.from(tag.matchAll(/\s+([^\s=<>/"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>]+)))?/g));
      const src=attrs.filter(m=>m[1].toLowerCase()==='src');
      if(src.length!==1||attrs.some(m=>m[1].toLowerCase()==='srcset')){
        for(const a of attrs.filter(m=>['src','srcset'].includes(m[1].toLowerCase())))onSkip(a[2]??a[3]??a[4]??'');
        return tag;
      }
      const m=src[0],value=m[2]??m[3];
      if(value===undefined){onSkip(m[4]||'');return tag;}
      const next=replace(value);
      if(next===value)return tag;
      const at=m.index+m[0].indexOf(value,m[0].indexOf('=')+1);
      return tag.slice(0,at)+next+tag.slice(at+value.length);
    });
  }
  function scan(doc,filter) {
    const sources=new Map(), skipped=new Set(),unsupported=new Set();let count=0,nodes=0,inlineChars=0;
    function add(src){if(typeof src!=='string'||!src)return src;if(filter(src)){sources.set(src,(sources.get(src)||0)+1);count++;inlineChars+=src.length;}else skipped.add(src.length>120?src.slice(0,80)+'…':src);return src;}
    visit(doc,d=>{nodes++;add(d.image);if(d.richText)richSources(d.text,add,src=>{if(src){unsupported.add(src);skipped.add(src.length>120?src.slice(0,80)+'…':src);}});});
    return {sources,skipped,unsupported,count,nodes,inlineChars};
  }
  function replace(doc,refs) {
    const out=clone(doc), apply=src=>refs.get(src)||src;
    visit(out,d=>{if(typeof d.image==='string')d.image=apply(d.image);if(d.richText)d.text=richSources(d.text,apply);});return out;
  }
  function verifyReplacement(before,after,refs) {
    const {root:br,roots:bs,...bm}=before,{root:ar,roots:as,...am}=after;
    if(!equal(bm,am)||roots(before).length!==roots(after).length)return false;
    const stack=roots(before).map((node,i)=>[node,roots(after)[i]]);
    const expected=src=>refs.get(src)||src;
    while(stack.length){
      const [a,b]=stack.pop();if(!a||!b||!a.data||!b.data)return false;
      const {data:ad,children:ac,...otherA}=a,{data:bd,children:bc,...otherB}=b;
      if(!equal(otherA,otherB)||Object.keys(ad).length!==Object.keys(bd).length||(ac||[]).length!==(bc||[]).length)return false;
      for(const k of Object.keys(ad)){
        const value=k==='image'?expected(ad[k]):k==='text'&&ad.richText?richSources(ad[k],expected):ad[k];
        if(!Object.prototype.hasOwnProperty.call(bd,k)||!equal(value,bd[k]))return false;
      }
      for(let i=0;i<(ac||[]).length;i++)stack.push([ac[i],bc[i]]);
    }
    return true;
  }
  async function hash(bytes) {
    if(!env.crypto?.subtle)throw Error('当前环境不支持可靠的图片校验');
    const b=new Uint8Array(await env.crypto.subtle.digest('SHA-256',bytes));
    return Array.from(b,v=>v.toString(16).padStart(2,'0')).join('');
  }
  async function decode(src) {
    const m=embedded.exec(src);if(!m)throw Error('不支持的内嵌图片格式');
    const ext=m[1].toLowerCase().replace(/^jpeg$/,'jpg');
    const blob=await (await env.fetch(src)).blob(), bytes=await blob.arrayBuffer();
    if(!bytes.byteLength)throw Error('空图片');
    return {blob:new env.Blob([bytes],{type:MIME[ext]}),sha:await hash(bytes),ext};
  }
  async function post(path,body) {
    const r=await env.fetch(path,{method:'POST',body:JSON.stringify(body),credentials:'same-origin'});
    if(!r.ok)throw Error(path+' HTTP '+r.status);
    const result=await r.json();if(result.code!==0)throw Error(path+': '+(result.msg||'请求失败'));
    return result.data;
  }
  async function read(path) {
    const r=await env.fetch('/api/file/getFile',{method:'POST',body:JSON.stringify({path}),credentials:'same-origin'});
    if(r.status===404){const e=Error('文件不存在: '+path);e.code=404;throw e;}
    if(!r.ok||r.status!==200){let data;try{data=await r.json();}catch(_){}const e=Error('读取文件失败: '+path);e.code=data?.code;throw e;}
    const blob=await r.blob();
    // SiYuan can return a JSON error with status 200. Never accept it as image bytes.
    if(!blob.size)throw Error('文件为空: '+path);
    return blob;
  }
  async function put(path,blob) {
    const form=new env.FormData();form.append('path',path);form.append('isDir','false');form.append('modeTime',String(Date.now()));form.append('file',blob,path.split('/').pop());
    const r=await env.fetch('/api/file/putFile',{method:'POST',body:form,credentials:'same-origin'});
    if(!r.ok)throw Error('写入文件失败: '+path);
    const data=await r.json();if(data.code!==0)throw Error(data.msg||'写入文件失败: '+path);
  }
  const io={hash,decode,post,read,put};
  async function verifiedPut(path,blob,expected,adapter=io) {
    await adapter.put(path,blob);
    if(await adapter.hash(await (await adapter.read(path)).arrayBuffer())!==expected)throw Error('写入后校验失败: '+path);
  }
  async function asset(src,adapter=io) {
    const {blob,sha,ext}=await adapter.decode(src);
    const url='/assets/kmind-image-'+sha+'-20000101000000-'+sha.slice(0,7)+'.'+ext, path='/data'+url;
    let existing;
    try {existing=await adapter.read(path);} catch (error) {if(error.code!==404)throw error;}
    if(existing){
      if(await adapter.hash(await existing.arrayBuffer())!==sha)throw Error('现有同名资源校验不一致，不会覆盖: '+url);
    }else await verifiedPut(path,blob,sha,adapter);
    return url;
  }
  async function register(urls,adapter=io) {
    if(!urls.length)return;
    const task=registryQueue.catch(()=>{}).then(async()=>{
      const data=await adapter.post('/api/notebook/lsNotebooks',{}),books=data.notebooks||[];
      let book=books.find(b=>b.name===REGISTRY);
      if(!book){const result=await adapter.post('/api/notebook/createNotebook',{name:REGISTRY});book=result.notebook||result;}
      if(!book?.id)throw Error('创建图片资源索引失败');
      if(book.closed)await adapter.post('/api/notebook/openNotebook',{notebook:book.id});
      const path='/图片引用-'+Date.now()+'-'+env.crypto.randomUUID().slice(0,8);
      const markdown='KMind 原图引用。请勿删除此文档，否则思源资源清理可能移除导图图片。\n\n'+[...new Set(urls)].map(url=>'[KMind 原图]('+url.slice(1)+')').join('\n\n');
      let id;
      for(let retry=0;retry<20&&!id;retry++){
        try {id=await adapter.post('/api/filetree/createDocWithMd',{notebook:book.id,path,markdown});}
        catch(error){if(!/metadata is not ready/i.test(error.message)||retry===19)throw error;await new Promise(resolve=>env.setTimeout(resolve,250));}
      }
      if(typeof id!=='string'||!id)throw Error('创建原图引用文档失败');
      // Read back ordinary document links, not just custom attrs.
      let confirmed=false;
      for(let retry=0;retry<30&&!confirmed;retry++){
        try{
          const result=await adapter.post('/api/block/getBlockKramdown',{id,mode:'md'});
          const text=result.kramdown||result.markdown||'';
          confirmed=urls.every(url=>text.includes(url.slice(1)));
        }catch(_){}
        if(!confirmed)await new Promise(resolve=>env.setTimeout(resolve,200));
      }
      if(!confirmed)throw Error('原图引用索引未确认，保留内嵌格式');
      for(const url of new Set(urls)) {
        const match=managed.exec(url);
        if(!match||await adapter.hash(await (await adapter.read('/data'+url)).arrayBuffer())!==match[1])throw Error('原图资源校验失败: '+url);
      }
    });
    registryQueue=task;return task;
  }
  async function stage(doc,{adapter=io,check=()=>true,progress=()=>{}}={}) {
    const plan=scan(doc,src=>embedded.test(src)),refs=new Map();let i=0;
    for(const src of plan.sources.keys()){
      if(!check())throw Error('导图已修改或关闭，迁移已中止');
      const url=await asset(src,adapter);refs.set(src,url);progress(++i,plan.sources.size);
      // Let the UI process input during long batches.
      await new Promise(resolve=>env.setTimeout(resolve,0));
    }
    if(!check())throw Error('导图已修改或关闭，迁移已中止');
    await register([...new Set(refs.values())],adapter);
    const out=replace(doc,refs);
    // Compare exact structure, metadata, text and dimensions after reversing.
    // Multiple textual encodings of identical bytes may share one asset. Validate
    // the forward replacement only; compare an independent scan and node counts.
    if(!verifyReplacement(doc,out,refs)||scan(out,src=>embedded.test(src)).count!==0||scan(out,src=>managed.test(src)).nodes!==plan.nodes)throw Error('节点或图片引用校验失败');
    if(!check())throw Error('导图已修改或关闭，迁移已中止');
    return {doc:out,plan,refs};
  }
  async function toDataURL(blob) {
    return new Promise((resolve,reject)=>{const reader=new env.FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(Error('读取图片失败'));reader.readAsDataURL(blob);});
  }
  async function complete(doc,adapter=io) {
    const plan=scan(doc,src=>!!localPath(src)),refs=new Map(),missing=[];
    if([...plan.unsupported].some(src=>localPath(src)||/(?:^|[\s,])\/?assets\//.test(src)))throw Error('部分富文本图片使用 srcset 或未加引号的路径，无法可靠打包。请先转换为普通图片。');
    for(const src of plan.sources.keys())try{
      const path=localPath(src);
      const b=await adapter.read(path),match=managed.exec(src);
      if(!/^image\//i.test(b.type))throw Error('不是图片');
      if(match&&await adapter.hash(await b.arrayBuffer())!==match[1])throw Error('原图校验失败');
      refs.set(src,await toDataURL(b));
    }catch(_){missing.push(src);}
    if(missing.length)throw Error('无法打包以下图片（未导出不完整文件）：\n'+missing.join('\n'));
    return replace(doc,refs);
  }
  async function download(doc,name) {
    const out=await complete(doc);
    if(roots(out)[0]?.data)delete roots(out)[0].data[enabledField];
    const blob=new env.Blob([JSON.stringify(out)],{type:'application/json'});
    const url=env.URL.createObjectURL(blob),a=env.document.createElement('a');
    a.href=url;a.download=(name||'KMind')+'.kmind';env.document.body.appendChild(a);a.click();a.remove();env.setTimeout(()=>env.URL.revokeObjectURL(url),30000);
  }
  function content(doc){const {view,...rest}=doc;return rest;}
  function live(ctx){
    const saved=ctx.$store.getters.mindMapFullDataWithConfig, map=ctx.mindMap.getData(true);
    const {root,roots:oldRoots,multiRoot,...meta}=saved;
    return {...meta,...map};
  }
  function alive(ctx,state){return !state.disposed&&!ctx.mindMap.opt.readonly&&!!ctx.mindMap.el?.isConnected&&supported(ctx.injectConfig?.type);}
  async function backupDir(ctx,save,backend) {
    const kind=ctx.injectConfig.type==='sy-widget'?'widget':ctx.injectConfig.type==='sy-plugin'?'plugin':'doc';
    const key=save.resourceKey(kind,ctx.injectConfig,kind==='widget'?backend.getWidgetBlockInfo():{});
    if(kind==='widget'&&!backend.getWidgetBlockInfo()?.id)throw Error('无法识别当前挂件');
    const id=await hash(new env.TextEncoder().encode(key));return BACKUPS+id+'/';
  }
  async function backup(doc,dir,save) {
    const path=dir+Date.now()+'-'+env.crypto.randomUUID().slice(0,8)+'.kmind';
    const {blob}=await save.serialize(doc);await verifiedPut(path,blob,await hash(await blob.arrayBuffer()));return path;
  }
  async function apply(ctx,next,original,check,storage,restoreView=false) {
    if(!check())throw Error('导图已修改或关闭，未替换当前导图');
    const map=ctx.mindMap, view=map.view.getTransformData();
    const load=(doc,keepView)=>{
      // A migration is a version boundary. The complete prior version is backed up.
      if(keepView){map.setData(doc.multiRoot?{multiRoot:true,roots:doc.roots}:doc.root);map.view.setTransformData(view);}
      else map.setFullData(doc);
      if(doc.config)ctx.$store.commit('setConfig',doc.config);
      if(doc.localConfig)ctx.$store.commit('setLocalConfig',doc.localConfig);
      const current=map.getData(true);ctx.$store.commit('setMindMapDataObject',current);return current;
    };
    const write=async current=>{const ok=await storage.d(current,{...ctx.injectConfig,app:map,manualSave:true});if(ok!==true)throw Error('导图保存未确认');};
    let current;
    try{current=load(next,!restoreView);await write(current);}
    catch(error){
      // Never roll back over an edit that happened while the confirmed write was pending.
      if(map.el?.isConnected&&current&&equal(content(current),content(map.getData(true)))){
        try{const previous=load(original,false);await write(previous);}catch(rollback){console.error('[KMind] 原导图仍可从备份恢复',rollback);}
      }
      throw Error(String(error.message||error)+'，请检查备份并重试');
    }
  }
  function stateFor(ctx){let s=editors.get(ctx);if(!s){s={busy:false,disposed:false,cancelled:false,committing:false,uploads:new Set()};editors.set(ctx,s);}return s;}
  async function migrate(ctx,storage,save,backend) {
    const s=stateFor(ctx);if(s.busy){if(!s.committing){s.cancelled=true;ctx.$message.info('正在取消图片迁移，已写入的原图不会删除');}return;}if(!alive(ctx,s))return;
    s.busy=true;s.cancelled=false;s.committing=false;let backupPath;
    try{
      const doc=live(ctx),plan=scan(doc,src=>embedded.test(src)),dir=await backupDir(ctx,save,backend);
      if(!plan.count){ctx.$message.info('没有可迁移的内嵌图片');return;}
      await ctx.$confirm('可迁移 '+plan.count+' 张引用（'+plan.sources.size+' 个不同内嵌内容），约 '+(plan.inlineChars/1048576).toFixed(1)+' MiB。跳过 '+plan.skipped.size+' 个其他图片来源。备份目录：'+dir+'\n会创建或使用 “'+REGISTRY+'” 笔记本保护原图；请勿删除索引。迁移后清空本次编辑的撤销历史，仍可恢复备份。跨设备同步尚须验收，请先在测试副本使用。','优化当前导图图片（实验）',{type:'warning',confirmButtonText:'备份并迁移',cancelButtonText:'取消'});
      const check=()=>!s.cancelled&&alive(ctx,s)&&equal(content(doc),content(live(ctx)));
      if(!check())throw Error('导图已修改，未执行迁移');
      backupPath=await backup(doc,dir,save);
      ctx.$message.info('备份已写入。迁移中再次点击“优化当前导图图片”可取消');
      const result=await stage(doc,{check,progress:(i,total)=>{if(i===total||i%10===0)ctx.$message.info('图片资源已处理 '+i+'/'+total);}});
      s.committing=true;await apply(ctx,enable(result.doc),doc,check,storage);
      ctx.$message.success('图片资源迁移成功，已保存原图和备份');
    }catch(e){if(e!=='cancel'&&e!=='close'){console.error('[KMind] image migration',e);ctx.$message.error(String(e.message||e)+(backupPath?'；备份：'+backupPath:''));}}
    finally{s.busy=false;s.cancelled=false;s.committing=false;}
  }
  async function restore(ctx,storage,save,backend) {
    const s=stateFor(ctx);if(s.busy||!alive(ctx,s))return;
    s.busy=true;let backupPath;
    try {
      const dir=await backupDir(ctx,save,backend),files=await post('/api/file/readDir',{path:dir});
      const candidates=(files||[]).filter(f=>!f.isDir&&/^\d{13}-[a-f0-9]{8}\.kmind$/.test(f.name)).map(f=>f.name).sort().reverse();
      if(!candidates.length){ctx.$message.info('没有可恢复的图片迁移备份');return;}
      const picked=await ctx.$prompt('输入备份文件名（默认最新），恢复前会另存当前版本：\n'+candidates.slice(0,10).join('\n'),'恢复图片迁移备份',{inputValue:candidates[0],confirmButtonText:'恢复',cancelButtonText:'取消',inputValidator:v=>candidates.includes(v)||'请选择列表中的备份文件名'});
      if(!candidates.includes(picked.value))throw Error('备份文件名无效');
      const doc=live(ctx),old=JSON.parse(await (await read(dir+picked.value)).text());
      if(!roots(old).length||!roots(old).every(x=>x&&x.data))throw Error('备份结构无效');
      for(const url of scan(old,src=>managed.test(src)).sources.keys()){const expected=managed.exec(url)[1];if(await hash(await (await read('/data'+url)).arrayBuffer())!==expected)throw Error('备份所需原图未就绪: '+url);}
      const check=()=>alive(ctx,s)&&equal(content(doc),content(live(ctx)));
      backupPath=await backup(doc,dir,save);
      s.committing=true;await apply(ctx,old,doc,check,storage,true);
      ctx.$message.success('备份已恢复，恢复前的版本也已保留');
    }catch(e){if(e!=='cancel'&&e!=='close')ctx.$message.error(String(e.message||e)+(backupPath?'；当前版本备份：'+backupPath:''));}
    finally{s.busy=false;s.cancelled=false;s.committing=false;}
  }
  function bind(ctx,storage,save,backend) {
    const s=stateFor(ctx);
    ctx.kmindResourcesMigrate=()=>migrate(ctx,storage,save,backend);
    ctx.kmindResourcesRestore=()=>restore(ctx,storage,save,backend);
    ctx.$bus.$on('kmindResourcesMigrate',ctx.kmindResourcesMigrate);
    ctx.$bus.$on('kmindResourcesRestore',ctx.kmindResourcesRestore);
    // Explicitly migrated maps opt in; all other maps retain legacy inline writes.
    if(ctx.mindMap?.opt){ctx.mindMap.opt.kmindShouldPrepareImage=src=>!s.busy&&alive(ctx,s)&&embedded.test(src)&&enabled(ctx.mindMap.isMultiRoot?{roots:ctx.mindMap.renderer.renderTree}:{root:ctx.mindMap.renderer.renderTree});ctx.mindMap.opt.kmindPrepareImage=async src=>{
      if(!ctx.mindMap.opt.kmindShouldPrepareImage(src))return src;
      const job=(async()=>{try{const url=await asset(src);await register([url]);return alive(ctx,s)?url:src;}catch(e){console.error('[KMind] resource upload failed',e);ctx.$message.warning('原图资源写入未确认，图片仍以内嵌方式保留，可重试迁移');return src;}})();
      s.uploads.add(job);try{return await job;}finally{s.uploads.delete(job);}
    };}
  }
  function dispose(ctx){
    const s=editors.get(ctx);if(s)s.disposed=true;
    if(ctx.kmindResourcesMigrate)ctx.$bus.$off('kmindResourcesMigrate',ctx.kmindResourcesMigrate);
    if(ctx.kmindResourcesRestore)ctx.$bus.$off('kmindResourcesRestore',ctx.kmindResourcesRestore);
    if(ctx.mindMap?.opt){delete ctx.mindMap.opt.kmindPrepareImage;delete ctx.mindMap.opt.kmindShouldPrepareImage;}
    editors.delete(ctx);
  }
  function isBusy(ctx){const s=editors.get(ctx);return !!(s&&(s.busy||s.uploads.size));}
  return {supported,scan,replace,stage,complete,download,asset,register,verifiedPut,richSources,enabled,enable,bind,dispose,isBusy,io,REGISTRY,BACKUPS};
}
module.exports = createImageResources;

