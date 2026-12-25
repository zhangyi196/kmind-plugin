"""Folded 13-image branch with the shipped scrollbar/count adapters and history listeners."""
from pathlib import Path
from io import BytesIO
from threading import Thread
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
import re,json,base64,tempfile,argparse
from PIL import Image
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
parser=argparse.ArgumentParser();parser.add_argument('--output');parser.add_argument('--baseline-file');parser.add_argument('--cases',default='url-rich,embedded-native,embedded-rich');args=parser.parse_args()
new=(ROOT/'index.js').read_text('utf-8');old_file=Path(args.baseline_file) if args.baseline_file else Path(tempfile.gettempdir())/'kmind-phase2-full-baseline/index.js';old=old_file.read_text('utf-8') if old_file.exists() else new
buffer=BytesIO();Image.effect_noise((1600,1200),50).convert('RGB').save(buffer,format='JPEG',quality=90);jpeg=buffer.getvalue()
payload=[base64.b64encode(jpeg+str(i).encode()).decode() for i in range(13)]
def adapters(source):
 p=source.index('calculationScrollbar(){');a=source.rfind('class ',0,p);b=source.index('.instanceName="scrollbar"',p);name=re.match(r'class (\w+)',source[a:]).group(1);class_code=source[a:b-len(name)]
 p=source.index('name:"Count"');a=source.index('onDataChange(',source.index('methods:{',p));b=source.index('}}},',a)+1
 tag=re.search(r'let \w+=document.createElement\("(\w+)"\);const \w+=\{name:"Count"',source[p-140:p+20]).group(1)
 return {'scrollbar':class_code,'counter':source[a:b],'tag':tag}
class Handler(BaseHTTPRequestHandler):
 def do_GET(self):
  if self.path.startswith('/engine/'):
   data=(old if self.path.endswith('/old') else new).replace('return o(o.s="7d0e")','return o',1).encode();mime='text/javascript; charset=utf-8'
  elif self.path.startswith('/adapters/'):
   source=old if self.path.endswith('/old') else new;data=('window.adapters='+json.dumps(adapters(source))).encode();mime='text/javascript; charset=utf-8'
  elif self.path=='/payload':data=json.dumps(payload).encode();mime='application/json'
  elif self.path.startswith('/images/'):data=jpeg+self.path.encode();mime='image/jpeg'
  else:data=b'<meta charset="utf-8"><body style="margin:0"><div id="map" style="width:1200px;height:800px"></div></body>';mime='text/html'
  self.send_response(200);self.send_header('Content-Type',mime);self.send_header('Content-Length',str(len(data)));self.end_headers()
  try:self.wfile.write(data)
  except (ConnectionAbortedError,ConnectionResetError,BrokenPipeError):pass
 def log_message(self,*_):pass
