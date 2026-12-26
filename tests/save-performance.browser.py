"""Exercise shipped Vuex/backend/editor handlers with a real Worker and complete image bytes."""
from pathlib import Path
from threading import Thread
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from io import BytesIO
import json,re,tempfile,argparse
from PIL import Image
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
parser=argparse.ArgumentParser();parser.add_argument('--output');args=parser.parse_args()
new=(ROOT/'index.js').read_text('utf-8');old=(Path(tempfile.gettempdir())/'kmind-phase3-save-baseline/index.js').read_text('utf-8')
widget=(ROOT/'app/app.js').read_text('utf-8')
def factory(source,id):
 m=re.search(r'(?:"'+id+'"|'+id+r'):function',source);assert m,id
 a=source.index(':function',m.start())+1;b=re.search(r'\},(?:"[a-f0-9]+"|[a-f0-9]+):function',source[a:]);return source[a:a+b.start()+1] if b else source[a:-3]
buffer=BytesIO();Image.effect_noise((1600,1200),50).convert('RGB').save(buffer,format='JPEG',quality=90);payload=__import__('base64').b64encode(buffer.getvalue()).decode()
class Handler(BaseHTTPRequestHandler):
 def do_GET(self):
  if self.path.startswith('/engine/'):
   data=(old if self.path.endswith('old') else new).replace('return o(o.s="7d0e")','return o',1).encode();mime='text/javascript; charset=utf-8'
  elif self.path=='/widget':
   data=('(()=>{const req=module.exports;'+''.join('req.m['+json.dumps(id)+']='+factory(widget,id)+';delete req.c['+json.dumps(id)+'];' for id in ['1e48','365c','c0d6','e907'])+'})()').encode();mime='text/javascript; charset=utf-8'
  elif self.path=='/payload':data=json.dumps(payload).encode();mime='application/json'
  elif self.path.startswith('/binding/'):
   source=old if self.path.endswith('old') else new;a=source.index('bindSaveEvent(){');b=source.index('handleAutoSaveHistory(){',a);data=('window.binding='+json.dumps(source[a:b].rstrip(','))).encode();mime='text/javascript; charset=utf-8'
  else:data=b'<meta charset="utf-8"><body>Save flow test</body>';mime='text/html'
  self.send_response(200);self.send_header('Content-Type',mime);self.send_header('Content-Length',str(len(data)));self.end_headers();self.wfile.write(data)
 def log_message(self,*_):pass
