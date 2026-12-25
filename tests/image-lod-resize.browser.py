"""Exercise adaptive image tiers and real pointer/keyboard resizing in both shipped builds."""
from pathlib import Path
from io import BytesIO
from threading import Thread
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json, math
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
img=Image.new('RGB',(1600,1200),'white')
draw=ImageDraw.Draw(img)
for x in range(0,1600,8):
    draw.line((x,0,x,1199),fill=(12,24,42),width=2)
for y in range(0,1200,12):
    draw.line((0,y,1599,y),fill=(30,112,185),width=2)
buf=BytesIO();img.save(buf,format='PNG');png=buf.getvalue()
engine=(ROOT/'index.js').read_text('utf-8').replace('return o(o.s="7d0e")','return o',1).encode()
class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path=='/engine.js': data,mime=engine,'text/javascript'
        elif self.path=='/engine-chunk.js':data,mime=(ROOT/'app/js/chunk-034978b9.js').read_bytes(),'text/javascript'
        elif self.path=='/resize-chunk.js':data,mime=(ROOT/'app/js/chunk-37cf6f14.js').read_bytes(),'text/javascript'
        elif self.path.startswith('/image'):data,mime=png,'image/png'
        else:data,mime=b'<meta charset="utf-8"><body style="margin:0"><div class="kmind-doctree-doc-root" style="position:absolute;z-index:7;inset:0"><div id="map" style="width:1200px;height:800px"></div></div></body>','text/html'
        self.send_response(200);self.send_header('Content-Type',mime);self.send_header('Content-Length',str(len(data)));self.end_headers()
        try:self.wfile.write(data)
        except (ConnectionResetError,ConnectionAbortedError,BrokenPipeError):pass
    def log_message(self,*args):pass
server=ThreadingHTTPServer(('127.0.0.1',0),Handler);Thread(target=server.serve_forever,daemon=True).start()
origin=f'http://127.0.0.1:{server.server_port}'
SETUP=r"""async ({rich})=>{
    const MindMap=module.exports('7145').a;MindMap.usePlugin(module.exports('fa22').a);
    const source=location.origin+'/image.png';
    const data=rich?{text:'<p>image<img src="'+source+'" width="133.333" height="100"></p>',richText:true}:{text:'image',image:source,imageTitle:'fine lines',imageSize:{width:1600,height:1200}};
    window.map=new MindMap({el:document.getElementById('map'),data:{data:{text:'root'},children:[{data,children:[]}]},enableShortcutOnlyWhenMouseInSvg:false});
    await new Promise(resolve=>map.on('node_tree_render_end',resolve));
    window.node=()=>map.renderer.root.children[0];
    window.cache=module.exports('kmind-image-performance').manager(map);
    window.source=source;
    window.image=()=>rich?node().group.node.querySelector('img'):node()._imgData.node.node;
    window.href=()=>image().getAttribute(rich?'src':'href');
    window.center=()=>{const b=image().getBoundingClientRect(),a=map.el.getBoundingClientRect();map.view.translateX(a.left+a.width/2-b.left-b.width/2);map.view.translateY(a.top+a.height/2-b.top-b.height/2);};
    window.size=()=>node().getData('imageSize');
    window.pixelSize=async()=>{const im=new Image();im.src=href();await im.decode();return [im.naturalWidth,im.naturalHeight];};
    window.ready=()=>{const r=[...cache.records.values()].find(r=>r.visible&&r.targets.includes(image()));return !!(r&&r.displayed&&r.currentKey===r.wantedKey&&!r.pending&&!cache.active&&!cache.viewIdleTimer)};
    center();
}"""
def init(browser,variant,dpr=1,rich=False):
    ctx=browser.new_context(viewport={'width':1200,'height':800},device_scale_factor=dpr)
    page=ctx.new_page();page.on('pageerror',lambda e: print('PAGE ERROR',e,flush=True));page.goto(origin)
    page.evaluate('window.module={exports:{}}');page.add_script_tag(url=origin+'/engine.js')
    if variant=='app':
        page.evaluate("window.webpackJsonp={push(chunk){Object.assign(module.exports.m,chunk[1])}}")
        page.add_script_tag(url=origin+'/engine-chunk.js');page.add_script_tag(url=origin+'/resize-chunk.js')
    page.evaluate(SETUP,{'rich':rich});page.wait_for_function('ready()',timeout=20000)
    return ctx,page
