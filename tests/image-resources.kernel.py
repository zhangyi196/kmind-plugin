"""Real SiYuan kernel integration: only a new temporary workspace, no user notes."""
from pathlib import Path
import argparse,base64,io,json,os,re,secrets,shutil,socket,subprocess,tempfile,time
from urllib.request import urlopen
from PIL import Image
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
parser=argparse.ArgumentParser()
parser.add_argument('--kernel',required=True)
parser.add_argument('--resources',required=True)
parser.add_argument('--output')
args=parser.parse_args()
# Intentionally separate workspace and home from every live SiYuan instance.
with tempfile.TemporaryDirectory(prefix='kmind-resources-test-') as td:
 p=Path(td);workspace=p/'workspace';home=p/'home';workspace.mkdir();home.mkdir()
 exe=p/'SiYuan-Kernel.exe';shutil.copyfile(args.kernel,exe)
 wd=Path(args.resources)
 common=['--home-dir',str(home),'--workspace',str(workspace)]
 with socket.socket() as sock:
  sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
 origin=f'http://127.0.0.1:{port}'
 auth=secrets.token_hex(32)
 def boot(token=None):
  log=(p/'kernel.log').open('ab')
  proc=subprocess.Popen([str(exe),'serve',*common,'--wd',str(wd),'--port',str(port),'--fixed-port=false','--accessAuthCode',auth,'--safe-mode'],cwd=wd,stdout=log,stderr=log,creationflags=subprocess.CREATE_NO_WINDOW)
  for i in range(45):
   time.sleep(.5)
   if proc.poll() is not None:break
   try:
    with urlopen(origin+'/api/system/bootProgress',timeout=1) as r:
     if json.loads(r.read())['data']['progress']==100:log.close();return proc
   except Exception:pass
  proc.terminate();proc.wait(timeout=10);log.close()
  raise RuntimeError((p/'kernel.log').read_text('utf8',errors='replace')[-4000:])
 def stop(proc):
  if proc.poll() is None:proc.terminate();proc.wait(timeout=10)
 proc=boot();stop(proc)
 conf=workspace/'conf'/'conf.json';settings=json.loads(conf.read_text('utf8'));token=secrets.token_hex(32);settings['api']['token']=token;conf.write_text(json.dumps(settings,ensure_ascii=False),'utf8')
 proc=boot()
 result={}
 try:
  with sync_playwright() as pw:
   browser=pw.chromium.launch(executable_path=r'C:\Program Files\Google\Chrome\Application\chrome.exe',headless=True)
   page=browser.new_page(extra_http_headers={'Authorization':'Token '+token})
   page.goto(origin+'/api/system/bootProgress')
   page.evaluate('window.module={exports:{}}')
   page.add_script_tag(content=(ROOT/'index.js').read_text('utf8').replace('return o(o.s="7d0e")','return o',1))
   page.evaluate('window.resources=module.exports("kmind-image-resources");window.saves=module.exports("kmind-save-performance")')
   shipped=(ROOT/'index.js').read_text('utf8')
   start=shipped.index('bindSaveEvent(){');end=shipped.index('handleAutoSaveHistory(){',start)
   page.evaluate('(code)=>window.saveBinding=code',shipped[start:end].rstrip(','))
   images=[]
   for i in range(14):
    b=io.BytesIO();Image.effect_noise((640,480),35+i).convert('RGB').save(b,format='PNG');images.append('data:image/png;base64,'+base64.b64encode(b.getvalue()).decode())
   result=page.evaluate(r"""async images=>{
     const assert=(v,m)=>{if(!v)throw Error(m)};
     const doc={multiRoot:true,roots:[{data:{uid:'r',text:'root',image:images[0],imageSize:{width:150,height:100,custom:true},expand:false},children:[
       {data:{uid:'n',text:'<p>你好<img alt="x" width="120" height="90" src="'+images[1]+'"></p>',richText:true},children:[]},
       {data:{uid:'dup',text:'same',image:images[0],imageSize:{width:70,height:90}},children:[]},
       {data:{uid:'external',text:'external',image:'https://example.invalid/untouched.jpg'},children:[]}]},
       {data:{uid:'second',text:'second',image:images[2],imageSize:{width:80,height:80}},children:[]}],view:{x:5},layout:'logicalStructure'};
     const before=JSON.stringify(doc),started=performance.now();
     const plan=resources.scan(doc,s=>s.startsWith('data:image/'));
     const result=await resources.stage(doc,{owner:{key:'kernel-first',title:'示例'}});
     assert(JSON.stringify(doc)===before,'Original object changed');
     assert(result.refs.size===3&&result.plan.count===4,'dedupe / rich scan');
     const paths=[...result.refs.values()];
     assert(result.doc.roots[0].data.image===result.doc.roots[0].children[1].data.image,'duplicate reference');
     assert(result.doc.roots[0].data.imageSize.custom,'size lost');
     assert(!result.doc.roots[0].data.expand,'fold lost');
     assert(result.doc.roots[0].children[2].data.image===doc.roots[0].children[2].data.image,'external changed');
     for(const url of paths){const r=await fetch(url);assert(r.ok,'static image route');const bytes=await r.arrayBuffer();assert(await resources.io.hash(bytes)===url.match(/[a-f0-9]{64}/)[0],'original bytes');}
     const migrationMs=performance.now()-started;const complete=await resources.complete(result.doc);
     assert(JSON.stringify(complete)===before,'offline export differs');
     const duplicate=await resources.asset(images[0]);assert(duplicate===paths[0],'dedupe failed');
     let aborted=false;try{await resources.stage(doc,{check:()=>false})}catch(e){aborted=true;}assert(aborted,'cancel failed');
     // Test the actual Worker with ten distinct root versions of a 52 MB old-format sample.
     const state={mindMapDataJson:'{}',config:{},localConfig:{}};
     const inline='data:image/jpeg;base64,'+'A'.repeat(4000000);
     const sample={root:{data:{text:'old'},children:Array.from({length:13},()=>({data:{image:inline},children:[]}))}};
     for(let i=0;i<10;i++){sample.root.data.text='version-'+i;saves.setDocument(state,sample);const saved=await saves.serialize(saves.fullDocument(state));const parsed=JSON.parse(await saved.blob.text());assert(parsed.root.data.text==='version-'+i,'stale worker revision');}
     assert(saves.stats.fallbackSerializations===0,'worker fallback on eviction');
     return {before_bytes:new Blob([before]).size,after_bytes:new Blob([JSON.stringify(result.doc)]).size,migration_ms:migrationMs,paths,worker:saves.stats,complete_export:true,source_unchanged:true};
   }""",images)
   print(json.dumps(result,ensure_ascii=False),flush=True)
   result['branch13']=page.evaluate(r"""async images=>{
     const doc={root:{data:{text:'Root'},children:[{data:{text:'13 artists',expand:false},children:images.slice(0,13).map((image,i)=>({data:i%2?{text:'<p>reference<img src="'+image+'" width="180" height="135"></p>',richText:true}:{text:'reference',image,imageSize:{width:640,height:480}},children:[]}))}]}};
     const before=new Blob([JSON.stringify(doc)]).size,t0=performance.now(),migrated=await resources.stage(doc,{owner:{key:'kernel-13',title:'示例'}});
     const time=performance.now()-t0,after=new Blob([JSON.stringify(migrated.doc)]).size;
     if(migrated.plan.count!==13||migrated.refs.size!==13)throw Error('13 images not migrated');
     if(JSON.stringify(await resources.complete(migrated.doc))!==JSON.stringify(doc))throw Error('13-image complete export changed');
     const samples={inline:[],references:[]};
     for(const [name,tree] of [['inline',doc],['references',migrated.doc]])for(let i=0;i<3;i++){
       const state={mindMapDataJson:'{}',config:{},localConfig:{}};saves.setDocument(state,tree);
       const snapshot=saves.fullDocument(state),start=performance.now(),promise=saves.serialize(snapshot);
       const dispatch=performance.now()-start;const result=await promise;samples[name].push({dispatch_ms:dispatch,total_ms:performance.now()-start,bytes:result.blob.size});
     }
     return {before_bytes:before,after_bytes:after,migration_ms:time,paths:[...migrated.refs.values()],save_samples:samples};
   }""",images)
   result['paths']=list(dict.fromkeys(result['paths']+result['branch13']['paths']))
   result['editor']=page.evaluate(r"""async images=>{
     const assert=(v,m)=>{if(!v)throw Error(m)};
     const req=module.exports, MindMap=req('7145').a, store=req('c0d6').b, storage=req('365c'), backend=req('1e48').a();
     const book=(await resources.io.post('/api/notebook/lsNotebooks',{})).notebooks.find(b=>b.name===resources.REGISTRY);
     const id=await resources.io.post('/api/filetree/createDocWithMd',{notebook:book.id,path:'/Synthetic map owner',markdown:'KMind synthetic map'});
     const el=document.createElement('div');el.style.cssText='width:1200px;height:700px';document.body.appendChild(el);
     const map=new MindMap({el,data:{data:{text:'Root'},children:[
       {data:{text:'child',image:images[0],imageSize:{width:320,height:240,custom:true}},children:[]},
       {data:{text:'collapsed',expand:false},children:[{data:{text:'other',image:images[1],imageSize:{width:640,height:480}},children:[]}]}]}});
     await new Promise(resolve=>{let fn=()=>{map.off('node_tree_render_end',fn);resolve()};map.on('node_tree_render_end',fn)});
     const original=map.getData(true);store.commit('setMindMapDataObject',original);
     const listeners=new Map(),notices=[],messages={};
     for(const k of ['success','info','warning','error'])messages[k]=m=>notices.push([k,String(m)]);
     const ctx={mindMap:map,$store:store,injectConfig:{type:'sy-doctree-doc-dom',name:'test-map',syDocId:id,doctreeDocPath:'assets/kmind-doctree-doc-'+id+'.kmind'},dataChangeNum:2,isNewKMind:true,senderId:null,
       $bus:{$on(n,fn){listeners.set(n,fn)},$off(n){listeners.delete(n)}},$message:messages,$confirm:async()=>true,$prompt:async(_msg,_title,opts)=>({value:opts.inputValue}),handleSaveHistory(){},handleUpdateDocTreeKMindSearchBlock(){}};
     const method=new Function('an','kmindSavePerformance','kmindImageResources','n','return ({'+saveBinding+'})')(storage,saves,resources,req);
     method.bindSaveEvent.call(ctx);
     map.on('data_change',data=>listeners.get('data_change')?.(data));map.on('view_data_change',data=>listeners.get('view_data_change')?.(data));
     const success=()=>notices.some(x=>x[0]==='success');
     await listeners.get('kmindResourcesMigrate')();
     assert(success(),JSON.stringify(notices));
     const file='/data/'+ctx.injectConfig.doctreeDocPath;
     let onDisk=JSON.parse(await (await resources.io.read(file)).text());
     assert(resources.enabled(onDisk),'opt-in not persisted');
     assert(onDisk.root.children[0].data.image.startsWith('/assets/'),'image not separated');
     assert(onDisk.root.children[0].data.imageSize.custom&&onDisk.root.children[0].data.imageSize.width===320,'size changed');
     assert(onDisk.root.children[1].data.expand===false,'fold changed');
     assert(map.getData(true).root.children[0].data.image===onDisk.root.children[0].data.image,'live/disk mismatch');
     assert(!map.opt.kmindShouldPrepareImage(images[2]),'paste must not wait for asset IO');
     const node=map.renderer.root.children[0];
     map.execCommand('SET_NODE_IMAGE',node,{url:images[2],width:320,height:240,custom:true});
     assert(map.getData(true).root.children[0].data.image===images[2],'inline preview not immediate');
     await new Promise(r=>setTimeout(r,350));
     const historyLength=map.command.history.length,historyIndex=map.command.activeHistoryIndex;
     for(let i=0;i<120;i++){if(map.getData(true).root.children[0].data.image.startsWith('/assets/'))break;await new Promise(r=>setTimeout(r,100));}
     await new Promise(r=>setTimeout(r,500));
     const url=map.getData(true).root.children[0].data.image;
     assert(url.startsWith('/assets/'),'default automatic migration did not run: '+JSON.stringify(notices));
     assert(map.command.history.length===historyLength&&map.command.activeHistoryIndex===historyIndex,'automatic migration added undo step');
     onDisk=JSON.parse(await (await resources.io.read(file)).text());assert(onDisk.root.children[0].data.image===url,'new image not persisted');
     const list=async()=> (await resources.io.post('/api/filetree/listDocsByPath',{notebook:book.id,path:'/',maxListCount:100000})).files;
     const docs=(await list()).filter(f=>/^图片引用-Synthetic map owner-\d{2}\/\d{2}\/\d{2}-\d{2}\.\d{2}-[a-f0-9]{16}$/.test(f.name));
     assert(docs.length===1,'manual and auto saves did not share an index: '+JSON.stringify(await list()));
     const registry=docs[0],text=async()=> (await resources.io.post('/api/block/getBlockKramdown',{id:registry.id,mode:'md'})).kramdown;
     const stamp=registry.id.slice(2,4)+'/'+registry.id.slice(4,6)+'/'+registry.id.slice(6,8)+'-'+registry.id.slice(8,10)+'.'+registry.id.slice(10,12);
     assert(registry.name.includes('-'+stamp+'-')&&registry.path==='/'+registry.id+'.sy','incorrect timestamp or nested document');
     const markdown=await text();
     assert(markdown.includes(url.slice(1))&&markdown.split('[KMind 原图]').length===4,'missing or duplicate links '+markdown);
     const owner=await resources.registryOwner(ctx,onDisk,saves,backend);
     await resources.io.post('/api/filetree/renameDocByID',{id,title:'改名后的导图'});
     const renamed=await resources.registryOwner(ctx,onDisk,saves,backend);
     assert(owner.key===renamed.key&&renamed.title==='改名后的导图','owner title mismatch');
     const same=await resources.register([url],resources.io,renamed);
     assert(same===registry.id&&(await list()).some(f=>f.id===same&&f.name===registry.name.replace('Synthetic map owner','改名后的导图')),'rename duplicated index');
     assert((await text()).split('[KMind 原图]').length===4,'duplicate links after rename');
     // Restore the first verified backup and keep the current version separately.
     notices.length=0;await listeners.get('kmindResourcesRestore')();
     assert(success(),JSON.stringify(notices));
     onDisk=JSON.parse(await (await resources.io.read(file)).text());
     assert(onDisk.root.children[0].data.image===images[0]&&!resources.enabled(onDisk),'restore mismatch');
     assert(onDisk.root.children[0].data.imageSize.width===320,'restored dimensions');
     notices.length=0;
     ctx.$confirm=async()=>{map.execCommand('SET_NODE_TEXT',map.renderer.root,'edited during confirmation');return true;};
     await listeners.get('kmindResourcesMigrate')();
     assert(notices.some(x=>x[0]==='error')&&!success(),'migration did not stop after edit');
     assert(map.getData(true).root.children[0].data.image===images[0]&&map.getData(true).root.data.text==='edited during confirmation','concurrent edit lost');
     // A confirmed write failure must roll the live editing state back to the usable backup.
     resources.dispose(ctx);let attempts=0;
     resources.bind(ctx,{...storage,d:async(...args)=>{if(++attempts===1)throw Error('injected final save failure');return storage.d(...args)}},saves,backend);
     ctx.$confirm=async()=>true;notices.length=0;
     await listeners.get('kmindResourcesMigrate')();
     assert(notices.some(x=>x[0]==='error')&&!success(),'write failure reported success');
     assert(map.getData(true).root.children[0].data.image===images[0]&&map.getData(true).root.data.text==='edited during confirmation','rollback lost current edit');
     await new Promise(r=>setTimeout(r,700));
     const rolled=JSON.parse(await (await resources.io.read(file)).text());
     assert(rolled.root.children[0].data.image===images[0]&&rolled.root.data.text==='edited during confirmation','disk rollback failed');
     resources.dispose(ctx);saves.disposeEditor(ctx);map.destroy();
     return {single_registry:true,rename:true,migration:true,confirmed_save:true,new_image:true,restored:true,concurrent_edit_preserved:true,failed_write_rolled_back:true,registry_id:book.id,before_bytes:new Blob([JSON.stringify(original)]).size,restored_bytes:new Blob([JSON.stringify(onDisk)]).size};
   }""",images)
   result['missing_sync']=page.evaluate(r"""async image=>{
     const req=module.exports, MindMap=req('7145').a, decoded=await resources.io.decode(image);
     const missing='/assets/kmind-image-'+decoded.sha+'-20000101000000-'+decoded.sha.slice(0,7)+'.'+decoded.ext;
     const el=document.createElement('div');el.style.cssText='position:fixed;top:0;left:0;width:1000px;height:650px';document.body.appendChild(el);
     const map=new MindMap({el,data:{data:{text:'pending',image:missing,imageSize:{width:640,height:480}},children:[]}});
     const end=Date.now()+10000,href=()=>el.querySelector('image')?.getAttribute('href')||'';
     while(Date.now()<end&&!href().includes('%E5%9B%BE%E7%89%87%E5%BE%85%E5%90%8C%E6%AD%A5'))await new Promise(r=>setTimeout(r,50));
     if(!href().includes('%E5%9B%BE%E7%89%87%E5%BE%85%E5%90%8C%E6%AD%A5'))throw Error('Missing placeholder unavailable: '+href().slice(0,100));
     if(map.getData(true).root.data.image!==missing)throw Error('Persisted missing resource changed');
     // A cold module has no in-memory registry state. This image is protected
     // exclusively by an appended link when the real cleaner runs below.
     const url=await resources.asset(image);
     delete req.c['kmind-image-resources'];
     const fresh=req('kmind-image-resources');
     const registry=(await fresh.io.post('/api/notebook/lsNotebooks',{})).notebooks.find(b=>b.name===fresh.REGISTRY);
     const list=async()=> (await fresh.io.post('/api/filetree/listDocsByPath',{notebook:registry.id,path:'/',maxListCount:100000})).files;
     const before=await list(),registryId=await fresh.register([url],fresh.io,{key:'kernel-13',title:'示例'});
     if((await list()).length!==before.length||!before.some(f=>f.id===registryId))throw Error('cold append duplicated registry');
     const retry=Date.now()+12000;
     while(Date.now()<retry&&(href().includes('%E5%9B%BE%E7%89%87%E5%BE%85%E5%90%8C%E6%AD%A5')||!href()))await new Promise(r=>setTimeout(r,50));
     if(href().includes('%E5%9B%BE%E7%89%87%E5%BE%85%E5%90%8C%E6%AD%A5')||!href())throw Error('Missing resource was not retried');
     if(map.getData(true).root.data.image!==missing)throw Error('Persisted source changed after retry');
     map.destroy();el.remove();return {placeholder:true,retry:true,path:url};
   }""",images[13])
   result['paths'].append(result['missing_sync']['path'])
   browser.close()
 finally:stop(proc)
 # The cleaner runs on the isolated workspace only, with a synthetic unreferenced control.
 unref=workspace/'data'/'assets'/'unreferenced-20261226000000-abcdefg.png'
 Image.new('RGB',(16,16),(255,1,2)).save(unref)
 def cli(*a):
  r=subprocess.run([str(exe),*common,'--format','json',*a],cwd=wd,encoding='utf8',errors='replace',capture_output=True,timeout=60)
  if r.returncode:raise RuntimeError(r.stderr)
  return r.stdout
 unused=json.loads(cli('asset','unused'))
 assert any('unreferenced-' in f['path'] for f in unused),unused
 assert not any(f['path'].lstrip('/') in [x.lstrip('/') for x in result['paths']] for f in unused),unused
 result['actual_unused_scan_passed']=True
 cli('notebook','close','--id',result['editor']['registry_id'])
 unused_closed=json.loads(cli('asset','unused'))
 assert not any(f['path'].lstrip('/') in [x.lstrip('/') for x in result['paths']] for f in unused_closed),unused_closed
 result['closed_registry_scan_passed']=True
 cli('asset','clean')
 assert not unref.exists(),'control file not cleaned'
 assert all((workspace/'data'/x.lstrip('/')).exists() for x in result['paths']),'protected original lost'
 result['actual_cleanup_passed']=True
 print(json.dumps(result,ensure_ascii=False),flush=True)
 if args.output:Path(args.output).write_text(json.dumps(result,ensure_ascii=False,indent=2),'utf8')

