/* Native node image selection and non-destructive corner resizing. */
'use strict';
class ImageResize {
  constructor({mindMap}) {
    this.mindMap = mindMap;
    this.node = null; this.img = null; this.drag = null; this.frame = null;
    this.listeners = []; this.domListeners = []; this.disposed = false;
    const bind = (name, fn) => { mindMap.on(name, fn); this.listeners.push([name, fn]); };
    const dom = (target, name, fn, options) => {
      target.addEventListener(name, fn, options); this.domListeners.push([target,name,fn,options]);
    };
    bind('node_img_click', (node, svg) => this.select(node, svg));
    bind('node_img_dblclick', () => this.clear());
    bind('node_active', (node, list) => {
      if (this.node && !(list || []).some(n => n.uid === this.node.uid)) this.clear();
    });
    bind('draw_click', () => this.clear());
    bind('node_tree_render_end', () => this.queue());
    bind('view_data_change', () => { if (this.drag) this.cancelDrag(); this.closeMenu(); this.queue(); });
    bind('mode_change', () => this.clear());
    bind('before_set_data', () => this.clear());
    bind('before_update_data', () => this.clear());
    bind('beforeDestroy', () => this.dispose());
    dom(document, 'pointerdown', e => {
      if (!this.node || this.drag) return;
      if (this.portal && this.portal.contains(e.target) || this.menu && this.menu.contains(e.target)) return;
      if (e.target === this.imageElement() || e.target.closest && e.target.closest('.nodeImgPlacementToolbar')) return;
      this.clear();
    }, true);
    // Stop compatibility mouse events on the handles; the map must not begin a pan.
    dom(document, 'pointermove', e => { if (this.drag && e.pointerId === this.drag.pointerId) { e.preventDefault(); e.stopPropagation(); this.dragMove(e); } }, true);
    dom(document, 'pointerup', e => { if (this.drag && e.pointerId === this.drag.pointerId) { e.preventDefault(); e.stopPropagation(); this.dragMove(e); this.finishDrag(); } }, true);
    dom(document, 'pointercancel', e => { if (this.drag && e.pointerId === this.drag.pointerId) this.cancelDrag(); }, true);
    dom(window, 'blur', () => { this.cancelDrag(); this.closeMenu(); });
    dom(window, 'scroll', () => { if(this.drag)this.cancelDrag();this.queue(); }, true);
    dom(window, 'resize', () => { if(this.drag)this.cancelDrag();this.queue(); });
    dom(mindMap.el, 'contextmenu', e => {
      if (this.node && e.target === this.imageElement() && !mindMap.opt.readonly) {
        e.preventDefault(); e.stopImmediatePropagation(); this.openMenu(e);
      }
    }, true);
    // Escape must also cancel if the pointer is captured outside the map.
    dom(document, 'keydown', e => {
      if (this.drag && e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); this.cancelDrag(); this.clear(); }
    }, true);
    if (typeof ResizeObserver !== 'undefined') {
      this.observer = new ResizeObserver(() => this.queue()); this.observer.observe(mindMap.el);
    }
  }
  imageElement() { return this.img && this.img.node; }
  select(node, svg) {
    if (this.disposed || this.mindMap.opt.readonly || !node || !svg || !node.getData('image')) return;
    this.cancelDrag(); this.closeMenu();
    this.node = node; this.img = svg; this.source = node.getData('image');
    this.ensurePortal(); this.queue();
  }
  ensurePortal() {
    if (this.portal) return;
    const portal = this.portal = document.createElement('div');
    portal.className = 'kmind-image-selection-portal';
    portal.style.cssText = 'position:fixed;pointer-events:none;overflow:hidden;display:none;';
    const frame = this.handleEl = document.createElement('div');
    frame.className = 'node-img-handle kmind-image-selection';
    frame.style.cssText = 'position:absolute;box-sizing:border-box;border:1px solid #3284e8;pointer-events:none;';
    const preview = this.preview = document.createElement('img');
    preview.alt = ''; preview.draggable = false;
    preview.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:fill;display:none;pointer-events:none;';
    frame.appendChild(preview);
    for (const [corner,x,y] of [['nw',-1,-1],['ne',1,-1],['sw',-1,1],['se',1,1]]) {
      const handle = document.createElement('div');
      handle.className = 'node-image-resize kmind-image-corner';
      handle.dataset.corner = corner;
      handle.title = '拖动调整图片大小';
      handle.style.cssText = 'position:absolute;pointer-events:auto;touch-action:none;box-sizing:border-box;width:18px;height:18px;display:grid;place-items:center;transform:translate(-50%,-50%);cursor:' +
        (x===y?'nwse-resize':'nesw-resize') + ';left:'+(x<0?'0':'100%')+';top:'+(y<0?'0':'100%')+';';
      const dot = document.createElement('span');
      dot.style.cssText = 'width:8px;height:8px;background:#fff;border:1px solid #3284e8;border-radius:2px;box-sizing:border-box;pointer-events:none;';
      handle.appendChild(dot);
      handle.addEventListener('pointerdown', e => this.startDrag(e,x,y,handle));
      handle.addEventListener('lostpointercapture', () => { if (this.drag) this.cancelDrag(); });
      for (const event of ['mousedown','mouseup','click','dblclick','contextmenu'])
        handle.addEventListener(event, e => { e.preventDefault(); e.stopPropagation(); });
      frame.appendChild(handle);
    }
    this.label = document.createElement('div');
    this.label.style.cssText = 'position:absolute;top:100%;left:50%;transform:translate(-50%,8px);white-space:nowrap;font:12px sans-serif;background:#27364a;color:white;padding:3px 7px;border-radius:4px;display:none;pointer-events:none;';
    frame.appendChild(this.label); portal.appendChild(frame); document.body.appendChild(portal);
  }
  layer() {
    let z = 10;
    for (let el=this.mindMap.el; el && el!==document.body; el=el.parentElement) {
      const n = Number.parseInt(getComputedStyle(el).zIndex,10);
      if (Number.isFinite(n)) z = Math.max(z,n+1);
    }
    return z;
  }
  liveNode() {
    if (!this.node) return null;
    const active = this.mindMap.renderer.activeNodeList || [];
    const node = active.find(n => n.uid === this.node.uid) || this.node;
    if (!node.group || !node.group.node.isConnected || node.getData('image') !== this.source ||
        !node._imgData || !node._imgData.node || !node._imgData.node.node.isConnected) return null;
    this.node = node; this.img = node._imgData.node;
    return node;
  }
  queue() {
    if (!this.node || this.disposed || this.frame !== null) return;
    this.frame = requestAnimationFrame(() => { this.frame = null; this.refresh(); });
  }
  refresh() {
    if (!this.node || this.disposed) return;
    if (this.mindMap.opt.readonly || !this.liveNode()) { this.clear(); return; }
    if (this.drag) return;
    const image = this.imageElement(), box = image.getBoundingClientRect(), area = this.mindMap.el.getBoundingClientRect();
    if (!area.width || !area.height || !box.width || !box.height) {
      this.portal.style.display='none'; return;
    }
    if (this.keepVisible) {
      this.keepVisible = false;
      const margin = 16;
      const dx = box.width + 2*margin <= area.width ? (box.left < area.left+margin ? area.left+margin-box.left : box.right > area.right-margin ? area.right-margin-box.right : 0) :
        (box.left > area.right-margin ? area.left+margin-box.left : box.right < area.left+margin ? area.right-margin-box.right : 0);
      const dy = box.height + 2*margin <= area.height ? (box.top < area.top+margin ? area.top+margin-box.top : box.bottom > area.bottom-margin ? area.bottom-margin-box.bottom : 0) :
        (box.top > area.bottom-margin ? area.top+margin-box.top : box.bottom < area.top+margin ? area.bottom-margin-box.bottom : 0);
      if (dx || dy) { this.mindMap.view.translateX(dx); this.mindMap.view.translateY(dy); this.queue(); return; }
    }
    if (box.right < area.left || box.left > area.right || box.bottom < area.top || box.top > area.bottom) { this.portal.style.display='none'; return; }
    this.showBox(box,area);
  }
  showBox(box, area = this.mindMap.el.getBoundingClientRect()) {
    Object.assign(this.portal.style,{display:'block',zIndex:String(this.layer()),left:area.left+'px',top:area.top+'px',width:area.width+'px',height:area.height+'px'});
    Object.assign(this.handleEl.style,{left:(box.left-area.left)+'px',top:(box.top-area.top)+'px',width:box.width+'px',height:box.height+'px'});
  }
  startDrag(e,x,y,handle) {
    if (e.button!==0 || this.drag || this.mindMap.opt.readonly || !this.liveNode()) return;
    e.preventDefault(); e.stopImmediatePropagation(); this.closeMenu();
    const element=this.imageElement(), rect=element.getBoundingClientRect(), [width,height]=this.node.getImgShowSize();
    if (!(rect.width>0 && rect.height>0 && width>0 && height>0)) return;
    const opt=this.mindMap.opt;
    const minScale=Math.min(1,Math.max((opt.minImgResizeWidth||16)/width,(opt.minImgResizeHeight||16)/height));
    const maxWidth=opt.maxImgResizeWidthInheritTheme?this.mindMap.getThemeConfig('imgMaxWidth'):opt.maxImgResizeWidth;
    const maxHeight=opt.maxImgResizeWidthInheritTheme?this.mindMap.getThemeConfig('imgMaxHeight'):opt.maxImgResizeHeight;
    const maxScale=Math.max(1,Math.min(Number.isFinite(maxWidth)&&maxWidth>0?maxWidth/width:Infinity,Number.isFinite(maxHeight)&&maxHeight>0?maxHeight/height:Infinity,4096/Math.max(width,height)));
    this.drag={node:this.node,element,source:this.source,rect,area:this.mindMap.el.getBoundingClientRect(),width,height,x,y,sx:e.clientX,sy:e.clientY,pointerId:e.pointerId,handle,scale:1,minScale,maxScale,visibility:element.style.visibility};
    this.preview.src=element.getAttribute('href') || element.getAttribute('xlink:href') || this.source;
    this.preview.style.display='block'; element.style.visibility='hidden';
    this.label.style.display='block'; this.label.textContent=Math.round(width)+' × '+Math.round(height);
    try { handle.setPointerCapture(e.pointerId); } catch (_) {}
  }
  dragMove(e) {
    const d=this.drag; if (!d) return;
    const dx=(e.clientX-d.sx)*d.x, dy=(e.clientY-d.sy)*d.y;
    const factor=1+(dx*d.rect.width+dy*d.rect.height)/(d.rect.width**2+d.rect.height**2);
    d.scale=Math.max(d.minScale,Math.min(d.maxScale,factor));
    if (!d.raf) d.raf=requestAnimationFrame(() => { d.raf=null; if (this.drag===d) this.paintDrag(); });
  }
  paintDrag() {
    const d=this.drag; if (!d) return;
    const width=d.rect.width*d.scale,height=d.rect.height*d.scale;
    // The canvas and portal are fixed throughout a drag. Only update the
    // overlay; avoid SVG or page geometry reads on every pointer frame.
    Object.assign(this.handleEl.style,{
      left:((d.x<0?d.rect.right-width:d.rect.left)-d.area.left)+'px',
      top:((d.y<0?d.rect.bottom-height:d.rect.top)-d.area.top)+'px',
      width:width+'px',height:height+'px'
    });
    this.label.textContent=Math.round(d.width*d.scale)+' × '+Math.round(d.height*d.scale);
  }
  endDrag() {
    const d=this.drag; if (!d) return null;
    this.drag=null;
    if (d.raf) cancelAnimationFrame(d.raf);
    d.element.style.visibility=d.visibility;
    this.preview.style.display='none'; this.preview.removeAttribute('src'); this.label.style.display='none';
    try { if(d.handle.hasPointerCapture(d.pointerId)) d.handle.releasePointerCapture(d.pointerId); } catch (_) {}
    this.queue(); return d;
  }
  cancelDrag() { this.endDrag(); }
  finishDrag() {
    const d=this.endDrag();
    if (!d || !this.liveNode() || d.node!==this.node || this.source!==d.source || this.mindMap.opt.readonly) return;
    const width=Math.round(d.width*d.scale*100)/100,height=Math.round(d.height*d.scale*100)/100;
    if (Math.abs(width-d.width)<0.5 && Math.abs(height-d.height)<0.5) return;
    const old=this.node.getData('imageSize') || {};
    const originalWidth=old.originalWidth || (!old.custom ? old.width : undefined);
    const originalHeight=old.originalHeight || (!old.custom ? old.height : undefined);
    this.keepVisible=true;
    this.mindMap.execCommand('SET_NODE_IMAGE',this.node,{url:this.source,title:this.node.getData('imageTitle'),width,height,custom:true,originalWidth,originalHeight,kmindImageResize:true});
  }
  handleShortcut(event) {
    if (!this.node || this.mindMap.opt.readonly || !this.liveNode()) return false;
    if (event.ctrlKey || event.metaKey || event.altKey) return false;
    const key=event.key;
    if (key==='Tab' || key==='Enter') { this.clear(); return false; }
    if (key==='Escape') { this.clear(); event.preventDefault(); event.stopImmediatePropagation(); return true; }
    if ((key==='Delete' || key==='Backspace') && !event.shiftKey) {
      event.preventDefault(); event.stopImmediatePropagation();
      if (!event.repeat) void this.removeImage();
      return true;
    }
    return false;
  }
  async removeImage() {
    if (this.removing || !this.liveNode()) return;
    this.removing=true;
    const node=this.node,src=this.source;
    try {
      const before=this.mindMap.opt.beforeDeleteNodeImg;
      if (typeof before==='function' && await before(node)) return;
      if (!this.disposed && !this.mindMap.opt.readonly && this.liveNode()===node && node.getData('image')===src) {
        this.clear(); this.mindMap.execCommand('SET_NODE_IMAGE',node,{url:null});
      }
    } finally { this.removing=false; }
  }
  openMenu(event) {
    this.closeMenu();
    const menu=this.menu=document.createElement('div');
    menu.className='kmind-image-context-menu';
    menu.style.cssText='position:fixed;padding:4px;background:var(--b3-theme-surface,#fff);color:var(--b3-theme-on-surface,#333);border:1px solid var(--b3-border-color,#ddd);border-radius:6px;box-shadow:0 4px 16px #0002;font:13px sans-serif;min-width:128px;';
    menu.style.zIndex=String(this.layer()+1);
    for (const [label,fn] of [['恢复默认大小',()=>this.resetSize()],['删除图片',()=>this.removeImage()]]) {
      const button=document.createElement('button'); button.type='button'; button.textContent=label;
      button.style.cssText='display:block;width:100%;border:0;background:transparent;color:inherit;text-align:left;padding:8px 10px;cursor:pointer;font:inherit;border-radius:3px;';
      button.onmouseenter=()=>button.style.background='var(--b3-list-hover,#edf0f4)';
      button.onmouseleave=()=>button.style.background='transparent';
      button.addEventListener('click',e=>{e.stopPropagation();this.closeMenu();void fn();});
      menu.appendChild(button);
    }
    for (const name of ['pointerdown','mousedown','contextmenu']) menu.addEventListener(name,e=>e.stopPropagation());
    document.body.appendChild(menu);
    menu.style.left=Math.max(0,Math.min(event.clientX,window.innerWidth-menu.offsetWidth-4))+'px';
    menu.style.top=Math.max(0,Math.min(event.clientY,window.innerHeight-menu.offsetHeight-4))+'px';
  }
  closeMenu() { if (this.menu) {this.menu.remove();this.menu=null;} }
  async resetSize() {
    const node=this.liveNode(); if (!node || this.mindMap.opt.readonly) return;
    const size=node.getData('imageSize')||{}, source=this.source;
    if (!size.custom) return;
    let width=size.originalWidth,height=size.originalHeight;
    if (!(width>0 && height>0)) {
      // Legacy custom sizes did not retain intrinsic dimensions.
      const image=new Image(); image.src=source;
      try { await image.decode(); } catch (_) { return; }
      width=image.naturalWidth;height=image.naturalHeight;
    }
    if (this.disposed || this.mindMap.opt.readonly || this.liveNode()!==node || this.source!==source ||
        node.getData('imageSize')!==size || !(width>0 && height>0)) return;
    this.keepVisible=true;
    this.mindMap.execCommand('SET_NODE_IMAGE',node,{url:source,title:node.getData('imageTitle'),width,height,custom:false,kmindImageResize:true});
  }
  clear() {
    this.cancelDrag(); this.closeMenu(); this.node=null; this.img=null; this.source=null; this.keepVisible=false;
    if(this.portal) this.portal.style.display='none';
  }
  dispose() {
    if(this.disposed)return;
    this.clear(); this.disposed=true;
    if(this.frame!==null)cancelAnimationFrame(this.frame);
    if(this.observer)this.observer.disconnect();
    for(const [name,fn] of this.listeners)this.mindMap.off(name,fn);
    for(const [target,name,fn,options] of this.domListeners)target.removeEventListener(name,fn,options);
    if(this.portal)this.portal.remove();
  }
  beforePluginRemove(){this.dispose();}
  beforePluginDestroy(){this.dispose();}
}
ImageResize.instanceName='nodeImgAdjust';
module.exports=ImageResize;
