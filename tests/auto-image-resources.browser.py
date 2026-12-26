"""Exercise the actual shipped editor bindings, store, queue and engine, in an isolated browser."""
from pathlib import Path
from threading import Thread
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from io import BytesIO
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright
import base64, hashlib, json, re, argparse
ROOT=Path(__file__).resolve().parents[1]
parser=argparse.ArgumentParser()
parser.add_argument('--counts',default='13,50')
parser.add_argument('--motion-hz',type=int,default=60,help='synthetic pan/zoom input events per second; 0 = every animation frame')
args=parser.parse_args()
counts=[int(x) for x in args.counts.split(',')]
root=(ROOT/'index.js').read_text('utf-8')
widget=(ROOT/'app/app.js').read_text('utf-8')
widget_ui=(ROOT/'app/js/chunk-df089062.js').read_text('utf-8')
def factory(source,id):
    m=re.search(r'(?:"'+id+'"|'+id+r'):function',source);assert m,id
    a=source.index(':function',m.start())+1;b=re.search(r'\},(?:"[a-f0-9]+"|[a-f0-9]+):function',source[a:])
    return source[a:a+b.start()+1] if b else source[a:-3]
def binding(source):
    a=source.index('bindSaveEvent(){');b=source.index('handleAutoSaveHistory(){',a)
    return source[a:b].rstrip(',')
assets={};images=[]
base=Image.effect_noise((1000,750),28).convert('RGB')
for i in range(max(counts)):
    im=base.copy();ImageDraw.Draw(im).rectangle((0,0,200,100),fill=(i*13%256,i*71%256,i*23%256))
    b=BytesIO();im.save(b,format='JPEG',quality=85);data=b.getvalue();sha=hashlib.sha256(data).hexdigest()
    assets['/assets/kmind-image-'+sha+'-20000101000000-'+sha[:7]+'.jpg']=data
    images.append('data:image/jpeg;base64,'+base64.b64encode(data).decode())
class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path=='/engine.js':data,mime=root.replace('return o(o.s="7d0e")','return o',1).encode(),'text/javascript'
        elif self.path=='/engine-chunk.js':data,mime=(ROOT/'app/js/chunk-034978b9.js').read_bytes(),'text/javascript'
        elif self.path=='/widget.js':
            data=('(()=>{const req=module.exports;'+''.join('req.m['+json.dumps(id)+']='+factory(widget,id)+';delete req.c['+json.dumps(id)+'];' for id in ['1e48','365c','c0d6','e907'])+'})()').encode();mime='text/javascript'
        elif self.path in assets:data,mime=assets[self.path],'image/jpeg'
        elif self.path=='/payload':data,mime=json.dumps(images).encode(),'application/json'
        elif self.path=='/widget-host':data,mime=b'<body style="margin:0"><div data-type="NodeWidget" data-node-id="20260101000000-abcdefg" custom-data-assets="assets/auto-widget.kmind"><div><iframe src="/map" style="width:1200px;height:800px;border:0"></iframe></div></div></body>','text/html'
        else:data,mime=b'<meta charset="utf-8"><body style="margin:0"><div id="map" style="width:1200px;height:800px"></div></body>','text/html'
        self.send_response(200);self.send_header('Content-Type',mime);self.send_header('Content-Length',str(len(data)));self.end_headers()
        try:self.wfile.write(data)
        except (ConnectionResetError,ConnectionAbortedError,BrokenPipeError):pass
    def log_message(self,*_):pass
