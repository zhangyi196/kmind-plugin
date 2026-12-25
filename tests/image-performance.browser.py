"""Real Chromium regression and baseline comparison; requires Python playwright and Pillow."""
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from io import BytesIO
import json, subprocess, argparse
from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser()
parser.add_argument('--output')
parser.add_argument('--counts', default='10,50,100')
parser.add_argument('--baseline-ref', default='HEAD')
args = parser.parse_args()
current = (ROOT / 'index.js').read_text('utf-8')
baseline = subprocess.run(['git', 'show', args.baseline_ref + ':index.js'], cwd=ROOT, capture_output=True, check=True).stdout.decode('utf-8')
fixture = BytesIO()
Image.effect_noise((1600, 1200), 50).convert('RGB').save(fixture, format='JPEG', quality=90)
jpeg = fixture.getvalue()
class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == '/widget.js':
            data = (ROOT / 'app/js/chunk-034978b9.js').read_bytes()
            mime = 'text/javascript'
        elif self.path.startswith('/engine/'):
            data = (baseline if self.path.endswith('baseline') else current).replace('return o(o.s="7d0e")', 'return o', 1).encode('utf-8')
            mime = 'text/javascript'
        elif self.path.startswith('/images/'):
            data = jpeg + self.path.encode('ascii')
            mime = 'image/jpeg'
        elif self.path == '/missing.png':
            self.send_response(404); self.end_headers(); return
        else:
            data = b'<html><head><meta charset="utf-8"></head><body style="margin:0"><div id="map" style="width:1200px;height:800px"></div></body></html>'
            mime = 'text/html'
        self.send_response(200)
        self.send_header('Content-Type', mime)
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        try: self.wfile.write(data)
        except (ConnectionAbortedError, ConnectionResetError, BrokenPipeError): pass
    def log_message(self, *_): pass
server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
Thread(target=server.serve_forever, daemon=True).start()
origin = 'http://127.0.0.1:' + str(server.server_port)

