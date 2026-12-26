'use strict';
// Automatic, verified resource separation. Keep the actual originals in SiYuan assets, with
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
  const candidate = src => typeof src==="string"&&src.slice(0,11).toLowerCase()==="data:image/"&&embedded.test(src);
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
  // Large old maps can contain tens of megabytes of encoded originals. Split
  // candidate validation into short tasks so the input/render loop can run.
  async function scanAutomatic(doc,check) {
    const result={sources:new Map(),skipped:new Set(),unsupported:new Set(),count:0,nodes:0,inlineChars:0};
    const stack=roots(doc).slice().reverse();let started=Date.now();
    while(stack.length){
      if(!check())throw Error('导图已修改或关闭，迁移已中止');
      const node=stack.pop();if(!node?.data)continue;
      const part=scan({root:{data:node.data}},candidate);
      for(const [src,n] of part.sources)result.sources.set(src,(result.sources.get(src)||0)+n);
      for(const k of part.skipped)result.skipped.add(k);
      for(const k of part.unsupported)result.unsupported.add(k);
      result.count+=part.count;result.nodes+=part.nodes;result.inlineChars+=part.inlineChars;
      for(let i=(node.children||[]).length-1;i>=0;i--)stack.push(node.children[i]);
      if(Date.now()-started>=6){await new Promise(r=>env.setTimeout(r,0));started=Date.now();}
    }
    return result;
  }
  function replace(doc,refs) {
    const out=clone(doc);replaceInPlace(out,refs);return out;
  }
  function replaceInPlace(doc,refs,memo=new Map()) {
    const apply=src=>refs.get(src)||src;
    visit(doc,d=>{
      if(typeof d.image==='string'&&refs.has(d.image))d.image=apply(d.image);
      if(d.richText&&typeof d.text==='string'){
        if(!memo.has(d.text))memo.set(d.text,richSources(d.text,apply));
        const next=memo.get(d.text);if(next!==d.text)d.text=next;
      }
    });
    return doc;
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
  const registryIntro='KMind 原图引用。请勿删除此文档，否则思源资源清理可能移除导图图片。';
  function plainTitle(value) {
    // A slash would create another document level in createDocWithMd.
    return Array.from(String(value||'').replace(/[\x00-\x1f\x7f]/g,' ').replace(/[\\\/]/g,'／')
      .replace(/\s+/g,' ').trim()).slice(0,80).join('');
  }
  function rootTitle(doc) {
    const data=roots(doc)[0]?.data;
    if(!data?.richText)return plainTitle(data?.text);
    if(!env.document)return '';
    const template=env.document.createElement('template');
    template.innerHTML=String(data.text||'');
    return plainTitle(template.content.textContent);
  }
  async function registryOwner(ctx,doc,save,backend,adapter=io) {
    const cfg=ctx.injectConfig;
    let key,title;
    if(cfg.type==='sy-plugin'){
      // Dock files carry a persistent SiYuan node ID across file renames.
      const file=String(cfg.name||'').replace(/\.kmind$/i,'');
      if(!file)throw Error('无法识别当前导图');
      const match=/^(.+)-(\d{14}-[a-z0-9]{7}|\d{13})$/i.exec(file);
      key=match?'dock:'+match[2]:save.resourceKey('plugin',cfg);
      title=match?match[1]:file;
    }else if(cfg.type==='sy-widget'){
      const widget=backend.getWidgetBlockInfo();
      if(!widget?.id)throw Error('无法识别当前挂件');
      key=save.resourceKey('widget',cfg,widget);
      title=widget.blockNode?.getAttribute?.('name')||rootTitle(doc);
    }else{
      if(!cfg.syDocId&&!cfg.doctreeDocPath)throw Error('无法识别当前文档导图');
      key=save.resourceKey('doc',cfg);
      // The title injected at mount may predate a rename in the document tree.
      if(cfg.syDocId){
        try{title=(await adapter.post('/api/block/getBlockInfo',{id:cfg.syDocId}))?.rootTitle;}
        catch(_){ /* Older hosts may only provide the injected title. */ }
      }
      title=title||cfg.doctreeDocInitTitle||rootTitle(doc);
    }
    return {key,title:plainTitle(title)||'未命名'};
  }
  async function registryText(adapter,id) {
    const result=await adapter.post('/api/block/getBlockKramdown',{id,mode:'md'});
    const text=result?.kramdown??result?.markdown;
    if(typeof text!=='string'||!text.includes(registryIntro))throw Error('无法确认图片引用文档，未修改索引');
    return text;
  }
  async function findRegistryDoc(adapter,notebook,suffix) {
    // The file tree sees a just-created document before the SQL index catches up.
    const maxListCount=100000;
    const result=await adapter.post('/api/filetree/listDocsByPath',{notebook,path:'/',maxListCount});
    if(!Array.isArray(result?.files))throw Error('无法读取图片资源索引目录');
    const matches=result.files.filter(file=>file.name?.startsWith('图片引用-')&&file.name.replace(/\.sy$/,'').endsWith(suffix));
    if(matches.length>1||matches.length&&!matches[0].id)throw Error('图片引用文档存在冲突，保留内嵌格式');
    if(!matches.length&&result.files.length>=maxListCount)throw Error('图片资源索引目录过大，无法确认已有文档');
    return matches[0];
  }
  function registryStamp(id,previousTitle) {
    // SiYuan IDs start with the local creation time YYYYMMDDhhmmss.
    // This also dates pre-upgrade entries without changing the map hash.
    const created=/^\d{2}(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})\d{2}-/.exec(id);
    if(created)return created[1]+'/'+created[2]+'/'+created[3]+'-'+created[4]+'.'+created[5];
    const saved=/-(\d{2}\/\d{2}\/\d{2}-\d{2}\.\d{2})-[a-f0-9]{16}$/.exec(previousTitle);
    if(saved)return saved[1];
    const now=new Date(),pad=n=>String(n).padStart(2,'0');
    return [now.getFullYear()%100,now.getMonth()+1,now.getDate()].map(pad).join('/')+'-'+pad(now.getHours())+'.'+pad(now.getMinutes());
  }
  async function register(urls,adapter=io,owner,existing=[]) {
    if(!urls.length)return;
    if(!owner?.key)throw Error('缺少导图标识，无法登记图片');
    const suffix='-'+(await hash(new env.TextEncoder().encode(owner.key))).slice(0,16);
    const prefix='图片引用-'+(plainTitle(owner.title)||'未命名');
    const originals=[...new Set(urls)];
    const all=[...new Set([...existing,...originals])];
    if(!all.every(url=>managed.test(url)))throw Error('无效的原图资源路径');
    const links=items=>items.map(url=>'[KMind 原图]('+url.slice(1)+')').join('\n\n');
    const indexed=text=>new Set(Array.from(text.matchAll(/\[KMind 原图\]\((assets\/kmind-image-[^)]+)\)/g),m=>'/'+m[1]));
    const work=async()=>{
      const data=await adapter.post('/api/notebook/lsNotebooks',{}),books=data.notebooks||[];
      let book=books.find(b=>b.name===REGISTRY);
      if(!book){const result=await adapter.post('/api/notebook/createNotebook',{name:REGISTRY});book=result.notebook||result;}
      if(!book?.id)throw Error('创建图片资源索引失败');
      if(book.closed)await adapter.post('/api/notebook/openNotebook',{notebook:book.id});
      let id,confirmed=false;
      for(let retry=0;retry<20&&!id;retry++){
        try {
          const doc=await findRegistryDoc(adapter,book.id,suffix);
          if(doc){
            id=doc.id;
            const known=indexed(await registryText(adapter,id));
            const missing=all.filter(url=>!known.has(url));
            if(missing.length)await adapter.post('/api/block/appendBlock',{parentID:id,dataType:'markdown',data:links(missing)});
            else confirmed=true;
          }else{
            id=await adapter.post('/api/filetree/createDocWithMd',{notebook:book.id,path:'/'+prefix+suffix,markdown:registryIntro+'\n\n'+links(all)});
            if(typeof id!=='string'||!id)throw Error('创建原图引用文档失败');
          }
          // createDocWithMd treats '/' as a hierarchy. Set the dated display
          // title by ID so the registry remains a single top-level document.
          const previous=doc?.name.replace(/\.sy$/,'')||'';
          const title=prefix+'-'+registryStamp(id,previous)+suffix;
          if(previous!==title)await adapter.post('/api/filetree/renameDocByID',{id,title});
        }catch(error){
          if(id||!/metadata is not ready/i.test(error.message)||retry===19)throw error;
          await new Promise(resolve=>env.setTimeout(resolve,250));
        }
      }
      // Verify ordinary links even after an append. Never delete old links:
      // history and backups may still use them. Only rehash newly staged bytes.
      for(let retry=0;retry<30&&!confirmed;retry++){
        try{
          const known=indexed(await registryText(adapter,id));
          confirmed=all.every(url=>known.has(url));
        }catch(_){}
        if(!confirmed)await new Promise(resolve=>env.setTimeout(resolve,200));
      }
      if(!confirmed)throw Error('原图引用索引未确认，保留内嵌格式');
      for(const url of originals) {
        const match=managed.exec(url);
        if(await adapter.hash(await (await adapter.read('/data'+url)).arrayBuffer())!==match[1])throw Error('原图资源校验失败: '+url);
      }
      return id;
    };
    const task=registryQueue.catch(()=>{}).then(()=>env.navigator?.locks?.request?env.navigator.locks.request('kmind-image-resource-registry',work):work());
    registryQueue=task;return task;
  }
  async function stage(doc,{adapter=io,owner,check=()=>true,progress=()=>{},plan=scan(doc,src=>embedded.test(src))}={}) {
    const refs=new Map();let i=0;
    for(const src of plan.sources.keys()){
      if(!check())throw Error('导图已修改或关闭，迁移已中止');
      const url=await asset(src,adapter);refs.set(src,url);progress(++i,plan.sources.size);
      // Let the UI process input during long batches.
      await new Promise(resolve=>env.setTimeout(resolve,0));
    }
    if(!check())throw Error('导图已修改或关闭，迁移已中止');
    // Seed existing optimized references too, including those from legacy batches.
    const existing=scan(doc,src=>managed.test(src)).sources;
    await register([...refs.values()],adapter,owner,existing.keys());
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
  function alive(ctx,state){return !state.disposed&&!ctx.mindMap.opt?.readonly&&!!ctx.mindMap.el?.isConnected&&supported(ctx.injectConfig?.type);}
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
  function stateFor(ctx){let s=editors.get(ctx);if(!s){s={busy:false,disposed:false,cancelled:false,committing:false,uploads:new Set(),timer:null,pending:null,revision:0,dirty:false,automatic:false,failed:false,saveFailed:false,status:"",backedUp:null};editors.set(ctx,s);}return s;}
  // The preference is owned by the plugin's existing global.kmindconf. Read
  // the current parent configuration, not the value captured when a tab opened.
  function autoEnabled(ctx) {
    try {const global=env.parent?.kmindApi?.globalConfig||env.kmindApi?.globalConfig;if(global)return global.autoOptimizeImageResources!==false;}catch(_){}
    return ctx.globalConfig?.autoOptimizeImageResources!==false;
  }
  const treeDoc=tree=>Array.isArray(tree)?{multiRoot:true,roots:tree}:{root:tree};
  // Selection/collapse and camera movement are not content edits. Ignore only
  // these transient node fields, not image dimensions, text, order or structure.
  function sameTree(a,b,ignoreCollapse=true) {
    const ar=roots(a),br=roots(b);
    if(ar.length!==br.length)return false;
    const stack=ar.map((node,i)=>[node,br[i]]);
    while(stack.length){
      const [x,y]=stack.pop();
      if(!x||!y||!x.data||!y.data)return false;
      const omit=d=>Object.fromEntries(Object.entries(d).filter(([k])=>k!=='isActive'&&(!ignoreCollapse||k!=='expand')));
      if(!equal(omit(x.data),omit(y.data))||(x.children||[]).length!==(y.children||[]).length)return false;
      for(let i=0;i<(x.children||[]).length;i++)stack.push([x.children[i],y.children[i]]);
    }
    return true;
  }
  const hasInline=doc=>{let found=false;visit(doc,d=>{if(found)return;found=typeof d.image==='string'&&d.image.slice(0,11).toLowerCase()==='data:image/'||!!d.richText&&typeof d.text==='string'&&/data:image\//i.test(d.text);});return found;};
  function sameEdit(a,b) {
    return !!(a&&b)&&sameTree(a,b)&&equal(a.layout,b.layout)&&equal(a.theme,b.theme)&&!!a.multiRoot===!!b.multiRoot;
  }
  function sameSaved(a,b) {
    // Do not copy stale view, config, or tree into the editor: the actual
    // substitution below operates on live data only after verifying its content.
    return sameEdit(a,b)&&equal(a.config,b.config)&&equal(a.localConfig,b.localConfig);
  }
  function status(ctx,s,value) {
    if(s.disposed||s.status===value)return;
    s.status=value;
    ctx.$store.commit('setKmindImageResourceStatus',value);
  }
  function cancelPending(ctx,s) {
    if(s.timer!==null)env.clearTimeout(s.timer);
    s.timer=null;s.pending=null;s.dirty=false;s.failed=false;
    status(ctx,s,'');
  }
  function recordEdit(ctx,s,data) {
    if(s.disposed||!supported(ctx.injectConfig?.type))return false;
    const changed=!sameEdit(s.baseline,data);
    if(!changed)return false;
    s.baseline=data;
    // Explicit migration and restoration own their saves and must never be
    // interpreted as a new content edit by the automatic path.
    if(s.busy&&!s.automatic)return true;
    s.revision++;s.dirty=true;s.failed=false;s.saveFailed=false;s.backedUp=null;
    s.pending=null;
    if(s.timer!==null)env.clearTimeout(s.timer);s.timer=null;
    return true;
  }
  function schedule(ctx,s,delay=650) {
    if(s.disposed||s.busy||!s.pending||s.timer!==null)return;
    s.timer=env.setTimeout(()=>{s.timer=null;void autoOptimize(ctx,s);},delay);
  }
  function confirmed(ctx,s,doc,ok,options={}) {
    if(s.disposed||s.busy&&!s.automatic||options.kmindResourceCommit)return;
    if(!alive(ctx,s))return;
    // Layout/theme/map-style saves may not emit data_change. Detect these from
    // the actual written metadata without walking the tree on ordinary pans.
    const metaChanged=!equal(s.baseline.layout,doc.layout)||!equal(s.baseline.theme,doc.theme)||!equal(s.baselineConfig,doc.config);
    if(metaChanged&&!s.dirty){
      s.baseline=live(ctx);s.baselineConfig=doc.config;s.revision++;s.dirty=true;s.pending=null;
    }
    if(!s.dirty)return;
    if(!ok){
      if(!s.saveFailed){s.saveFailed=true;status(ctx,s,'导图保存失败，可重试');ctx.$message.error('导图保存失败，图片优化未开始，请重新保存');}
      return;
    }
    // A view save may have coalesced a content save. Use the exact actual
    // successful snapshot, checked against the latest editor state.
    if(!sameSaved(doc,live(ctx)))return;
    s.dirty=false;s.saveFailed=false;s.viewProtected=false;s.baselineConfig=doc.config;
    if(!autoEnabled(ctx)){cancelPending(ctx,s);return;}
    // Fast prefix check avoids validating every large base64 string on saves
    // that would never need resource separation.
    if(!hasInline(doc)){s.pending=null;status(ctx,s,'');return;}
    s.pending={doc,revision:s.revision};schedule(ctx,s);
  }
  function applyLiveRefs(ctx,refs) {
    const map=ctx.mindMap,tree=treeDoc(map.renderer.renderTree),memo=new Map();
    replaceInPlace(tree,refs,memo);enable(tree);
    // History entries contain pure trees. Change only the storage representation
    // of the same originals, including redo entries, with no extra undo step.
    for(const item of map.command.history||[]){
      const doc=treeDoc(item);replaceInPlace(doc,refs,memo);enable(doc);
    }
    const current=map.getData(true);
    ctx.$store.commit('setMindMapDataObject',current);
    return current;
  }
  async function autoOptimize(ctx,s) {
    if(s.busy||!s.pending)return;
    if(!alive(ctx,s)||!autoEnabled(ctx)){cancelPending(ctx,s);return;}
    const map=ctx.mindMap;
    const motion=()=>Date.now()-(s.lastViewChange||0)<200;
    const interacting=()=>map.renderer.isRendering||map.renderer.textEdit?.isShowTextEdit?.()||!!map.nodeImgAdjust?.drag||s.nodeDragging;
    if(s.pending.result&&motion()){schedule(ctx,s,300);return;}
    // Do not rebuild a rich-text editor while its uncommitted input is open,
    // nor replace data during an existing render pass.
    if(interacting()){
      status(ctx,s,'等待当前编辑完成');schedule(ctx,s,300);return;
    }
    const job=s.pending;s.pending=null;
    const {doc,revision}=job;
    const check=()=>alive(ctx,s)&&autoEnabled(ctx)&&!s.cancelled&&s.revision===revision;
    const fresh=()=>check()&&sameSaved(doc,live(ctx));
    if(!fresh())return;
    s.busy=true;s.automatic=true;s.cancelled=false;s.committing=false;
    try {
      if(!job.plan)status(ctx,s,'正在检查图片资源');
      const plan=job.plan||(job.plan=await scanAutomatic(doc,check));
      if(!plan.count){status(ctx,s,'');return;}
      // The first migration is backed up from the actual successful save,
      // including edits made immediately before the migration.
      if(!enabled(doc)&&(!s.backedUp||!sameSaved(s.backedUp,doc))){
        status(ctx,s,'正在备份导图');
        const dir=await backupDir(ctx,s.save,s.backend);
        if(!check())return;
        await backup(doc,dir,s.save);if(s.revision===revision)s.backedUp=doc;
      }
      if(!check())return;
      const result=job.result||(job.result=await stage(doc,{owner:await registryOwner(ctx,doc,s.save,s.backend),plan,check,progress:(i,total)=>status(ctx,s,'正在优化图片 '+i+'/'+total)}));
      if(!fresh())return;
      if(motion()||interacting()){s.pending=job;status(ctx,s,'图片已校验，等待空闲保存');return;}
      // No async gap between the final check, live replacement, and submitting
      // the new snapshot to the SAME ordered/coalescing save queue. Any edit
      // during the ensuing file write is captured after this substitution.
      s.committing=true;
      const current=applyLiveRefs(ctx,result.refs);
      s.baseline=current;s.backedUp=null;
      const write=s.storage.d(current,{...ctx.injectConfig,app:map,manualSave:true,kmindResourceCommit:true});
      map.render();
      if(await write!==true)throw Error('优化后的导图写入未确认');
      s.failed=false;
      if(!s.disposed)s.save.publish?.(ctx);
      status(ctx,s,'');
    }catch(error) {
      // When superseded, let the next confirmed content save take over.
      if(!alive(ctx,s)||!autoEnabled(ctx)||s.cancelled||s.revision!==revision&&!s.committing)return;
      console.error('[KMind] Automatic image optimization',error);
      s.failed=true;status(ctx,s,'图片优化未完成，可重试');
      ctx.$message.warning(s.committing?'导图原版本已保存，优化结果保存未确认，请重试':'导图已保存，部分图片未优化，请在更多中重试');
    }finally{
      s.busy=false;s.automatic=false;s.committing=false;s.cancelled=false;
      if(s.pending)schedule(ctx,s,300);else if(!s.failed)status(ctx,s,'');
    }
  }
  async function retry(ctx,s) {
    if(!alive(ctx,s)||s.busy)return;
    if(!autoEnabled(ctx)){ctx.$message.info('自动优化已关闭，可使用手动优化');return;}
    // First confirm the latest editor state before trying another migration.
    s.dirty=true;s.failed=false;s.saveFailed=false;s.revision++;
    const data=ctx.mindMap.getData(true);s.baseline=data;
    ctx.$store.commit('setMindMapDataObject',data);
    try{
      const ok=await s.storage.d(data,{...ctx.injectConfig,app:ctx.mindMap,manualSave:true});
      if(ok!==true)throw Error('导图保存未确认');
      if(!s.pending&&!s.busy&&!s.dirty)status(ctx,s,'');
    }catch(error){s.failed=true;status(ctx,s,'图片优化未完成，可重试');ctx.$message.error('导图保存失败，请重试');}
  }
  async function migrate(ctx,storage,save,backend) {
    const s=stateFor(ctx);if(s.busy){if(!s.committing){s.cancelled=true;ctx.$message.info('正在取消图片迁移，已写入的原图不会删除');}return;}if(!alive(ctx,s))return;
    cancelPending(ctx,s);s.busy=true;s.cancelled=false;s.committing=false;let backupPath;
    try{
      const doc=live(ctx),plan=scan(doc,src=>embedded.test(src)),dir=await backupDir(ctx,save,backend);
      if(!plan.count){ctx.$message.info('没有可迁移的内嵌图片');return;}
      await ctx.$confirm('可迁移 '+plan.count+' 张引用（'+plan.sources.size+' 个不同内嵌内容），约 '+(plan.inlineChars/1048576).toFixed(1)+' MiB。跳过 '+plan.skipped.size+' 个其他图片来源。备份目录：'+dir+'\n会创建或使用 “'+REGISTRY+'” 笔记本保护原图；请勿删除索引。迁移后清空本次编辑的撤销历史，仍可恢复备份。跨设备同步尚须验收，请先在测试副本使用。','优化当前导图图片（实验）',{type:'warning',confirmButtonText:'备份并迁移',cancelButtonText:'取消'});
      const check=()=>!s.cancelled&&alive(ctx,s)&&equal(content(doc),content(live(ctx)));
      if(!check())throw Error('导图已修改，未执行迁移');
      backupPath=await backup(doc,dir,save);
      ctx.$message.info('备份已写入。迁移中再次点击“优化当前导图图片”可取消');
      const result=await stage(doc,{owner:await registryOwner(ctx,doc,save,backend),check,progress:(i,total)=>{if(i===total||i%10===0)ctx.$message.info('图片资源已处理 '+i+'/'+total);}});
      s.committing=true;await apply(ctx,enable(result.doc),doc,check,storage);
      ctx.$message.success('图片资源迁移成功，已保存原图和备份');
    }catch(e){if(e!=='cancel'&&e!=='close'){console.error('[KMind] image migration',e);ctx.$message.error(String(e.message||e)+(backupPath?'；备份：'+backupPath:''));}}
    finally{s.baseline=ctx.mindMap.getData(true);s.baselineConfig=ctx.$store.getters.mindMapFullDataWithConfig.config;s.viewProtected=hasInline(s.baseline);s.busy=false;s.cancelled=false;s.committing=false;}
  }
  async function restore(ctx,storage,save,backend) {
    const s=stateFor(ctx);if(!alive(ctx,s))return;if(s.busy){ctx.$message.info('图片资源正在处理，请完成后再恢复备份');return;}
    cancelPending(ctx,s);s.busy=true;let backupPath;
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
    finally{s.baseline=ctx.mindMap.getData(true);s.baselineConfig=ctx.$store.getters.mindMapFullDataWithConfig.config;s.viewProtected=hasInline(s.baseline);s.busy=false;s.cancelled=false;s.committing=false;}
  }
  function bind(ctx,storage,save,backend) {
    const s=stateFor(ctx);
    ctx.kmindResourcesMigrate=()=>migrate(ctx,storage,save,backend);
    ctx.kmindResourcesRestore=()=>restore(ctx,storage,save,backend);
    ctx.$bus.$on('kmindResourcesMigrate',ctx.kmindResourcesMigrate);
    ctx.$bus.$on('kmindResourcesRestore',ctx.kmindResourcesRestore);
    if(!supported(ctx.injectConfig?.type))return;
    s.storage=storage;s.save=save;s.backend=backend;s.baseline=ctx.mindMap.getData(true);
    s.baselineConfig=ctx.$store.getters.mindMapFullDataWithConfig.config;
    s.viewProtected=!ctx.isNewKMind&&hasInline(s.baseline);
    ctx.kmindResourcesProtectView=()=>autoEnabled(ctx)&&!s.dirty&&(s.viewProtected||s.automatic||!!s.pending);
    ctx.kmindResourcesViewChanged=()=>{s.lastViewChange=Date.now();};
    s.startDrag=()=>{s.nodeDragging=true;};s.endDrag=()=>{s.nodeDragging=false;};
    ctx.mindMap.on?.('node_dragging',s.startDrag);ctx.mindMap.on?.('node_dragend',s.endDrag);ctx.mindMap.on?.('mouseup',s.endDrag);
    ctx.kmindResourcesRecordEdit=data=>recordEdit(ctx,s,data);
    s.unobserve=save.observe(ctx.mindMap,(data,ok,options)=>confirmed(ctx,s,data,ok,options));
    ctx.kmindResourcesRetry=()=>retry(ctx,s);
    ctx.$bus.$on('kmindResourcesRetry',ctx.kmindResourcesRetry);
    // Paste/upload/drag must show the original immediately. All paths (also
    // rich text and imports) are normalized AFTER their successful save.
    if(ctx.mindMap?.opt)ctx.mindMap.opt.kmindShouldPrepareImage=()=>false;
  }
  function dispose(ctx){
    const s=editors.get(ctx);if(s){s.disposed=true;s.unobserve?.();if(s.timer!==null)env.clearTimeout(s.timer);s.pending=null;
      if(s.startDrag){ctx.mindMap?.off?.('node_dragging',s.startDrag);ctx.mindMap?.off?.('node_dragend',s.endDrag);ctx.mindMap?.off?.('mouseup',s.endDrag);}}
    if(ctx.kmindResourcesMigrate)ctx.$bus.$off('kmindResourcesMigrate',ctx.kmindResourcesMigrate);
    if(ctx.kmindResourcesRestore)ctx.$bus.$off('kmindResourcesRestore',ctx.kmindResourcesRestore);
    if(ctx.kmindResourcesRetry)ctx.$bus.$off('kmindResourcesRetry',ctx.kmindResourcesRetry);
    delete ctx.kmindResourcesRecordEdit;delete ctx.kmindResourcesProtectView;delete ctx.kmindResourcesViewChanged;
    if(ctx.mindMap?.opt){delete ctx.mindMap.opt.kmindPrepareImage;delete ctx.mindMap.opt.kmindShouldPrepareImage;}
    editors.delete(ctx);
  }
  function isBusy(ctx){const s=editors.get(ctx);return !!(s&&(s.busy&&!s.automatic||s.uploads.size));}
  return {supported,scan,replace,stage,complete,download,asset,register,registryOwner,verifiedPut,richSources,enabled,enable,bind,dispose,isBusy,io,REGISTRY,BACKUPS};
}
module.exports = createImageResources;