server=ThreadingHTTPServer(('127.0.0.1',0),Handler);Thread(target=server.serve_forever,daemon=True).start()
origin=f'http://127.0.0.1:{server.server_port}'
SETUP=r"""async ({count,widget,binding})=>{
 const req=module.exports;const resources=req('kmind-image-resources'),saves=req('kmind-save-performance');
 const files=new Map(),writes=[],events=[],notices=[];let index='',registryTitle='';
 const sleep=ms=>new Promise(r=>setTimeout(r,ms));
 window.test={files,writes,events,notices,resources,saves,delay:15};
 // Actual shipped backend/queue, with an isolated in-memory kernel adapter.
 req.m['0e71']=function(m,exports){Object.assign(exports,{
   getBlockAttrs:async()=>({code:0,data:{}}),setBlockAttrs:async()=>({code:0}),
   putFile:async({path,file})=>{await sleep(15);files.set(path,file);writes.push(file);return {code:0}}
 })};delete req.c['0e71'];
 Object.assign(resources.io,{
   async read(path){if(!files.has(path)){const e=Error('missing');e.code=404;throw e;}return files.get(path);},
   async put(path,blob){await sleep(12);files.set(path,blob);events.push(['put',path]);},
   async post(path,body){await sleep(test.delay);events.push(['post',path]);if(path.endsWith('getBlockInfo'))return {rootTitle:'导图名称'};
     if(path.endsWith('listDocsByPath'))return {files:registryTitle?[{name:registryTitle,id:'d'}]:[]};
     if(path.endsWith('appendBlock')){index+='\n\n'+body.data;return [];}
     if(path.endsWith('renameDocByID')){registryTitle=body.title;return;}
     if(path.endsWith('lsNotebooks'))return {notebooks:[{name:resources.REGISTRY,id:'b'}]};if(path.endsWith('createDocWithMd')){registryTitle=body.path.slice(1);index=body.markdown;return 'd';}if(path.endsWith('getBlockKramdown'))return {kramdown:index};throw Error(path);}
 });
 const store=req('c0d6')[widget?'a':'b'],storage=req('365c'),backend=req('1e48').a();
 const MindMap=req('7145').a;const images=(await(await fetch('/payload')).json()).slice(0,count);
 const branch=images.map((src,i)=>({data:{text:'ref '+i,image:src,imageSize:{width:180,height:135,custom:true}},children:[]}));
 const map=new MindMap({el:document.getElementById('map'),data:{data:{text:'root'},children:[{data:{text:'references'},children:branch}]},enableShortcutOnlyWhenMouseInSvg:false});
 window.map=map;await new Promise(r=>map.on('node_tree_render_end',r));
 store.commit('setMindMapDataObject',map.getData(true));
 const listeners=new Map();
 const ctx={mindMap:map,$store:store,injectConfig:widget?{type:'sy-widget',name:'auto-widget'}:{type:'sy-doctree-doc-dom',name:'auto-map',syDocId:'auto-map',doctreeDocPath:'assets/auto-map.kmind'},dataChangeNum:0,isNewKMind:false,senderId:null,
  $bus:{$on(n,fn){listeners.set(n,fn)},$off(n){listeners.delete(n)}},
  $message:Object.fromEntries(['success','info','warning','error'].map(k=>[k,m=>notices.push([k,m])])),
  handleSaveHistory(){},handleUpdateDocTreeKMindSearchBlock(){}
 };
 const method=new Function('an','kmindSavePerformance','kmindImageResources','n','return ({'+binding+'})')(storage,saves,resources,req);
 method.bindSaveEvent.call(ctx);map.on('data_change',d=>listeners.get('data_change')?.(d));map.on('view_data_change',d=>listeners.get('view_data_change')?.(d));
 window.ctx=ctx;window.store=store;window.storage=storage;window.firstImage=images[0];
 // Open / view / pan an old map without rewriting it.
 map.view.translateXY(20,0);await sleep(850);
 if(writes.length||events.length)throw Error('old map rewritten on view');
 window.sources=()=>map.getData(true).root.children[0].children.map(n=>n.data.image);
 window.isOptimized=()=>sources().every(src=>src.startsWith('/assets/'));
}"""
ACTION=r"""async(inputHz)=>{
 const {files,writes,events,notices,resources}=test;
 const sleep=ms=>new Promise(r=>setTimeout(r,ms));
 map.execCommand('SET_NODE_TEXT',map.renderer.root,'edited before automatic migration');
 await sleep(250);
 const historyBefore=map.command.history.length,indexBefore=map.command.activeHistoryIndex;
 const results={};
 for(const action of ['pan','zoom']){
   const frames=[];let start,prev,lastInput=-Infinity;
   await new Promise(resolve=>{
     const tick=t=>{
       if(start===undefined){start=t;prev=t;}
       else{frames.push(t-prev);prev=t;}
       const elapsed=t-start;
       if(elapsed>=5000){resolve();return;}
       if(!inputHz||elapsed-lastInput>=1000/inputHz){
         lastInput=elapsed;
         if(action==='pan')map.view.translateXY(Math.sin(elapsed/350)*4,Math.cos(elapsed/300)*6);
         else map.view.setScale(0.9+0.15*Math.sin(elapsed/700));
       }
       requestAnimationFrame(tick);
     };requestAnimationFrame(tick);
   });
   const sorted=[...frames].sort((a,b)=>a-b);
   results[action]={frames:frames.length,within_33_ms:frames.filter(ms=>ms<=33).length/frames.length,p95_ms:sorted[Math.floor(sorted.length*.95)],max_ms:sorted.at(-1)};
 }
 for(let i=0;i<150&&!isOptimized();i++)await sleep(100);
 await sleep(800);
 if(!isOptimized())throw Error('automatic migration incomplete: '+JSON.stringify(notices));
 const file=JSON.parse(await writes.at(-1).text()),backups=[...files.keys()].filter(k=>k.includes('/image-backups/'));
 if(backups.length!==1)throw Error('backup count '+backups.length);
 const before=JSON.parse(await files.get(backups[0]).text());
 if(before.root.data.text!=='edited before automatic migration'||!before.root.children[0].children[0].data.image.startsWith('data:image/'))throw Error('backup was not the saved version');
 if(file.root.children[0].children.some(n=>!n.data.image.startsWith('/assets/')||n.data.imageSize.width!==180))throw Error('disk references or size');
 if(map.command.history.length!==historyBefore||map.command.activeHistoryIndex!==indexBefore)throw Error('extra undo history');
 // Confirm actual BACK/FORWARD preserve references and user text.
 map.execCommand('BACK');await sleep(100);
 if(!isOptimized()||map.getData(true).root.data.text==='edited before automatic migration')throw Error('undo lost or re-embedded original');
 map.execCommand('FORWARD');await sleep(100);
 if(!isOptimized()||map.getData(true).root.data.text!=='edited before automatic migration')throw Error('redo lost');
 // Trigger a second auto job with simulated slow index I/O. Time a genuine Tab
 // while that job is working, then verify the newer edit was not overwritten.
 test.delay=250;
 const firstNode=map.renderer.root.children[0].children[0];
 map.execCommand('SET_NODE_IMAGE',firstNode,{url:firstImage,width:180,height:135,custom:true});

 map.renderer.setRootNodeCenter();const node=map.renderer.root;map.execCommand('CLEAR_ACTIVE_NODE');map.renderer.addNodeToActiveList(node);
 window.tabStarted=performance.now();window.tabElapsed=null;window.rootUid=node.uid;const childCount=map.renderer.renderTree.children.length;window.expectedChildren=childCount+1;
 document.addEventListener('keydown',e=>{if(e.key==='Tab')tabStarted=performance.now()},{capture:true,once:true});
 map.on('node_tree_render_end',()=>{if(tabElapsed===null&&map.renderer.renderTree.children.length>childCount)tabElapsed=performance.now()-tabStarted});
 window.testResult={...results,history:historyBefore,backups:backups.length,assets:[...files.keys()].filter(k=>k.startsWith('/data/assets/kmind-image-')).length,bytes:writes.at(-1).size,success:true};
}"""
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=r'C:\Program Files\Google\Chrome\Application\chrome.exe',headless=True)
    for i,count in enumerate(counts):
        is_widget=bool(i%2);context=browser.new_context(viewport={'width':1250,'height':850})
        page=context.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
        page.goto(origin+('/widget-host' if is_widget else '/map'))
        target=page.frames[1] if is_widget else page.main_frame
        target.evaluate('window.module={exports:{}}')
        target.add_script_tag(url=origin+'/engine.js')
        if is_widget:
            target.evaluate("window.webpackJsonp={push(chunk){Object.assign(module.exports.m,chunk[1])}}")
            target.add_script_tag(url=origin+'/engine-chunk.js');target.add_script_tag(url=origin+'/widget.js')
        target.evaluate(SETUP,{'count':count,'widget':is_widget,'binding':binding(widget_ui if is_widget else root)})
        target.evaluate(ACTION,args.motion_hz)
        # Wait for the real background stage before sending the actual key.
        target.wait_for_function("store.state.kmindImageResourceStatus.startsWith('正在优化图片')",timeout=10000)
        # Focus the right document via a real node click, then send the actual key.
        target.locator("g.smm-node[data-id="+json.dumps(target.evaluate("rootUid"))+"]").click(timeout=5000)
        target.evaluate("()=>{tabStarted=performance.now()}")
        page.keyboard.press('Tab')
        target.wait_for_function('tabElapsed!==null',timeout=5000)
        # The new text editor opens shortly after rendering the node. Wait until it is
        # actually open, then use the engine's normal commit/close path.
        target.wait_for_function('map.renderer.textEdit.isShowTextEdit()',timeout=3000)
        target.evaluate('map.renderer.textEdit.hideEditTextBox()')
        try:target.wait_for_function("isOptimized() && store.state.kmindImageResourceStatus===''",timeout=12000)
        except Exception:
            print(target.evaluate("""()=>({status:store.state.kmindImageResourceStatus,notices:test.notices,active:map.renderer.activeNodeList.map(n=>n.getData('text')),editing:map.renderer.textEdit.isShowTextEdit(),rendering:map.renderer.isRendering,images:sources().map(s=>s.slice(0,70)),events:test.events.slice(-12),writes:test.writes.map(x=>x.size),tabElapsed,children:map.renderer.renderTree.children.length,last:map.getData(true).root.data.text})"""),flush=True);raise
        target.evaluate("async()=>{const saved=JSON.parse(await test.writes.at(-1).text());if(test.events.filter(e=>e[1].endsWith('createDocWithMd')).length!==1)throw Error('Index duplicated');if(saved.root.children.length!==expectedChildren || !saved.root.children[0].children[0].data.image.startsWith('/assets/'))throw Error('Tab during migration was overwritten')}")
        result=target.evaluate('({...testResult,tab_ms:tabElapsed,tab_during_migration:true})');result.update(count=count,widget=is_widget,input_hz=args.motion_hz)
        assert not errors,errors
        print(json.dumps(result),flush=True)
        target.evaluate('()=>{test.resources.dispose(ctx);test.saves.disposeEditor(ctx);map.destroy()}')
        context.close()
    browser.close()
server.shutdown()