INIT = r'''async ({count,rich=false,repeat=false}) => {
 const MindMap = module.exports('7145').a;
 const children = Array.from({length:count}, (_,index)=>({data:rich ?
   {text:`<p>image ${index}<img src="/images/${repeat?0:index}.jpg" width="180" height="135"></p>`,richText:true} :
   {text:`image ${index}`,image:`${location.origin}/images/${repeat?0:index}.jpg`,imageSize:{width:1600,height:1200}},children:[]}));
 window.started=performance.now();
 window.map = new MindMap({imageViewportOptimization:false,el:document.getElementById('map'),data:{data:{text:'root'},children},fit:true});
 await new Promise(resolve=>map.on('node_tree_render_end',resolve));
 window.originalData = JSON.stringify(map.getData());
 window.renderMs=performance.now()-started;
}'''
READY = r'''async () => {
 const images = [...document.querySelectorAll('#map image,#map img')];
 await Promise.all(images.map(element=>new Promise(resolve=>{
  const image=new Image();image.onload=image.onerror=resolve;
  image.src=element.getAttribute('src')||element.getAttribute('href')||element.getAttribute('xlink:href');
  if(image.complete)resolve();
 })));
 await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
 return performance.now()-started;
}'''
with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=r'C:\Program Files\Google\Chrome\Application\chrome.exe', headless=True)
    results = []
    def open_page(version, context=None):
        context = context or browser.new_context(viewport={'width':1200,'height':800}, device_scale_factor=1)
        page = context.new_page(); page.goto(origin)
        page.evaluate('window.module={exports:{}}')
        page.add_script_tag(url=origin+'/engine/'+version)
        if version == 'widget':
            page.evaluate("window.webpackJsonp={push(chunk){Object.assign(module.exports.m,chunk[1])}}")
            page.add_script_tag(url=origin+'/widget.js')
        return context,page
    def settle(page, version):
        if version != 'baseline':
            page.wait_for_function("!module.exports('kmind-image-performance').manager(map).active && !module.exports('kmind-image-performance').manager(map).queue.length && !module.exports('kmind-image-performance').manager(map).pendingDom.size && module.exports('kmind-image-performance').manager(map).viewportFrame===null && module.exports('kmind-image-performance').manager(map).frame===null && !module.exports('kmind-image-performance').manager(map).viewIdleTimer && !module.exports('kmind-image-performance').manager(map).resumeTimer", timeout=90000)
        return page.evaluate(READY)
    for count in map(int,args.counts.split(',')):
        for version in ['baseline','optimized']:
            context,page = open_page(version)
            page.evaluate(INIT, {'count':count})
            ready = settle(page,version)
            assert page.evaluate('JSON.stringify(map.getData())===originalData'), 'Original data changed'
            measure = page.evaluate(r'''async () => {
              const durations=[];
              for(let i=0;i<30;i++){
                const start=performance.now();map.view.translateXTo(i*4);
                map.view.setScale(i%2?1.1:1);
                await new Promise(resolve=>requestAnimationFrame(resolve));durations.push(performance.now()-start);
              }
              return {average:durations.reduce((a,b)=>a+b)/durations.length, maximum:Math.max(...durations)};
            }''')
            exported = page.evaluate("(()=>{const data=map.getSvgData();return {originals:data.svgHTML.includes('/images/'),thumbnails:data.svgHTML.includes('data:image/webp'),markers:data.svgHTML.includes('data-kmind-original-src')};})()")
            assert exported['originals'] and not exported['thumbnails'] and not exported['markers'], exported
            record={'count':count,'version':version,'render_ms':round(page.evaluate('renderMs'),2),'images_ready_ms':round(ready,2),'pan_zoom_frame_ms':measure}
            if version=='optimized':
                record['stats']=page.evaluate("({...module.exports('kmind-image-performance').manager(map).stats})")
                assert record['stats']['maxConcurrent']<=2
                assert page.evaluate("[...document.querySelectorAll('image[data-kmind-original-src]')].every(image=>image.getAttribute('href').startsWith('data:image/webp'))")
                page.wait_for_timeout(300)
                page.close(); page=context.new_page();page.goto(origin);page.evaluate('window.module={exports:{}}');page.add_script_tag(url=origin+'/engine/optimized')
                page.evaluate(INIT, {'count':count});record['reopen_ready_ms']=round(settle(page,version),2)
                record['reopen_stats']=page.evaluate("({...module.exports('kmind-image-performance').manager(map).stats})")
                assert record['reopen_stats']['diskHits']==count, record
                assert record['reopen_stats']['decoded']==0, record
                assert page.evaluate('JSON.stringify(map.getData())===originalData')
            print(json.dumps(record),flush=True);results.append(record);context.close()
    context,page=open_page('optimized')
    page.evaluate(INIT, {'count':12,'rich':True,'repeat':True});settle(page,'optimized')
    stats=page.evaluate("({...module.exports('kmind-image-performance').manager(map).stats})")
    assert stats['requests']==1 and stats['memoryHits']>=11,stats
    assert page.evaluate('JSON.stringify(map.getData())===originalData')
    assert page.evaluate("[...document.querySelectorAll('#map img')].every(image=>image.getAttribute('src').startsWith('data:image/webp'))")
    assert page.evaluate("!map.getSvgData().svgHTML.includes('data:image/webp')")
    page.evaluate("window.failedSvg={attr(k,v){if(v!==undefined)this[k]=v;return this[k]},node:document.createElementNS('http://www.w3.org/2000/svg','image')};module.exports('kmind-image-performance').loadSvg({mindMap:map},failedSvg,location.origin+'/missing.png',[100,100])")
    settle(page,'optimized')
    assert page.evaluate("failedSvg.href.endsWith('/missing.png')")
    page.evaluate("window.manager=module.exports('kmind-image-performance').manager(map);window.pending=manager.request(location.origin+'/images/dispose.jpg',100,100);map.destroy()")
    page.evaluate('pending')
    assert page.evaluate('manager.disposed && manager.queue.length===0 && manager.entries.size===0 && manager.pendingDom.size===0')
    print('Rich-text, deduplication, original export, failures and disposal regressions passed.',flush=True)
    context.close()
    context,page=open_page('widget')
    page.evaluate(INIT, {'count':10});settle(page,'widget')
    assert page.evaluate('JSON.stringify(map.getData())===originalData')
    assert page.evaluate("[...document.querySelectorAll('image[data-kmind-original-src]')].every(image=>image.getAttribute('href').startsWith('data:image/webp'))")
    assert page.evaluate("!map.getSvgData().svgHTML.includes('data:image/webp')")
    # Cache failure must fall back to the original without changing node dimensions.
    page.evaluate("""()=>{
      const image=document.createElement('img');image.width=180;image.height=135;
      image.setAttribute('data-kmind-original-src',location.origin+'/images/0.jpg');
      image.src='data:image/webp;base64,corrupt';map.el.appendChild(image);
      image.dispatchEvent(new Event('error'));
      if(!image.src.endsWith('/images/0.jpg')||image.width!==180||image.height!==135)throw Error('Cache fallback failed');
      image.remove();
      const service=module.exports('kmind-image-performance');
      if(service.rasterSource('assets/animated.gif')||service.rasterSource('javascript:invalid'))throw Error('Unsafe/animated format');
      const gif=new Uint8Array([71,73,70,56,57,97]);
      if(!service.animated(gif,'image/png'))throw Error('Disguised animated format');
      const webp=new Uint8Array(24);webp.set([82,73,70,70],0);webp.set([87,69,66,80],8);webp.set([65,78,73,77],12);
      if(!service.animated(webp,'image/webp'))throw Error('Animated WebP');
    }""")
    page.evaluate("window.map.updateData({data:{text:'root'},children:[{data:{richText:true,text:'<p><img src=\"/images/0.jpg\" width=\"180\" height=\"135\"></p>'},children:[]}]})")
    page.wait_for_timeout(200);settle(page,'widget')
    assert page.evaluate("document.querySelector('#map img[data-kmind-image-key]').src.startsWith('data:image/webp')")
    print('Embedded app bundle: native/rich images, original export, malformed cache and animated formats passed.',flush=True)
    context.close()
    context=browser.new_context()
    page=context.new_page();page.goto(origin)
    page.evaluate("Object.defineProperty(window,'indexedDB',{get(){throw Error('Storage disabled')}});window.module={exports:{}}")
    page.add_script_tag(url=origin+'/engine/optimized')
    page.evaluate(INIT, {'count':3});settle(page,'optimized')
    # First previews can now arrive while fit is changing the camera,
    # followed by the settled display tier. All three must become usable.
    fallback=page.evaluate("(()=>{const c=module.exports('kmind-image-performance').manager(map);return {stats:{...c.stats},ready:[...c.records.values()].filter(r=>r.displayed&&r.currentKey===r.wantedKey&&r.targets[0].getAttribute('href').startsWith('data:image/webp')).length}})()")
    assert 3<=fallback['stats']['thumbnails']<=6 and fallback['stats']['diskHits']==0 and fallback['ready']==3, fallback
    assert page.evaluate('JSON.stringify(map.getData())===originalData')
    print('Storage unavailable: in-memory thumbnails and document data passed.',flush=True)
    context.close();browser.close()
server.shutdown()
if args.output:
    Path(args.output).write_text(json.dumps({'baseline_ref':subprocess.run(['git','rev-parse',args.baseline_ref],cwd=ROOT,capture_output=True,check=True,text=True).stdout.strip(),'fixture':{'width':1600,'height':1200,'bytes':len(jpeg)},'results':results},indent=2),encoding='utf-8')