def zoom(page,value):
    page.evaluate("(v)=>{map.view.setScale(v);center()}",value)
    page.wait_for_function('ready()',timeout=20000)
def select(page):
    page.locator('svg image').first.click()
    page.wait_for_function("map.nodeImgAdjust.node && map.nodeImgAdjust.portal.style.display==='block'")
def drag(page,corner,amount,cancel=False):
    handle=page.locator(f'.kmind-image-corner[data-corner="{corner}"]')
    b=handle.bounding_box();assert b['width']>=16 and b['height']>=16,b
    x=b['x']+b['width']/2;y=b['y']+b['height']/2
    assert handle.evaluate('(el)=>el.contains(document.elementFromPoint(...[el.getBoundingClientRect().x+9,el.getBoundingClientRect().y+9]))')
    rect=page.locator('.kmind-image-selection').bounding_box()
    before=page.evaluate('({size:size(),view:map.view.getTransformData(),history:map.command.history.length})')
    page.mouse.move(x,y);page.mouse.down()
    sx=-1 if 'w' in corner else 1;sy=-1 if 'n' in corner else 1
    page.mouse.move(x+sx*rect['width']*amount,y+sy*rect['height']*amount,steps=6)
    page.wait_for_timeout(100)
    assert page.evaluate('!!map.nodeImgAdjust.drag')
    assert page.evaluate('size()')==before['size'],'data changed during drag'
    assert page.evaluate('map.view.getTransformData()')==before['view'],'canvas moved during drag'
    assert page.evaluate('map.command.history.length')==before['history']
    moved=page.locator('.kmind-image-selection').bounding_box()
    assert abs((moved['x']+moved['width'] if sx<0 else moved['x'])-(rect['x']+rect['width'] if sx<0 else rect['x']))<2
    assert abs((moved['y']+moved['height'] if sy<0 else moved['y'])-(rect['y']+rect['height'] if sy<0 else rect['y']))<2
    if cancel:
        page.keyboard.press('Escape');page.mouse.up();page.wait_for_timeout(200)
        assert page.evaluate('size()')==before['size']
        assert page.evaluate('map.command.history.length')==before['history']
        return
    page.mouse.up();page.wait_for_timeout(300)
    actual=page.evaluate('size()')
    assert actual['custom'] and actual['originalWidth']==1600 and actual['originalHeight']==1200,actual
    assert math.isclose(actual['width']/actual['height'],4/3,rel_tol=.001),actual
    assert page.evaluate('map.command.history.length')==before['history']+1
    assert page.evaluate('!!map.nodeImgAdjust.node'),'selection lost after resize'
    return actual