server=ThreadingHTTPServer(('127.0.0.1',0),Handler);Thread(target=server.serve_forever,daemon=True).start();origin=f'http://127.0.0.1:{server.server_port}'
SETUP=r'''async ({kind})=>{
 const images=kind.startsWith('url-')?null:await(await fetch('/payload')).json();
 const children=Array.from({length:13},(_,i)=>{const src=images?'data:image/jpeg;base64,'+images[i]:location.origin+'/images/'+i+'.jpg';return {data:kind.endsWith('-native')?{text:'image '+i,image:src,imageSize:{width:1600,height:1200}}:{text:`<p>image ${i}<img src="${src}" width="180" height="135"></p>`,richText:true},children:[]}});
 const start=performance.now();const MindMap=module.exports('7145').a;
 window.map=new MindMap({el:document.getElementById('map'),data:{data:{text:'root'},children:[{data:{text:'艺术家',expand:false},children}]}});
 const helper=module.exports.m['kmind-interaction-performance']?module.exports('kmind-interaction-performance'):null;
 const Scrollbar=new Function('g','Vr','oo','kmindInteractionPerformance','return ('+adapters.scrollbar+')')(module.exports('1e42'),{a:module.exports('4013').a},{a:module.exports('4013').a},helper);
 window.scrollbar=new Scrollbar({mindMap:map});
 const element=document.createElement(adapters.tag),wordRef={},nodeRef={};
 const methods=new Function('ka','_a','xa','wa','Wa','Va','kmindInteractionPerformance','return ({'+adapters.counter+'})')(element,element,wordRef,nodeRef,wordRef,nodeRef,helper);
 window.counter=Object.assign({textStr:'',words:0,num:0},methods);counter.onDataChange(map.getData());
 window.saves=0;map.on('data_change',data=>{counter.onDataChange(data);window.saved=JSON.stringify(map.getData(true));saves++;});
 map.on('data_change_detail',()=>{});
 await new Promise(resolve=>map.on('node_tree_render_end',resolve));
 window.setupMs=performance.now()-start;
 window.wholeReads=0;window.bboxReads=0;const rbox=map.draw.rbox.bind(map.draw),bbox=map.draw.bbox.bind(map.draw);
 map.draw.rbox=(...args)=>{wholeReads++;return rbox(...args)};map.draw.bbox=(...args)=>{bboxReads++;return bbox(...args)};
 window.helper=helper;window.cache=module.exports('kmind-image-performance').manager(map);
}'''
ACTION=r'''async type=>{
 const frames=[];let running=true,last=performance.now();
 function frame(now){frames.push(now-last);last=now;if(running)requestAnimationFrame(frame)}requestAnimationFrame(frame);
 const start=performance.now();
 if(type==='expand'||type==='create'){
  const rendered=new Promise(resolve=>{const handler=()=>{map.off('node_tree_render_end',handler);resolve()};map.on('node_tree_render_end',handler)});
  if(type==='expand')map.execCommand('SET_NODE_EXPAND',map.renderer.root.children[0],true);
  else map.execCommand('INSERT_CHILD_NODE',false,[map.renderer.root.children[0]],{text:'new'});
  await rendered;
 }else{
  for(let i=0;i<30;i++){if(type==='pan')map.view.translateXTo(i*4);else map.view.setScale(1+i/100);await new Promise(r=>requestAnimationFrame(r));}
 }
 const render=performance.now()-start;await new Promise(r=>setTimeout(r,220));running=false;
 return {render_ms:render,max_frame_ms:Math.max(...frames),whole_svg_reads:wholeReads,bbox_reads:bboxReads};
}'''
IDLE="!cache.active&&!cache.queue.length&&!cache.pendingDom.size&&cache.frame===null&&cache.viewportFrame===null&&!cache.resumeTimer && !cache.viewIdleTimer"
results=[]
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=r'C:\Program Files\Google\Chrome\Application\chrome.exe',headless=True)
 for kind in args.cases.split(','):
  for version in ['old','new']:
   context=browser.new_context(viewport={'width':1200,'height':800});page=context.new_page();page.on('pageerror',lambda error:print('PAGE ERROR',error,flush=True));page.goto(origin);page.evaluate('window.module={exports:{}}');page.add_script_tag(url=origin+'/engine/'+version);page.add_script_tag(url=origin+'/adapters/'+version)
   page.evaluate(SETUP,{'kind':kind});page.wait_for_timeout(200)
   record={'case':kind,'version':version,'setup_ms':page.evaluate('setupMs'),'collapsed_image_loads':page.evaluate("performance.getEntriesByType('resource').filter(e=>e.initiatorType==='img').length"),'words':page.evaluate('counter.words'),'actions':{}}
   if kind.startswith('url-') and version=='new':assert record['collapsed_image_loads']==0,record
   for action in ['expand','pan','zoom','create']:
    page.evaluate('wholeReads=0;bboxReads=0');record['actions'][action]=page.evaluate(ACTION,action)
    if action=='expand':page.wait_for_function(IDLE,timeout=60000)
    if action in ['pan','zoom'] and version=='new':
     assert record['actions'][action]['whole_svg_reads']==0,record
     assert page.evaluate("(()=>{const a=map.draw.rbox(),b=helper.scrollbarRect(map);return ['x','y','width','height'].every(key=>Math.abs(a[key]-b[key])<2)})()"),'Cached scrollbar bounds diverged'
   assert page.evaluate('map.renderer.root.children[0].children.length')==14
   # The stored document retains complete images and can be reopened.
   assert page.evaluate('JSON.parse(saved).root.children[0].children.length')==14
   if version=='new':
    page.evaluate("map.execCommand('BACK')");page.wait_for_timeout(200)
    assert page.evaluate('map.renderer.root.children[0].children.length')==13
    page.evaluate("map.execCommand('FORWARD')");page.wait_for_timeout(200)
    assert page.evaluate('map.renderer.root.children[0].children.length')==14
    # No stringify/parse in getData or history copies, even with embedded image payloads.
    page.evaluate("(()=>{const original=JSON.stringify;try{JSON.stringify=()=>{throw Error('Image serialization in presentation copy')};const copy=map.getData(true);if(copy.root.children[0].children.length!==14)throw Error('Missing nodes');map.command.originAddHistory();}finally{JSON.stringify=original}})()")
   if version=='new':
    assert page.evaluate("!map.getSvgData().svgHTML.includes('kmind-original:')")
    if kind=='embedded-rich':
     assert page.evaluate("[...map.getSvgData().svg.node.querySelectorAll('img')].every(image=>image.getAttribute('src').startsWith('data:image/jpeg;base64,'))")
    page.evaluate("""()=>{
      const owner={},data={data:{uid:'counter-test',text:'<p>中文 &amp; <b>bold</b></p><img src="/images/never.jpg">'},children:[]};
      const original=document.createElement.bind(document);let templates=0;
      try{document.createElement=(name,...args)=>{if(name==='template')templates++;return original(name,...args)};
       const first=helper.countDocument(owner,data),second=helper.countDocument(owner,data);
       if(first.words!==9||second.words!==9||templates!==1)throw Error('Count cache');
       data.data.text='<p>changed</p>';if(helper.countDocument(owner,data).words!==7||templates!==2)throw Error('Count invalidation');
      }finally{document.createElement=original}
    }""")
   print(json.dumps(record),flush=True);results.append(record);scroll=page.evaluate('scrollbar.beforePluginDestroy();map.destroy();true');context.close()
 browser.close()
server.shutdown()
for kind in args.cases.split(','):
 before,after=[r for r in results if r['case']==kind];assert before['words']==after['words']
if args.output:Path(args.output).write_text(json.dumps({'scenario':'folded 13-image branch with count, scrollbar, detail listeners and save serialization','results':results},indent=2),encoding='utf-8')
