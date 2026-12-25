"""Compare phase-one eager loading with viewport loading in real Chromium."""
from pathlib import Path
from io import BytesIO
from threading import Thread
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json, tempfile, argparse
from PIL import Image
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
parser=argparse.ArgumentParser();parser.add_argument('--output');parser.add_argument('--baseline-file');args=parser.parse_args()
new=(ROOT/'index.js').read_text('utf-8')
baseline_file=Path(args.baseline_file) if args.baseline_file else Path(tempfile.gettempdir())/'kmind-phase1-baseline/index.js'
old=baseline_file.read_text('utf-8') if baseline_file.exists() else new
baseline_type='phase-one-bundle' if baseline_file.exists() else 'current-with-viewport-disabled'
buffer=BytesIO();Image.effect_noise((1600,1200),50).convert('RGB').save(buffer,format='JPEG',quality=90);jpeg=buffer.getvalue()
class Handler(BaseHTTPRequestHandler):
 def do_GET(self):
  if self.path.startswith('/engine/'):
   data=(old if self.path.endswith('/old') else new).replace('return o(o.s="7d0e")','return o',1).encode();mime='text/javascript'
  elif self.path=='/widget.js':data=(ROOT/'app/js/chunk-034978b9.js').read_bytes();mime='text/javascript'
  elif self.path.startswith('/images/'):
   data=jpeg+self.path.encode();mime='image/jpeg'
  else:data=b'<body style="margin:0"><div id="map" style="width:1200px;height:800px"></div></body>';mime='text/html'
  self.send_response(200);self.send_header('Content-Type',mime+'; charset=utf-8' if mime.startswith('text/') else mime);self.send_header('Content-Length',str(len(data)));self.end_headers()
  try:self.wfile.write(data)
  except (ConnectionAbortedError,ConnectionResetError,BrokenPipeError):pass
 def log_message(self,*_):pass