results=[]
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=r'C:\Program Files\Google\Chrome\Application\chrome.exe',headless=True)
    for variant in ['root','app']:
        for dpr in [1,2]:
            ctx,page=init(browser,variant,dpr)
            original=page.evaluate('JSON.stringify(map.getData())')
            for scale in [.5,1,2,4]:
                zoom(page,scale)
                pixels=page.evaluate('pixelSize()')
                assert pixels[0]>=min(1600,math.floor(133.333*scale*dpr)),(variant,dpr,scale,pixels)
                assert pixels[1]>=min(1200,math.floor(100*scale*dpr)),(variant,dpr,scale,pixels)
                assert page.evaluate('JSON.stringify(map.getData())')==original
                results.append({'build':variant,'dpr':dpr,'scale':scale,'pixels':pixels})
            zoom(page,1);old=page.evaluate('href()')
            page.evaluate("async()=>{for(const scale of [1.5,2,3,4]){map.view.setScale(scale);center();await new Promise(r=>setTimeout(r,20));if(href()!=="+json.dumps(old)+")throw Error('preview changed mid-zoom')}}")
            page.wait_for_function('ready()',timeout=20000)
            assert page.evaluate('pixelSize()')[0]>=min(1600,math.floor(133.333*4*dpr))
            assert page.evaluate("map.getSvgData().svgHTML.includes(source)")
            if dpr==1:
                zoom(page,1);select(page)
                page.mouse.move(30,30);page.wait_for_timeout(50)
                assert page.locator('.kmind-image-selection').is_visible()
                before=page.evaluate("({size:size(),history:map.command.history.length})")
                page.locator('.kmind-image-corner[data-corner="se"]').click()
                page.wait_for_timeout(250)
                assert page.evaluate("({size:size(),history:map.command.history.length})")==before
                for corner in ['nw','ne','sw','se']:
                    actual=drag(page,corner,.15)
                zoom(page,.5); drag(page,'se',.1)
                zoom(page,2); drag(page,'se',-.1)
                zoom(page,1)
                drag(page,'se',.15,cancel=True)
                select(page)
                page.locator('svg image').first.click(button='right')
                page.get_by_role('button',name='恢复默认大小').click()
                page.wait_for_timeout(300)
                assert page.evaluate('size()')=={'width':1600,'height':1200,'custom':False}
                select(page)
                page.evaluate("window.viewerSource=null;map.on('node_img_dblclick',(n,e)=>{viewerSource=n.getData('image');e.stopPropagation();e.preventDefault()})")
                page.locator('svg image').first.dblclick();page.wait_for_timeout(100)
                assert page.evaluate('viewerSource===source')
                select(page);page.keyboard.press('Enter');page.wait_for_timeout(300)
                assert page.evaluate('map.renderer.root.children.length')==2
                page.evaluate("map.renderer.textEdit.hideEditTextBox();map.execCommand('BACK')");page.wait_for_timeout(300)
                assert page.evaluate('map.renderer.root.children.length')==1
                select(page);page.keyboard.press('Delete');page.wait_for_timeout(250)
                assert page.evaluate('map.renderer.root.children.length')==1 and not page.evaluate("node().getData('image')")
                page.evaluate("map.execCommand('BACK')");page.wait_for_timeout(300);assert page.evaluate("node().getData('image')===source")
                select(page);page.keyboard.press('Tab');page.wait_for_timeout(250)
                assert page.evaluate('node().children.length')==1
                page.keyboard.press('Escape');page.wait_for_timeout(100)
                # Explicit node-only deletion is still handled by the engine.
                page.evaluate("map.renderer.textEdit.hideEditTextBox()")
                pos=page.evaluate("(()=>{const r=node().children[0].group.node.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()")
                page.mouse.click(pos['x'],pos['y']);page.keyboard.press('Delete');page.wait_for_timeout(300)
                assert page.evaluate('node().children.length')==0
                select(page);page.evaluate("map.setMode('readonly')");page.wait_for_timeout(100)
                assert not page.locator('.kmind-image-selection').is_visible()
                page.locator('svg image').first.click();page.wait_for_timeout(100)
                assert not page.locator('.kmind-image-selection').is_visible()
            ctx.close()
        ctx,page=init(browser,variant,1)
        old=page.evaluate('href()')
        page.route('**/image.png',lambda route:route.abort() if route.request.resource_type=='fetch' else route.continue_())
        page.evaluate("map.view.setScale(4);center()")
        page.wait_for_function('cache.stats.fallbacks>0',timeout=20000)
        page.wait_for_timeout(100)
        assert page.evaluate('href()')==old,'Failed LOD upgrade replaced a working preview'
        page.unroute('**/image.png')
        page.wait_for_function('ready()',timeout=20000)
        assert page.evaluate('pixelSize()')[0]>=533
        ctx.close()
        ctx,page=init(browser,variant,2,rich=True);zoom(page,4)
        assert page.evaluate('pixelSize()')[0]>=1066
        assert page.evaluate("node().getData('text').includes(source)")
        ctx.close()
    browser.close()
server.shutdown()
for result in results:print(json.dumps(result))
print('LOD, original data, four corners, cancellation, reset, image-only delete, undo, Enter/Tab, original viewer event, node delete, readonly, failed-tier retry and rich-text checks passed.')

