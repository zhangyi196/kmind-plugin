'use strict';
const assert=require('node:assert/strict');
const {webcrypto}=require('node:crypto');
const create=require('../scripts/image-resources.cjs');
const save=require('../scripts/save-performance.cjs')();
const env={crypto:webcrypto,fetch,Blob,TextEncoder,setTimeout:fn=>setTimeout(fn,0)};
const first=create(env);
const files=new Map(),docs=new Map(),calls=[];
let fail='';
const adapter={
  ...first.io,
  async put(path,blob){files.set(path,blob);},
  async read(path){if(files.has(path))return files.get(path);throw Object.assign(Error('missing'),{code:404});},
  async post(path,b){
    const op=path.split('/').pop();calls.push(op);
    if(fail===op)throw Error('injected '+op);
    switch(op){
      case 'lsNotebooks':return {notebooks:[{name:first.REGISTRY,id:'registry'}]};
      case 'listDocsByPath':assert.equal(b.notebook,'registry');return {files:[...docs.values()]};
      case 'getBlockInfo':return {rootTitle:'同名/作品集'};
      case 'createDocWithMd':{
        assert.equal(b.path.slice(1).includes('/'),false);
        const id='20261226154809-abcdef'+docs.size;
        docs.set(id,{id,name:b.path.slice(1),content:b.markdown});return id;
      }
      case 'getBlockKramdown':return {kramdown:docs.get(b.id).content};
      case 'renameDocByID':docs.get(b.id).name=b.title;return;
      case 'appendBlock':
        assert.equal(b.dataType,'markdown');
        if(fail!=='silent')docs.get(b.parentID).content+='\n\n'+b.data;
        if(fail==='afterAppend')throw Error('lost response');
        return [];
      default:throw Error(op);
    }
  }
};
const links=id=>docs.get(id).content.match(/\[KMind 原图\]\([^)]+\)/g);
const owner=(config,widget={},text='中心主题')=>first.registryOwner({injectConfig:config},{root:{data:{text}}},save,{getWidgetBlockInfo:()=>widget},adapter);
const src=n=>'data:image/png;base64,'+Buffer.from([n,2,3,4]).toString('base64');
(async()=>{
  const doc=await owner({type:'sy-doctree-doc-dom',syDocId:'owner-1'});
  const other=await owner({type:'sy-doctree-doc-dom',syDocId:'owner-2'});
  assert.equal(doc.title,'同名／作品集');assert.notEqual(doc.key,other.key);
  assert.equal(doc.key,(await owner({type:'sy-doctree-doc',syDocId:'owner-1',doctreeDocPath:'assets/kmind-doctree-doc-owner-1.kmind'})).key);
  const widget=await owner({type:'sy-widget'},{id:'abc'});
  assert.equal(widget.title,'中心主题');
  assert.equal(widget.key,(await owner({type:'sy-widget'},{id:'abc',dataAssets:'assets/kmind-abc.kmind'},'新主题')).key);
  const dock=await owner({type:'sy-plugin',name:'角色-方案-20261225000000-abc4567.kmind'});
  assert.equal(dock.title,'角色-方案');
  assert.equal(dock.key,(await owner({type:'sy-plugin',name:'重命名-20261225000000-abc4567'})).key);
  const [a,b,c,d]=await Promise.all([1,2,3,4].map(n=>first.asset(src(n),adapter)));
  // Upgrade: import the current managed references, leave unrelated legacy docs intact.
  docs.set('old',{id:'old',name:'图片引用-1798284000123-abcdef12',content:'old'});
  const mixed={root:{data:{image:a},children:[{data:{image:src(2)}}]}};
  await first.stage(mixed,{adapter,owner:doc});
  const id='20261226154809-abcdef1';
  assert.match(docs.get(id).name,/^图片引用-同名／作品集-26\/12\/26-15\.48-[a-f0-9]{16}$/);
  assert.equal(links(id).length,2);
  const datedName=docs.get(id).name;
  // The old undated title must be upgraded on the same document, even
  // if a previous attempt failed between creation and rename.
  docs.get(id).name=datedName.replace('-26/12/26-15.48','');
  const reopened=create(env);
  assert.equal(await reopened.register([a],adapter,doc),id);
  assert.equal(docs.get(id).name,datedName);
  const results=await Promise.all([[a,b],[c],[b,c]].map(urls=>reopened.register(urls,adapter,doc)));
  assert.deepEqual(results,[id,id,id]);assert.equal(links(id).length,3);
  assert.equal(calls.filter(op=>op==='appendBlock').length,1);
  assert.equal(calls.filter(op=>op==='renameDocByID').length,2);
  const suffix=docs.get(id).name.slice(-16);
  await reopened.register([c],adapter,{...doc,title:'新名称'});
  assert.equal(docs.get(id).name,'图片引用-新名称-26/12/26-15.48-'+suffix);
  const otherId=await reopened.register([a],adapter,other);
  assert.notEqual(id,otherId);assert.notEqual(suffix,docs.get(otherId).name.slice(-16));
  for(fail of ['listDocsByPath','getBlockKramdown','appendBlock','silent','afterAppend']){
    await assert.rejects(reopened.register([d],adapter,doc));assert.equal(docs.size,3);
  }
  fail='';
  assert.equal(await create(env).register([d],adapter,doc),id);
  assert.equal(links(id).length,4);assert.equal(new Set(links(id)).size,4);
  assert.equal(links(otherId).length,1);assert.equal(docs.get('old').content,'old');
  assert.equal(calls.filter(op=>op==='createDocWithMd').length,2);
  console.log('Per-map registry: names, stable identity, legacy links, reopen, concurrent batches, rename, isolation, lost response and retry passed.');
})().catch(error=>{console.error(error);process.exitCode=1;});
