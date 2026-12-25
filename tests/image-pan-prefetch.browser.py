"""Phase 4: measure cold motion, predictive near-cache, and warm long-distance pan."""
from pathlib import Path
from io import BytesIO
from threading import Thread
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright
import argparse, hashlib, json, tempfile

ROOT=Path(__file__).resolve().parents[1]
parser=argparse.ArgumentParser()
parser.add_argument('--baseline-file')
parser.add_argument('--counts',default='13,50,100,200')
parser.add_argument('--output')
args=parser.parse_args()
current=(ROOT/'index.js').read_text('utf8')
baseline=Path(args.baseline_file) if args.baseline_file else Path(tempfile.gettempdir())/'kmind-phase3-before-predictive/index.js'
previous=baseline.read_text('utf8') if baseline.exists() else None
# Give every picture distinct visual pixels, not just a different URL/hash.
# Otherwise the browser could deduplicate identical generated thumbnail surfaces
# and make the warm-pan test unrealistically cheap.
base=Image.effect_noise((1600,1200),24).convert('RGB')
assets={}
paths=[]
for i in range(220):
    image=base.copy()
    draw=ImageDraw.Draw(image)
    draw.rectangle((0,0,500,400),fill=((i*59)%256,(i*113)%256,(i*173)%256))
    for bit in range(8):
        if i & (1<<bit):
            draw.rectangle((bit*55,400,bit*55+45,850),fill=(20,50,100))
    buf=BytesIO();image.save(buf,format='JPEG',quality=85);jpeg=buf.getvalue()
    digest=hashlib.sha256(jpeg).hexdigest()
    path='/assets/kmind-image-'+digest+'-20000101000000-'+digest[:7]+'.jpg'
    assets[path]=jpeg;paths.append(path)
def engine(source):
    return source.replace('return o(o.s="7d0e")','return o',1).encode()