server=ThreadingHTTPServer(('127.0.0.1',0),Handler);Thread(target=server.serve_forever,daemon=True).start();origin=f'http://127.0.0.1:{server.server_port}'
SETUP=r'''async ({version,widget})=>{
 const req=module.exports;window.kmindApi={globalConfig:{autoOptimizeImageResources:false}};window.writes=[];window.historyCalls=0;window.publishes=[];
 req.m['0e71']=function(m,exports){Object.assign(exports,{getBlockAttrs:async()=>({code:0,data:{}}),setBlockAttrs:async()=>({code:0}),putFile:async options=>{writes.push(options);await new Promise(r=>setTimeout(r,20));return {code:0}}})};delete req.c['0e71'];
 const store=req('c0d6')[widget?'a':'b'],storage=req('365c'),save=req.m['kmind-save-performance']?req('kmind-save-performance'):null;
 const image=await(await fetch('/payload')).json();
 window.doc={root:{data:{text:'root'},children:[{data:{text:'艺术家',expand:false},children:Array.from({length:13},(_,i)=>({data:{text:'image'+i,image:'data:image/jpeg;base64,'+image},children:[]}))}]},view:{x:0},layout:'logicalStructure'};
 store.commit('setMindMapDataJson',JSON.stringify(doc));
 const listeners=new Map(),logger={debug(){},info(){},warn(){},error(){}};
 const receiver=new BroadcastChannel('kmind-save-test');receiver.onmessage=e=>publishes.push(e.data);const sender=new BroadcastChannel('kmind-save-test');
 const ctx={isNewKMind:false,dataChangeNum:2,senderId:'mirror',injectConfig:{type:'sy-doctree-doc-dom',name:'test',syDocId:'test',doctreeDocPath:'assets/test.kmind'},$store:store,logData:logger,logMirror:logger,
 mindMap:{getData(){return req('kmind-interaction-performance').cloneJSON(doc)}},safeStringify:JSON.stringify,
 $bus:{$on(n,fn){listeners.set(n,fn)},$off(n){listeners.delete(n)}},handleSaveHistory(){historyCalls++;return store.getters.mindMapFullDataWithConfig},handlePublish(text){sender.postMessage(text)},handleUpdateDocTreeKMindSearchBlock(){}};
 const methods=new Function('an','kmindSavePerformance','kmindImageResources','n','return ({'+binding+'})')(storage,save,req.m['kmind-image-resources']?req('kmind-image-resources'):null,req);methods.bindSaveEvent.call(ctx);
 window.fire=(name,data)=>listeners.get(name)(data);window.store=store;window.save=save;window.ctx=ctx;window.storage=storage;
 fire('data_change',{});await new Promise(r=>setTimeout(r,1000));
 window.initialWrites=writes.length;window.initialTransfers=save?save.stats.fullTransfers:0;
}'''
ACTION=r'''async()=>{
 let active=true,last=performance.now(),frames=[];function tick(now){frames.push(now-last);last=now;if(active)requestAnimationFrame(tick)}requestAnimationFrame(tick);
 const writeStart=writes.length,publishStart=publishes.length,started=performance.now();
 for(let burst=0;burst<3;burst++){
  for(let i=0;i<15;i++){doc.view={x:burst*100+i};fire('view_data_change',doc.view);await new Promise(r=>setTimeout(r,20));}
  await new Promise(r=>setTimeout(r,800));
 }
 await new Promise(r=>setTimeout(r,400));active=false;await new Promise(r=>requestAnimationFrame(r));
 const camera={max_frame_ms:Math.max(...frames),writes:writes.length-writeStart,publishes:publishes.length-publishStart,elapsed_ms:performance.now()-started};
 frames=[];active=true;last=performance.now();requestAnimationFrame(tick);
 const before=writes.length;
 for(let i=0;i<10;i++){doc.root.data.text='edit-'+i;fire('data_change',{});await new Promise(r=>setTimeout(r,12));}
 await new Promise(r=>setTimeout(r,1500));active=false;await new Promise(r=>requestAnimationFrame(r));
 const edits={max_frame_ms:Math.max(...frames),writes:writes.length-before};
 const saved=JSON.parse(await writes.at(-1).file.text());if(saved.view.x!==214)throw Error('Stale camera');
 if(saved.root.data.text!=='edit-9'||saved.root.children[0].children.length!==13)throw Error('Missing latest content');
 if(saved.root.children[0].children[0].data.image!==doc.root.children[0].children[0].data.image)throw Error('Truncated image');
 const mirrored=JSON.parse(publishes.at(-1));if(mirrored.root.data.text!=='edit-9')throw Error('Stale mirror');
 return {camera,edits,stats:save?{...save.stats}:null,complete_images:true,latest_mirror:true};
}'''
results=[]
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=r'C:\Program Files\Google\Chrome\Application\chrome.exe',headless=True)
 for version,widget_mode in [('old',False),('new',False),('new',True)]:
  context=browser.new_context();page=context.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.goto(origin);page.evaluate('window.module={exports:{}}');page.add_script_tag(url=origin+'/engine/'+version)
  if widget_mode:page.add_script_tag(url=origin+'/widget')
  page.add_script_tag(url=origin+'/binding/'+version);page.evaluate(SETUP,{'version':version,'widget':widget_mode});record=page.evaluate(ACTION);record.update(version=version,widget=widget_mode);assert not errors,errors
  if version=='new':
   assert record['stats']['workerSerializations']>0,record
   assert record['stats']['metadataTransfers']>=2,record
   assert record['stats']['fullTransfers']==2,record
   assert record['stats']['fallbackSerializations']==0,record
   assert record['camera']['publishes']==0,record
   assert record['edits']['writes']==1,record
   # Explicit manual saves await a confirmed write containing the latest camera and text.
   page.evaluate("async()=>{doc.root.data.text='manual-latest';store.commit('setMindMapDataObject',ctx.mindMap.getData(true));const result=await storage.d(doc,{...ctx.injectConfig,manualSave:true});if(result!==true)throw Error('Unconfirmed');if(JSON.parse(await writes.at(-1).file.text()).root.data.text!=='manual-latest')throw Error('Manual stale');save.disposeEditor(ctx)}")
  print(json.dumps(record),flush=True);results.append(record);context.close()
 browser.close()
server.shutdown()
if args.output:Path(args.output).write_text(json.dumps({'scenario':'actual shipped store, backend and editor handlers; 13 embedded images; three camera bursts and ten edits','results':results},indent=2),encoding='utf-8')