server=ThreadingHTTPServer(('127.0.0.1',0),Handler);Thread(target=server.serve_forever,daemon=True).start();origin=f'http://127.0.0.1:{server.server_port}'
INIT=r'''async ({count,rich,mode})=>{
 const MindMap=module.exports('7145').a;
 const images=Array.from({length:count},(_,i)=>`<p><img src="/images/${i}.jpg" width="180" height="135"></p>`).join('');
 const children=rich?[{data:{text:images,richText:true},children:[]}]:Array.from({length:count},(_,i)=>({data:{text:'image'+i,image:location.origin+`/images/${i}.jpg`,imageSize:{width:1600,height:1200}},children:[]}));
 const data={data:{text:'root'},children:[{data:{text:'branch'},children}]};
 window.started=performance.now();window.map=new MindMap({imageViewportOptimization:mode!=='old',imageIdlePrewarm:false,el:document.getElementById('map'),data});
 await new Promise(resolve=>map.on('node_tree_render_end',resolve));
 window.originalData=JSON.stringify(map.getData());window.cache=module.exports('kmind-image-performance').manager(map);
}'''
IDLE="!cache.active && !cache.queue.length && !cache.pendingDom.size && cache.frame===null && (cache.viewportFrame===undefined || cache.viewportFrame===null) && !cache.resumeTimer && !cache.viewIdleTimer"
results=[]
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=r'C:\Program Files\Google\Chrome\Application\chrome.exe',headless=True)
 for rich,count in [(False,100),(True,120)]:
  for version in ['old','new']:
   context=browser.new_context(viewport={'width':1200,'height':800});page=context.new_page();page.on('pageerror',lambda error:print('PAGE ERROR',error,flush=True));page.goto(origin);page.evaluate('window.module={exports:{}}');page.add_script_tag(url=origin+'/engine/'+version)
   page.evaluate(INIT,{'count':count,'rich':rich,'mode':version})
   page.wait_for_function(IDLE,timeout=90000)
   record={'case':'rich-single-node' if rich else 'separate-nodes','version':version,'total_images':count,'visible_ready_ms':round(page.evaluate('performance.now()-started'),1),'stats':page.evaluate('({...cache.stats})')}
   assert page.evaluate('JSON.stringify(map.getData())===originalData')
   # Export must include every original, even the images never loaded on screen.
   exported=page.evaluate("(()=>{const e=map.getSvgData();return {width:e.rect.width,height:e.rect.height,count:e.svgHTML.match(/\\/images\\//g)?.length||0,marker:e.svgHTML.includes('data-kmind-viewport-visibility'),placeholder:e.svgHTML.includes('%3Csvg'),thumb:e.svgHTML.includes('data:image/webp')};})()")
   assert exported['count']==count and not exported['marker'] and not exported['placeholder'] and not exported['thumb'],exported
   record['export_bounds']={key:exported[key] for key in ['width','height']}
   if version=='new':
    assert record['stats']['requests']<count/2,record
    assert record['stats']['visibleImages']>0 and record['stats']['deferredImages']>0,record
    # Select a long rich-text node: selection must not eagerly load all its images.
    if rich:
     requests=page.evaluate('cache.stats.requests');page.evaluate("map.execCommand('SET_NODE_ACTIVE',map.renderer.root.children[0].children[0],true)");page.wait_for_timeout(150);page.wait_for_function(IDLE)
     assert page.evaluate('cache.stats.requests')==requests
    # No sources are reassigned for unchanged visibility while dragging.
    assigned=page.evaluate("window.assignments=0;window.mo=new MutationObserver(changes=>assignments+=changes.filter(e=>e.attributeName==='src'||e.attributeName==='href').length);mo.observe(map.el,{subtree:true,attributes:true});window.startTransform=map.draw.transform();true")
    page.evaluate("async()=>{for(let i=0;i<20;i++){map.emit('view_data_change');await new Promise(r=>requestAnimationFrame(r));}}")
    page.wait_for_function(IDLE)
    assert page.evaluate('assignments')==0,'Unchanged images were repeatedly assigned'
    # Bring a previously invisible image into view.
    page.evaluate("""()=>{window.target=[...cache.records.values()].find(record=>!record.visible&&record.bounds);if(!target)throw Error('Missing offscreen image');const b=target.bounds;map.view.translateXTo(600-(b.left+b.width/2)*startTransform.scaleX);map.view.translateYTo(400-(b.top+b.height/2)*startTransform.scaleY);} """)
    page.wait_for_function('target.visible && target.displayed',timeout=30000);page.wait_for_function(IDLE)
    assert page.evaluate("target.targets[0].getAttribute(target.svg?'href':'src').startsWith('data:image/webp')")
    page.evaluate("map.view.translateXTo(startTransform.translateX);map.view.translateYTo(startTransform.translateY)");page.wait_for_timeout(150);page.wait_for_function(IDLE)
    record['after_pan_stats']=page.evaluate('({...cache.stats})')
    # Zooming must not hide a partially visible image (including large zoom factors).
    for scale in [2.5,0.5,1.0]:
     page.evaluate('value=>map.view.setScale(value)',scale);page.wait_for_timeout(150);page.wait_for_function(IDLE)
     assert page.evaluate("[...cache.records.values()].every(r=>{const target=r.targets[0];if(!target?.isConnected)return true;const b=target.getBoundingClientRect();return b.right<0||b.bottom<0||b.left>1200||b.top>800||r.visible&&r.displayed})")
    # Collapsing the branch must leave no active/deferred image loads on screen.
    page.evaluate("map.execCommand('SET_NODE_EXPAND',map.renderer.root.children[0],false)");page.wait_for_timeout(200);page.wait_for_function(IDLE)
    assert page.evaluate('cache.stats.visibleImages')==0
    page.evaluate("map.execCommand('SET_NODE_EXPAND',map.renderer.root.children[0],true)");page.wait_for_timeout(200);page.wait_for_function(IDLE)
    assert page.evaluate('cache.stats.visibleImages')>0,page.evaluate("({stats:cache.stats,records:cache.records.size,first:[...cache.records.values()].slice(0,2).map(r=>({bounds:r.bounds,targets:r.targets.length,connected:r.node.group?.node.isConnected,inside:r.svg&&r.node.group?.node.contains(r.svg.node)})),transform:map.draw.transform(),branch:map.renderer.root.children[0].getData()})")
    page.evaluate('map.destroy()');assert page.evaluate('cache.disposed && !cache.records.size && !cache.groups.size')
   print(json.dumps(record),flush=True);results.append(record);context.close()
 # The iframe bundle has its own compiled engine and must use the same viewport pipeline.
 context=browser.new_context(viewport={'width':1200,'height':800});page=context.new_page();page.on('pageerror',lambda error:print('PAGE ERROR',error,flush=True));page.goto(origin);page.evaluate('window.module={exports:{}}');page.add_script_tag(url=origin+'/engine/new')
 page.evaluate('window.webpackJsonp={push(chunk){Object.assign(module.exports.m,chunk[1])}}');page.add_script_tag(url=origin+'/widget.js')
 page.evaluate(INIT,{'count':60,'rich':True,'mode':'new'});page.wait_for_function(IDLE,timeout=30000)
 assert page.evaluate('cache.stats.requests<30 && cache.stats.visibleImages>0')
 assert page.evaluate("!map.getSvgData().svgHTML.includes('data-kmind-viewport-visibility')")
 # Replacing the complete document must release old image records and node references.
 page.evaluate("map.setData({data:{text:'replacement'},children:[{data:{text:'one',image:location.origin+'/images/one.jpg',imageSize:{width:1600,height:1200}},children:[]}]})")
 page.wait_for_timeout(200);page.wait_for_function(IDLE)
 assert page.evaluate('cache.records.size===1 && cache.groups.size===1')
 # Multiple roots must retain complete original-image export data.
 page.evaluate("map.setData([{data:{text:'root-a'},children:[{data:{image:location.origin+'/images/a.jpg',imageSize:{width:1600,height:1200}},children:[]}]},{data:{text:'root-b'},children:[{data:{image:location.origin+'/images/b.jpg',imageSize:{width:1600,height:1200}},children:[]}]}])")
 page.wait_for_timeout(200);page.wait_for_function(IDLE)
 assert page.evaluate("cache.records.size===2 && map.getSvgData().svgHTML.includes('/images/a.jpg') && map.getSvgData().svgHTML.includes('/images/b.jpg')")
 print('Viewport: individual rich images, pan/re-entry, unchanged-source updates, selection, collapse/reopen, export, cleanup and iframe bundle passed.',flush=True)
 context.close();browser.close()
server.shutdown()
for case in ['separate-nodes','rich-single-node']:
 before,after=[r for r in results if r['case']==case]
 assert before['export_bounds']==after['export_bounds'],[before,after]
if args.output:Path(args.output).write_text(json.dumps({'comparison':'phase-one versus viewport optimization','baseline_type':baseline_type,'results':results},indent=2),encoding='utf-8')