class Server(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path=='/old.js': data,mime=engine(previous),'text/javascript'
        elif self.path=='/engine.js': data,mime=engine(current),'text/javascript'
        elif self.path=='/app.js': data,mime=(ROOT/'app/js/chunk-034978b9.js').read_bytes(),'text/javascript'
        elif self.path in assets: data,mime=assets[self.path],'image/jpeg'
        else:data,mime=b'<meta charset="utf-8"><body style="margin:0"><div id="map" style="width:1200px;height:800px"></div></body>','text/html'
        self.send_response(200);self.send_header('Content-Type',mime);self.send_header('Content-Length',str(len(data)));self.end_headers()
        try:self.wfile.write(data)
        except (ConnectionResetError,ConnectionAbortedError,BrokenPipeError):pass
    def log_message(self,*args):pass
server=ThreadingHTTPServer(('127.0.0.1',0),Server)
Thread(target=server.serve_forever,daemon=True).start()
origin=f'http://127.0.0.1:{server.server_port}'
INIT=r"""async ({paths,rich,warm})=>{
 const MindMap=module.exports('7145').a;
 const children=rich?[{data:{richText:true,text:paths.map(src=>'<p><img src="'+src+'" width="180" height="135"></p>').join('')},children:[]}]:
  paths.map((src,i)=>({data:{text:'image '+i,image:src,imageSize:{width:1600,height:1200}},children:[]}));
 window.map=new MindMap({el:document.getElementById('map'),data:{data:{text:'root'},children:[{data:{text:'branch'},children}]},imageIdlePrewarm:warm});
 await new Promise(resolve=>map.on('node_tree_render_end',resolve));
 window.cache=module.exports('kmind-image-performance').manager(map);
 window.records=()=>[...cache.records.values()].filter(r=>r.bounds&&r.targets[0]?.isConnected).sort((a,b)=>a.bounds.top-b.bounds.top);
 window.position=r=>{
   const b=r.bounds,t=map.draw.transform();
   return {x:600-(b.left+b.width/2)*t.scaleX,y:400-(b.top+b.height/2)*t.scaleY};
 };
 window.center=r=>{const p=position(r);map.view.translateXTo(p.x);map.view.translateYTo(p.y)};
 window.visibleTarget=r=>{
   const b=r.bounds,t=map.draw.transform(),left=b.left*t.scaleX+t.translateX,top=b.top*t.scaleY+t.translateY;
   return left+b.width*t.scaleX>1&&top+b.height*t.scaleY>1&&left<1199&&top<799;
 };
 window.painted=r=>r.displayed&&r.targets[0]?.isConnected&&
  !r.node.group.node.hasAttribute('data-kmind-viewport-visibility')&&
  !r.targets[0].getAttribute(r.svg?'href':'src').startsWith('data:image/svg+xml');
 window.idle=()=>!cache.active&&!cache.queue.length&&!cache.pendingDom.size&&cache.frame===null&&cache.viewportFrame===null&&!cache.resumeTimer&&!cache.viewIdleTimer;
 await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
 center(records()[0]);window.original=JSON.stringify(map.getData());
}"""
def setup(browser,count,version='new',rich=False,warm=False,app=False,context=None):
    ctx=context or browser.new_context(viewport={'width':1200,'height':800})
    page=ctx.new_page();page.on('pageerror',lambda error:print('PAGE ERROR',error,flush=True));page.goto(origin)
    page.evaluate('window.module={exports:{}}')
    page.add_script_tag(url=origin+('/old.js' if version=='old' else '/engine.js'))
    if app:
        page.evaluate("window.webpackJsonp={push(chunk){Object.assign(module.exports.m,chunk[1])}}")
        page.add_script_tag(url=origin+'/app.js')
    page.evaluate(INIT,{'paths':paths[:count],'rich':rich,'warm':warm})
    page.wait_for_function('idle()',timeout=60000)
    return ctx,page

COLD=r"""async ()=>{
 const target=records()[records().length-3], p=position(target), before={...cache.stats};
 if (target.displayed) throw Error('Cold target already displayed');
 map.view.translateXTo(p.x);
 const start=performance.now();let first=null,frames=[],last=start;
 // Jump to an unprepared area, then keep panning. In phase 3 the idle
 // gate prevented every newly visible image from appearing until motion stopped.
 for(;;){
   const elapsed=performance.now()-start;
   if(elapsed>=850)break;
   map.view.translateYTo(p.y+Math.sin(elapsed/35)*10);
   await new Promise(r=>requestAnimationFrame(r));
   const now=performance.now();frames.push(now-last);last=now;
   if(first===null&&painted(target))first=now-start;
 }
 const during=first!==null, motionRequests=(cache.stats.motionRequests||0)-(before.motionRequests||0);
 while(first===null&&performance.now()-start<12000){
   await new Promise(r=>requestAnimationFrame(r));if(painted(target))first=performance.now()-start;
 }
 return {first_preview_ms:first,during_motion:during,motion_requests:motionRequests,max_frame_ms:Math.max(...frames)};
}"""
WARM=r"""async ()=>{
 const list=records(), startP=position(list[0]), endP=position(list[list.length-1]);
 const before={...cache.stats}, frames=[], missing=new Set(), firsts=new Map(), firstFrameDelays=[];
 let last=performance.now(),frame=0;
 // Sweep both directions without stopping: a ready low tier should never
 // wait for the 150ms artwork upgrade gate.
 for(const direction of [1,-1]){
   const start=performance.now();
   for(;;){
     const elapsed=performance.now()-start, fraction=Math.min(1,elapsed/1400);
     const f=direction>0?fraction:1-fraction;
     map.view.translateXTo(startP.x+(endP.x-startP.x)*f);
     map.view.translateYTo(startP.y+(endP.y-startP.y)*f);
     await new Promise(r=>requestAnimationFrame(r));
     const now=performance.now();frames.push(now-last);last=now;frame++;
     for(const r of list){
       if (!visibleTarget(r)) {firsts.delete(r.id);continue;}
       if(!firsts.has(r.id))firsts.set(r.id,{frame,at:now,ready:false});
       const first=firsts.get(r.id);
       if(!first.ready&&painted(r)){first.ready=true;firstFrameDelays.push(frame-first.frame);}
       if(frame-first.frame>=1&&!first.ready)missing.add(r.id);
     }
     if(fraction===1)break;
   }
 }
 const sorted=frames.slice().sort((a,b)=>a-b);
 return {frames:frames.length,p95_frame_ms:sorted[Math.floor((sorted.length-1)*.95)],max_frame_ms:Math.max(...frames),
   visible_entries:firstFrameDelays.length,max_preview_delay_frames:Math.max(0,...firstFrameDelays),missing_after_one_frame:missing.size,
   immediate_cache_hits:cache.stats.immediateHits-before.immediateHits,
   original_requests:cache.stats.requests-before.requests,source_decodes:cache.stats.decoded-before.decoded};
}"""
results=[]
with sync_playwright() as playwright:
    browser=playwright.chromium.launch(executable_path=r'C:\Program Files\Google\Chrome\Application\chrome.exe',headless=True)
    for version in (['old','new'] if previous else ['new']):
        ctx,page=setup(browser,50,version=version)
        data=page.evaluate(COLD)
        assert data['first_preview_ms'] is not None,data
        if version=='new':assert data['during_motion'] and data['motion_requests']>0,data
        else:assert not data['during_motion'],data
        page.wait_for_function('idle()',timeout=60000)
        assert page.evaluate('JSON.stringify(map.getData())===original')
        print(json.dumps({'scenario':'cold_continuous_pan','version':version,**data}),flush=True)
        results.append({'scenario':'cold_continuous_pan','version':version,**data})
        if version=='new':
            prediction=page.evaluate("""async()=>{
              const list=records(),p=position(list[Math.floor(list.length/2)]);
              map.view.translateXTo(p.x);map.view.translateYTo(p.y);
              for(let i=1;i<=6;i++){map.view.translateYTo(p.y-i*70);await new Promise(r=>requestAnimationFrame(r));}
              const t=map.draw.transform();
              const ahead=list.filter(r=>r.bounds.top*t.scaleY+t.translateY>1600&&r.visible);
              const behind=list.filter(r=>(r.bounds.top+r.bounds.height)*t.scaleY+t.translateY< -1200&&r.visible);
              return {velocity:cache.velocity.y,ahead:ahead.length,behind:behind.length};
            }""")
            assert prediction['velocity']<0 and prediction['ahead']>0 and prediction['behind']==0,prediction
            results.append({'scenario':'directional_lookahead',**prediction})
            print(json.dumps(results[-1]),flush=True)
        page.evaluate('map.destroy()');ctx.close()
    for count,rich,app in [(n,False,False) for n in map(int,args.counts.split(','))]+[(100,True,True)]:
        ctx,page=setup(browser,count,rich=rich,warm=True,app=app)
        # When all expanded sources are available, idle warming fills only
        # memory; distant DOM elements remain blank until the viewport moves.
        page.wait_for_function("records().every(r=>r.displayed||!!cache.findReady(r,'128')) && !cache.warming && !cache.active && !cache.queue.length",timeout=120000)
        before=page.evaluate("({stats:{...cache.stats},records:records().length,ready:records().filter(r=>r.displayed||cache.findReady(r,'128')).length,far:records().filter(r=>!r.visible).length,retained:[...cache.entries.values()].filter(e=>e.keeper).length,uniquePreviews:new Set([...cache.entries.values()].map(e=>e.url).filter(Boolean)).size})")
        assert before['ready']==count and before['uniquePreviews']>=count,before
        assert before['stats']['cacheEntries']<=320 and before['stats']['cacheBytes']<=24*1024*1024 and before['stats']['retainedDecodedBytes']<=48*1024*1024,before
        if count>=50:
            assert before['far']>0 and before['stats']['warmedImages']>0,before
            assert page.evaluate("records().filter(r=>!r.visible).every(r=>!r.displayed)")
        data=page.evaluate(WARM)
        assert data['missing_after_one_frame']==0,data
        assert data['source_decodes']==0 and data['original_requests']==0,data
        page.wait_for_function('idle()',timeout=60000)
        assert page.evaluate('JSON.stringify(map.getData())===original')
        assert page.evaluate("map.getSvgData().svgHTML.includes('/assets/kmind-image-') && !map.getSvgData().svgHTML.includes('kmind-original:')")
        row={'scenario':'warmed_pan','build':'app' if app else 'root','rich':rich,'count':count,'prepared':before,**data}
        results.append(row);print(json.dumps(row),flush=True)
        previousCount=page.evaluate('cache.stats.requests')
        page.evaluate("map.execCommand('SET_NODE_EXPAND',map.renderer.root.children[0],false)")
        page.wait_for_timeout(850);page.wait_for_function('idle()',timeout=60000)
        assert page.evaluate('cache.stats.visibleImages===0 && cache.stats.requests=== '+str(previousCount))
        page.evaluate('map.destroy()')
        assert page.evaluate('cache.disposed && !cache.entries.size && !cache.records.size && cache.warmTimer===null')
        # On a reopened migrated document, SHA-addressed disk previews avoid
        # fetching the original assets even when the in-memory cache is gone.
        if count==50 and not rich:
            page.close()
            _,reopen=setup(browser,count,warm=False,context=ctx)
            stats=reopen.evaluate('({...cache.stats})')
            assert stats['diskHits']>0 and stats['decoded']==0,stats
            far=reopen.evaluate("""async()=>{
              const record=records().find(r=>!r.visible&&!cache.readyEntry(r.src,'128'));
              if(!record)throw Error('Expected distant preview not in memory');
              const before={...cache.stats};
              const url=await cache.request(record.src,record.width,record.height,()=>true,[128]);
              return {ready:url.startsWith('data:image/webp'),requests:cache.stats.requests-before.requests,diskHits:cache.stats.diskHits-before.diskHits,decodes:cache.stats.decoded-before.decoded};
            }""")
            assert far=={'ready':True,'requests':0,'diskHits':1,'decodes':0},far
            results.append({'scenario':'reopen_managed_disk','count':count,'stats':stats,'distant_preview':far})
            print(json.dumps(results[-1]),flush=True)
            reopen.evaluate('map.destroy()')
        ctx.close()
    browser.close()
server.shutdown()
if args.output:Path(args.output).write_text(json.dumps({'synthetic_fixture':'distinct 1600x1200 JPEG pixels, SHA-managed paths, Chromium; warm timings are DOM-ready frame observations, not physical display benchmark','results':results},indent=2),encoding='utf8')
print('Predictive viewport, cold motion, idle prewarm, cache bounds, rapid round-trip, collapse, reopen and both engines passed.')
