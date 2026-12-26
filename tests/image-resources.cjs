'use strict';
const assert=require('node:assert/strict');
const {webcrypto}=require('node:crypto');
const create=require('../scripts/image-resources.cjs');
const resource=create({...globalThis,crypto:webcrypto,fetch,Blob,FormData,URL,setTimeout,TextEncoder});
const owner={key:'demo',title:'示例导图'};
const a='data:image/png;base64,AAECAwQ=';
const b='data:image/png;base64,BQYHCAk=';
const external='https://example.invalid/image.png';
const source={multiRoot:true,roots:[{data:{text:'Root',image:a,imageSize:{width:300,height:200,custom:true},expand:false},children:[
 {data:{text:'<p title="unchanged">字<img alt="a" src="'+b+'" width="120" height="80">!</p>',richText:true},children:[]},
 {data:{text:'duplicate',image:a},children:[]},
 {data:{text:'external',image:external},children:[]}]},{data:{text:'second',image:b},children:[]}]};
function adapter(options={}){
 const files=new Map(),events=[];let markdown='',title='';
 const io={decode:resource.io.decode,hash:resource.io.hash,
  async read(path){if(!files.has(path)){const e=Error('missing');e.code=404;throw e;}return files.get(path);},
  async put(path,blob){if(options.failPut)throw Error('disk full');events.push(['put',path]);files.set(path,options.corrupt?new Blob(['bad']):blob);},
  async post(path,body){events.push(['post',path]);if(path.endsWith('lsNotebooks'))return {notebooks:[]};if(path.endsWith('createNotebook'))return {notebook:{id:'test'}};if(path.endsWith('listDocsByPath'))return {files:title?[{name:title,id:'doc'}]:[]};if(path.endsWith('createDocWithMd')){title=body.path.slice(1);if(options.failRegistry)throw Error('index failed');markdown=body.markdown;return 'doc';}if(path.endsWith('renameDocByID')){title=body.title;return;}if(path.endsWith('getBlockKramdown'))return {kramdown:markdown};throw Error(path);}
 };return {io,files,events};
}
(async()=>{
 const before=JSON.stringify(source),plan=resource.scan(source,s=>s.startsWith('data:image'));
 assert.equal(plan.count,4);assert.equal(plan.sources.size,2);assert.equal(plan.nodes,5);
 const fake=adapter(),result=await resource.stage(source,{owner,adapter:fake.io});
 assert.equal(JSON.stringify(source),before);assert.equal(result.refs.size,2);
 assert.equal(fake.files.size,2);assert.equal(result.doc.roots[0].children[2].data.image,external);
 assert.deepEqual(result.doc.roots[0].data.imageSize,source.roots[0].data.imageSize);
 assert.equal(result.doc.roots[0].data.expand,false);
 assert.equal(result.doc.roots[0].children[1].data.image,result.doc.roots[0].data.image);
 const revert=new Map([...result.refs].map(([original,url])=>[url,original]));
 assert.deepEqual(resource.replace(result.doc,revert),source);
 await resource.stage(source,{owner,adapter:fake.io});assert.equal(fake.events.filter(e=>e[0]==='put').length,2);
 // No overwrite if an existing resource file is corrupted or cannot be read.
 fake.files.set('/data'+result.refs.get(a),new Blob(['different']));
 await assert.rejects(resource.asset(a,fake.io),/不会覆盖/);
 const failedRead={...fake.io,read:async()=>{throw Error('offline');}};
 await assert.rejects(resource.asset(a,failedRead),/offline/);
 // Failure and cancellation leave original data untouched; no dangling refs are committed.
 for(const options of [{failPut:true},{corrupt:true},{failRegistry:true}]){
   await assert.rejects(resource.stage(source,{owner,adapter:adapter(options).io}));
   assert.equal(JSON.stringify(source),before);
 }
 let cancel=false;
 await assert.rejects(resource.stage(source,{owner,adapter:adapter().io,check:()=>!cancel,progress:()=>{cancel=true;}}),/中止/);
 assert.equal(JSON.stringify(source),before);
 assert.equal(resource.richSources('<img srcset="a.png 2x" src="'+a+'">',()=>'/assets/replaced.png'),'<img srcset="a.png 2x" src="'+a+'">');
 assert.equal(resource.richSources('<img title="text src='+a+'" src="'+b+'">',src=>src===b?'/assets/replaced.png':src),'<img title="text src='+a+'" src="/assets/replaced.png">');
 assert.equal(resource.enabled(source),false);assert.equal(resource.enabled(resource.enable(resource.replace(source,new Map()))),true);
 console.log('Image resources: native/rich/multi-root, exact tree roundtrip, duplicate bytes, external links, disk and index failure, cancellation, conflict and explicit opt-in passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});

