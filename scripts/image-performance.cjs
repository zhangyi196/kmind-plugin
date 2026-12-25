/* KMind image presentation cache. Originals remain exclusively in the document data.
 * This module is embedded into both shipped webpack bundles by embed-image-performance.py.
 */
'use strict';
function createImagePerformance(env) {
  const ORIGINAL = 'data-kmind-original-src';
  const KEY = 'data-kmind-image-key';
  const HIDDEN = 'data-kmind-viewport-visibility';
  const EMPTY = 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/%3E';
  const MANAGED = /^\/assets\/kmind-image-[a-f0-9]{64}-20000101000000-[a-f0-9]{7}\./;
  // A missing synced source is a display state, never a persisted image value.
  const MISSING = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="180" height="100" viewBox="0 0 180 100"><rect width="180" height="100" rx="6" fill="#edf0f3"/><text x="90" y="50" text-anchor="middle" font-size="12" fill="#646d78">图片待同步</text><text x="90" y="68" text-anchor="middle" font-size="10" fill="#646d78">自动重试</text></svg>');
  const managers = new WeakMap(), originalSources = new Map();
  let originalSequence = 0;
  // Keep compressed previews and decoded thumbnail references under distinct budgets.
  // Original assets and browser-internal textures are not included in these estimates.
  const MAX_ITEMS = 320, MAX_BYTES = 24 * 1024 * 1024, MAX_DECODED = 48 * 1024 * 1024;
  const DISK_ITEMS = 320, DISK_BYTES = 32 * 1024 * 1024;
  const VIEW_IDLE = 150, WARM_IDLE = 600, WARM_GAP = 40, WARM_LIMIT = 240, NEAR_LIMIT = 64;
  const LOW = '128';
  const TIERS = [128, 256, 512, 1024, 2048];
  let database, databasePromise, sequence = 0;
  const timeout = (promise, ms, fallback = null) => new Promise(resolve => {
    const timer = env.setTimeout(() => resolve(fallback), ms);
    Promise.resolve(promise).then(value => { env.clearTimeout(timer); resolve(value); }, () => { env.clearTimeout(timer); resolve(fallback); });
  });
  function openDatabase() {
    if (database) return Promise.resolve(database);
    if (databasePromise) return databasePromise;
    try { if (!env.indexedDB) return Promise.resolve(null); } catch (_) { return Promise.resolve(null); }
    databasePromise = timeout(new Promise(resolve => {
      let request;
      try { request = env.indexedDB.open('kmind-image-thumbnails-v1', 2); } catch (_) { resolve(null); return; }
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains('thumbnails')) db.createObjectStore('thumbnails', {keyPath:'key'});
        if (!db.objectStoreNames.contains('thumbnailMeta')) {
          const meta = db.createObjectStore('thumbnailMeta',{keyPath:'key'});
          // Upgrade existing bounded v1 cache once, without changing any original images.
          const cursor = request.transaction.objectStore('thumbnails').openCursor();
          cursor.onsuccess = () => {
            const item=cursor.result;
            if (item) { const value=item.value; meta.put({key:value.key,at:value.at,bytes:value.url.length*2}); item.continue(); }
          };
        }
      };
      request.onsuccess = () => { database = request.result; database.onversionchange = () => { database.close(); database = null; databasePromise = null; }; resolve(database); };
      request.onerror = request.onblocked = () => resolve(null);
    }), 1500);
    return databasePromise;
  }
  async function diskRead(key) {
    if (!key) return null;
    const db = await openDatabase();
    if (!db || !key) return null;
    return timeout(new Promise(resolve => {
      try {
        const request = db.transaction('thumbnails', 'readonly').objectStore('thumbnails').get(key);
        request.onsuccess = () => resolve(request.result && request.result.url || null);
        request.onerror = () => resolve(null);
      } catch (_) { resolve(null); }
    }), 1000);
  }
  async function diskWrite(key, url) {
    if (!key || url.length > 2 * 1024 * 1024) return;
    const db = await openDatabase();
    if (!db) return;
    await timeout(new Promise(resolve => {
      try {
        const transaction = db.transaction(['thumbnails','thumbnailMeta'], 'readwrite');
        transaction.oncomplete = transaction.onerror = transaction.onabort = resolve;
        const store = transaction.objectStore('thumbnails');
        const meta=transaction.objectStore('thumbnailMeta'), at=Date.now();
        store.put({key,url,at}); meta.put({key,at,bytes:url.length*2});
        // Only read tiny metadata records; never copy all thumbnail strings for eviction.
        const all = meta.getAll();
        all.onsuccess = () => {
          const records = all.result.sort((a, b) => b.at - a.at);
          let bytes = 0;
          records.forEach((record, index) => {
            bytes += record.bytes;
            if (index >= DISK_ITEMS || bytes > DISK_BYTES) {store.delete(record.key);meta.delete(record.key);}
          });
        };
      } catch (_) { resolve(); }
    }), 1500);
  }
  function rasterSource(src) {
    return typeof src === 'string' && src.length > 0 &&
      !/\.(?:gif|svg|apng|avif)(?:[?#]|$)/i.test(src) &&
      !/^data:image\/(?:gif|svg\+xml|avif)/i.test(src) &&
      (!/^[a-z][a-z0-9+.-]*:/i.test(src) || /^(?:https?:|blob:|data:image\/)/i.test(src));
  }
  function animated(bytes, type) {
    const ascii = (at, count) => String.fromCharCode(...bytes.subarray(at, at + count));
    if (/gif|svg|avif/i.test(type) || ascii(0, 3) === 'GIF') return true;
    if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      for (let at = 12; at + 8 <= bytes.length;) {
        const chunk = ascii(at, 4), size = view.getUint32(at + 4, true);
        if (chunk === 'ANIM' || chunk === 'ANMF') return true;
        at += 8 + size + size % 2;
      }
    }
    if (bytes[0] === 137 && ascii(1, 3) === 'PNG') {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      for (let at = 8; at + 8 <= bytes.length;) {
        if (ascii(at + 4, 4) === 'acTL') return true;
        at += 12 + view.getUint32(at, false);
      }
    }
    return false;
  }
  async function fingerprint(bytes, size) {
    if (!env.crypto || !env.crypto.subtle) return null;
    try {
      const hash = new Uint8Array(await env.crypto.subtle.digest('SHA-256', bytes));
      return Array.from(hash, value => value.toString(16).padStart(2, '0')).join('') + ':' + size.join('x');
    } catch (_) { return null; }
  }
  function decode(blob) {
    if (env.createImageBitmap) return env.createImageBitmap(blob);
    return new Promise((resolve, reject) => {
      const url = env.URL.createObjectURL(blob), image = new env.Image();
      const timer = env.setTimeout(() => done(new Error('Image decode timed out')), 15000);
      function done(error) {
        env.clearTimeout(timer); image.onload = image.onerror = null; env.URL.revokeObjectURL(url);
        error ? reject(error) : resolve(image);
      }
      image.onload = () => done(); image.onerror = () => done(new Error('Image decode failed')); image.src = url;
    });
  }
  async function preload(url) {
    if (!env.Image) return;
    const image=new env.Image(); image.src=url;
    if (image.decode && !await timeout(image.decode().then(()=>true),15000,false)) throw new Error('Image preview decode failed');
    return image;
  }
  class Manager {
    constructor(map) {
      this.map = map; this.entries = new Map(); this.queue = []; this.active = 0;
      this.controllers = new Set(); this.pendingDom = new Map(); this.frame = null; this.disposed = false;
      this.records = new Map(); this.latestNative = new WeakMap(); this.groups = new Map(); this.sourceTokens = new Set(); this.viewportFrame = null; this.geometryDirty = false;
      this.sourceKeys=new Map();this.sourceKeySequence=0;
      this.lastViewChange = 0; this.resumeTimer = null; this.retryTimer = null; this.viewIdleTimer = null;
      this.warmTimer = null; this.warming = false; this.collecting = false;
      this.lastCamera = null; this.velocity = {x:0,y:0};
      this.viewportEnabled = map.opt.imageViewportOptimization !== false;
      this.onRender = () => { this.cancelWarmTimer(); this.queueViewport(true); };
      this.onView = () => {
        this.lastViewChange = Date.now(); this.queueViewport(false);
        this.cancelWarmTimer();
        if (this.viewIdleTimer !== null) env.clearTimeout(this.viewIdleTimer);
        this.viewIdleTimer = env.setTimeout(() => { this.viewIdleTimer = null; this.queueViewport(false); this.pump(); this.scheduleWarm(); }, VIEW_IDLE + 10);
      };
      this.onActive = () => this.queueViewport(false);
      map.on('node_tree_render_end', this.onRender); map.on('view_data_change', this.onView); map.on('node_active', this.onActive);
      this.onVisibility = () => { if (!env.document.hidden) this.queueViewport(true); };
      if (env.addEventListener) env.addEventListener('resize', this.onRender);
      if (env.document && env.document.addEventListener) env.document.addEventListener('visibilitychange', this.onVisibility);
      if (env.ResizeObserver && map.el.nodeType) { this.resizeObserver = new env.ResizeObserver(this.onRender); this.resizeObserver.observe(map.el); }
      this.stats = { requests: 0, decoded: 0, memoryHits: 0, diskHits: 0, thumbnails: 0, fallbacks: 0, flushes: 0, maxConcurrent: 0, viewportRefreshes: 0, visibleImages: 0, deferredImages: 0, cancelledQueued: 0, cancelledActive: 0, asyncEncodes: 0,
        immediateHits: 0, motionRequests: 0, prefetchImages: 0, warmedImages: 0, warmRequests: 0,
        cacheEntries: 0, cacheBytes: 0, retainedDecodedBytes: 0, peakCacheBytes: 0, peakRetainedDecodedBytes: 0 };
      this.failedImages = new WeakMap();
      this.onImageError = event => {
        const image = event.target;
        if (!image || !image.getAttribute) return;
        const marker = image.getAttribute(ORIGINAL);
        const original = originalSources.get(marker) || marker;
        if (!original) return;
        const attribute = image.localName === 'image' ? 'href' : 'src';
        if(MANAGED.test(original)){
          image.setAttribute(attribute,MISSING);
          this.records.forEach(record=>{if(record.src===original&&record.targets.includes(image)){record.displayed=false;record.currentKey=null;record.retryAt=Date.now()+6000;this.retryMissing();}});
          for(const [key] of this.entries)if(key.startsWith(original+'\n'))this.entries.delete(key);
          return;
        }
        const failures = this.failedImages.get(image) || 0;
        if (!failures && image.getAttribute(attribute) !== original) {
          this.failedImages.set(image, 1); image.setAttribute(attribute, original);
        } else if (failures < 2 && image.localName === 'image' && this.map.opt.defaultNodeImage) {
          this.failedImages.set(image, 2); image.setAttribute(attribute, this.map.opt.defaultNodeImage);
        }
      };
      map.el.addEventListener('error', this.onImageError, true);
      this.onDestroy = () => this.dispose();
      this.onCommand = (command, node, params) => {
        if (command !== 'SET_NODE_IMAGE') return;
        // Size-only commits never invalidate decoded content. Explicit replacement
        // of an external, mutable URL does; content-addressed resources are immutable.
        if (!params || !params.kmindImageResize && typeof params.url === 'string' && params.url && !MANAGED.test(params.url) && !params.url.startsWith('data:image/')) {
          const src = params && params.url;
          for (const [key,entry] of this.entries) {
            const original=entry.source||key;
            if ((!src && !original.startsWith('data:image/') && !MANAGED.test(original)) || (src && original===src)) this.entries.delete(key);
          }
          if (src) this.records.forEach(record => {
            if (record.src === src && (!node || record.node === node)) { record.currentKey=null; record.pending=null; record.warmDone=false; }
          });
        }
        this.queueViewport(true);
      };
      map.on('beforeDestroy', this.onDestroy); map.on('afterExecCommand', this.onCommand);
    }
    originalMarker(src) {
      if (src.length < 4096) return src;
      const marker='kmind-original:'+String(++originalSequence);
      originalSources.set(marker,src);this.sourceTokens.add(marker);return marker;
    }
    releaseMarker(marker) {
      if(this.sourceTokens.delete(marker))originalSources.delete(marker);
    }
    queueViewport(measure) {
      if (this.disposed || !this.records.size) return;
      this.geometryDirty = this.geometryDirty || measure;
      if (this.viewportFrame !== null) return;
      this.viewportFrame = (env.requestAnimationFrame || (fn => env.setTimeout(fn, 16)))(() => {
        this.viewportFrame = null;
        this.refreshViewport(this.geometryDirty); this.geometryDirty = false;
      });
    }
    retryMissing() {
      if(this.disposed||this.retryTimer!==null)return;
      this.retryTimer=env.setTimeout(()=>{
        this.retryTimer=null;
        if(this.disposed)return;
        this.queueViewport(false);
        if([...this.records.values()].some(r=>r.visible&&r.retryAt>Date.now()))this.retryMissing();
      },6200);
    }
    track(record) {
      record.visible = false; record.pending = null; record.displayed = !!record.currentKey; record.targets = []; record.warmDone=false;
      record.cachePrefix=this.sourcePrefix(record.src);
      record.heavyInline=record.src.startsWith('data:image/') && record.src.length>512*1024;
      this.records.set(record.id, record); this.queueViewport(true);
    }
    refreshViewport(measure) {
      if (this.disposed || !this.map.el.isConnected) return;
      const area = this.map.el.getBoundingClientRect();
      if (area.width <= 0 || area.height <= 0) return;
      const transform = this.map.draw.transform();
      const sx = transform.scaleX || 1, sy = transform.scaleY || 1;
      const tx = transform.translateX || 0, ty = transform.translateY || 0;
      const margin = 320, now = Date.now(), moving = now-this.lastViewChange < VIEW_IDLE;
      const camera=this.lastCamera, dt=camera?Math.max(8,now-camera.at):16;
      const translating=moving && camera && Math.abs(sx-camera.sx)<0.0001 && Math.abs(sy-camera.sy)<0.0001;
      if (translating) {
        // Content moves right when the next viewport enters from the left.
        this.velocity.x=0.4*this.velocity.x+0.6*(tx-camera.tx)/dt;
        this.velocity.y=0.4*this.velocity.y+0.6*(ty-camera.ty)/dt;
      } else this.velocity={x:0,y:0};
      this.lastCamera={sx,sy,tx,ty,at:now};
      const aheadX=Math.max(-area.width,Math.min(area.width,this.velocity.x*350));
      const aheadY=Math.max(-area.height,Math.min(area.height,this.velocity.y*350));
      const intersects = (bounds, px=margin, py=px, extraX=0, extraY=0) => bounds &&
        bounds.left*sx+tx+bounds.width*sx >= -px-Math.max(0,extraX) &&
        bounds.top*sy+ty+bounds.height*sy >= -py-Math.max(0,extraY) &&
        bounds.left*sx+tx <= area.width+px+Math.max(0,-extraX) &&
        bounds.top*sy+ty <= area.height+py+Math.max(0,-extraY);
      const distance = (bounds, ax=0, ay=0) => {
        if (!bounds) return Infinity;
        const left=bounds.left*sx+tx+ax, top=bounds.top*sy+ty+ay;
        return Math.max(0,-left-bounds.width*sx,left-area.width)/area.width+
          Math.max(0,-top-bounds.height*sy,top-area.height)/area.height;
      };
      const pinned = node => !!(node.isDrag || node.getData && node.getData('isActive'));
      const lookup = new Map(), live = new Set();
      if (measure && this.map.renderer && this.map.renderer.renderTree) {
        const visit = data => {
          if (!data) return;
          if (Array.isArray(data)) { data.forEach(visit); return; }
          if (data.data && data.data.uid) live.add(data.data.uid);
          (data.children || []).forEach(visit);
        };
        visit(this.map.renderer.renderTree);
      }
      if (measure) {
        const owners = new Set(Array.from(this.records.values(), record => record.node));
        owners.forEach(node => {
          const group = node.group && node.group.node;
          if (group) this.groups.set(group, node);
          const content = node._textData && node._textData.node && node._textData.node.node || group;
          if (!content) return;
          content.querySelectorAll('img[' + KEY + ']').forEach(image => {
            const id = image.getAttribute(KEY);
            if (!lookup.has(id)) lookup.set(id, []);
            lookup.get(id).push(image);
          });
        });
      }
      let visible = 0, deferred = 0, prefetch = 0;
      const nearby=[];
      this.records.forEach((record, id) => {
        const group = record.node.group && record.node.group.node;
        if (measure) {
          record.targets = record.svg ? [record.svg.node] : lookup.get(id) || [];
          const uid = record.node.uid || record.node.getData && record.node.getData('uid');
          const staleData = live.size && uid && !live.has(uid);
          const staleContent = record.svg ? record.node._imgData && record.node._imgData.node !== record.svg : !record.targets.length && !!group;
          if (staleData || staleContent) {
            record.visible = false; this.releaseMarker(record.originalMarker); this.records.delete(id); return;
          }
          if (group) record.hadGroup = true;
          const target = record.targets[0];
          if (target && target.isConnected) {
            const box = target.getBoundingClientRect();
            record.bounds = { left: (box.left - area.left - tx) / sx, top: (box.top - area.top - ty) / sy, width: box.width / sx, height: box.height / sy };
          }
        }
        const wasAttached=record.attached;
        record.attached=!!(group && group.isConnected && record.targets.some(target=>target.isConnected));
        if (record.attached && !wasAttached) record.warmDone=false;
        record.inViewport=record.attached && (!this.viewportEnabled || record.node.isDrag || !!intersects(record.bounds,0));
        record.distance=distance(record.bounds);
        record.priorityDistance=Math.min(record.distance,distance(record.bounds,aheadX,aheadY));
        // Large legacy Base64 values are expensive to parse/read even before
        // decode. Keep their look-ahead conservative until resource migration.
        const padX=record.heavyInline?margin:area.width,padY=record.heavyInline?margin:area.height;
        const extraX=record.heavyInline?Math.max(-margin,Math.min(margin,aheadX)):aheadX;
        const extraY=record.heavyInline?Math.max(-margin,Math.min(margin,aheadY)):aheadY;
        if (record.attached && !record.inViewport && !record.raw &&
          (intersects(record.bounds,padX,padY,extraX,extraY) ||
            record.displayed && intersects(record.bounds,padX*1.5,padY*1.5))) {
          nearby.push(record);
        }
      });
      // Limit offscreen DOM attachment even at very low zoom. The directional
      // look-ahead wins over the trailing area; retained previews get a small bonus.
      nearby.sort((a,b)=>(a.priorityDistance-(a.displayed?0.15:0))-(b.priorityDistance-(b.displayed?0.15:0)));
      const admitted=new Set(nearby.slice(0,NEAR_LIMIT));
      this.collecting=true;
      try {this.records.forEach((record,id) => {
        const show=record.inViewport || admitted.has(record);
        if (!show) {
          if (record.visible || record.displayed) record.targets.forEach(target=>target.setAttribute(record.svg?'href':'src',EMPTY));
          record.visible=false; record.displayed=false; record.currentKey=null;
          record.wantedKey=null; record.pending=null; deferred++; return;
        }
        visible++; if (!record.inViewport) prefetch++;
        record.visible=true;
        const width=record.bounds && record.bounds.width || record.width;
        const height=record.bounds && record.bounds.height || record.height;
        const size=record.raw?['original']:this.size(width,height,sx,sy);
        const desired=size.join('x');
        record.wantedKey=record.inViewport?desired:LOW;
        // A ready cache hit is applied inside this viewport animation frame,
        // regardless of camera motion (no 150ms wait and no async queue roundtrip).
        if (!record.displayed && !record.raw) {
          const ready=this.findReady(record,moving || !record.inViewport?LOW:desired);
          if (ready) {
            this.touch(ready.key,ready.entry);
            this.applyPreview(record,ready.entry.url,ready.tier);
            this.stats.immediateHits++;
          }
        }
        if (record.retryAt && now<record.retryAt) return;
        // Existing previews remain stable during motion. Fetch only the cheap
        // first preview for newly entering images. HQ upgrades wait for idle.
        const wantHQ=record.inViewport && !moving;
        const key=record.raw?'original':wantHQ?desired:LOW;
        if (record.displayed && (!wantHQ || record.currentKey===key)) {
          if (record.pending && record.pending.key!==record.wantedKey && record.pending.key!==LOW) record.pending=null;
          return;
        }
        if (record.pending) {
          if (record.pending.key===key || !record.displayed && record.pending.key===LOW) return;
          record.pending=null;
        }
        // Restore the exact desired tier from memory if idle, without decoding again.
        const exact=record.raw?null:this.readyEntry(record.src,key,record.cachePrefix);
        if (exact) {
          this.touch(record.cachePrefix+'\n'+key,exact);
          this.applyPreview(record,exact.url,key);
          this.stats.immediateHits++;
          return;
        }
        const pending={key,first:!record.displayed}; record.pending=pending;
        const valid=()=>!this.disposed && record.visible && record.pending===pending &&
          this.records.get(id)===record && this.isAttached(record);
        const job=record.raw?Promise.resolve(record.src):
          this.request(record.src,width,height,valid,[key==='original'?key:Number(key)],
            ()=>valid()?(record.inViewport?(pinned(record.node)?5:4):Math.max(1,3-record.priorityDistance)):0,
            !wantHQ || pending.first && key===LOW);
        const entry=this.entries.get(record.cachePrefix+'\n'+key);
        job.then(url=>{
          if (!valid() || !url) {
            if (record.pending===pending) record.pending=null;
            if (record.visible && !this.disposed) this.queueViewport(false);
            return;
          }
          this.schedule(id,url,value=>{
            if (!valid()) {
              if (record.pending===pending) record.pending=null;
              if (record.visible && !this.disposed) this.queueViewport(false);
              return;
            }
            record.pending=null;
            if (value===MISSING || entry && entry.failed) {
              record.retryAt=Date.now()+6000; this.retryMissing();
              if (record.displayed) return;
            } else {record.retryAt=0;}
            // Never replace a working preview mid-motion with a different HQ tier.
            if (!record.displayed || record.inViewport && key===record.wantedKey && Date.now()-this.lastViewChange>=VIEW_IDLE) {
              this.applyPreview(record,value,entry && entry.failed?null:key);
            }
            if (record.visible && !record.retryAt && record.inViewport &&
                record.currentKey!==record.wantedKey && Date.now()-this.lastViewChange>=VIEW_IDLE) this.queueViewport(false);
          });
        });
      });} finally {this.collecting=false;}
      // Visibility preserves SVG bounds, unlike display:none or removing node groups.
      // Thus centering, search, selection, multi-root layout and export geometry still work.
      this.groups.forEach((node, group) => {
        const uid = node.uid || node.getData && node.getData('uid');
        if (node.group && node.group.node !== group || !node.group || measure && live.size && uid && !live.has(uid)) {
          if (group.hasAttribute(HIDDEN)) { group.style.visibility = group.getAttribute(HIDDEN); group.removeAttribute(HIDDEN); }
          this.groups.delete(group); return;
        }
        const show = !this.viewportEnabled || this.records.size < 16 || pinned(node) || intersects({left:node.left,top:node.top,width:node.width,height:node.height});
        if (show) {
          if (group.hasAttribute(HIDDEN)) { group.style.visibility = group.getAttribute(HIDDEN); group.removeAttribute(HIDDEN); }
        } else if (!group.hasAttribute(HIDDEN)) {
          group.setAttribute(HIDDEN, group.style.visibility || ''); group.style.visibility = 'hidden';
        }
      });
      this.stats.viewportRefreshes++; this.stats.visibleImages = visible; this.stats.deferredImages = deferred;
      this.stats.prefetchImages=prefetch;
      if (measure) this.trim();
      this.pump();
      if (!moving) this.scheduleWarm();
    }
    isAttached(record) {
      const group=record.node.group && record.node.group.node;
      return !!(group && group.isConnected && record.targets.some(target=>target.isConnected));
    }
    fresh(src,entry) {
      const lifetime=entry && entry.failed?5000:(MANAGED.test(src)||src.startsWith('data:image/')?Infinity:60000);
      return !!entry && (!entry.settled || Date.now()-entry.at<lifetime);
    }
    sourcePrefix(src) {
      // A large embedded data URL is already owned by the document. Don't
      // concatenate/hash megabytes of Base64 for every tier lookup on a frame.
      if (src.length<4096) return src;
      // A sampled lookup avoids forcing the JS Map to hash the full source
      // string on node creation. Exact equality within a bucket is mandatory:
      // unlike the content-addressed asset hash, a sample is NOT an identity.
      const sample=src.length+':'+src.slice(0,48)+':'+src.slice(Math.floor(src.length/3),Math.floor(src.length/3)+32)+':'+
        src.slice(Math.floor(src.length*2/3),Math.floor(src.length*2/3)+32)+':'+src.slice(-80);
      let bucket=this.sourceKeys.get(sample);
      if (!bucket) {bucket=[];this.sourceKeys.set(sample,bucket);}
      let identity=bucket.find(item=>item.src===src);
      if (!identity) {identity={src,prefix:'kmind-cache:'+String(++this.sourceKeySequence)};bucket.push(identity);}
      return identity.prefix;
    }
    pruneSourceKeys() {
      if (!this.sourceKeys.size) return;
      const live=new Set();
      this.records.forEach(record=>live.add(record.cachePrefix));
      for (const [key,entry] of this.entries) {
        // Once the last owning node is removed, do not indefinitely retain
        // its potentially multi-megabyte inline source just for a thumbnail.
        if (entry.settled && entry.source && entry.source.length>=4096 && !live.has(entry.prefix)) this.entries.delete(key);
      }
      this.entries.forEach(entry=>{if(entry.prefix)live.add(entry.prefix);});
      for (const [sample,bucket] of this.sourceKeys) {
        const retained=bucket.filter(item=>live.has(item.prefix));
        if (retained.length) this.sourceKeys.set(sample,retained);
        else this.sourceKeys.delete(sample);
      }
    }
    readyEntry(src,tier,prefix=this.sourcePrefix(src)) {
      const entry=this.entries.get(prefix+'\n'+tier);
      return entry && entry.url && !entry.failed && this.fresh(src,entry)?entry:null;
    }
    findReady(record,desired) {
      // Closest sufficient quality first; otherwise use the best lower tier.
      const tiers=[...TIERS.map(String),'original'];
      const position=Math.max(0,tiers.indexOf(desired));
      for (const tier of [...tiers.slice(position),...tiers.slice(0,position).reverse()]) {
        const prefix=record.cachePrefix||this.sourcePrefix(record.src);
        const entry=this.readyEntry(record.src,tier,prefix);
        if (entry) return {key:prefix+'\n'+tier,tier,entry};
      }
      return null;
    }
    touch(key,entry) {
      if (this.entries.get(key)===entry) {this.entries.delete(key);this.entries.set(key,entry);}
      this.stats.memoryHits++;
    }
    applyPreview(record,url,key) {
      const attr=record.svg?'href':'src';
      record.targets.forEach(target=>{if(target.getAttribute(attr)!==url)target.setAttribute(attr,url);});
      record.displayed=url!==MISSING;record.currentKey=record.displayed?key:null;
    }
    cancelWarmTimer() {
      if (this.warmTimer!==null) {env.clearTimeout(this.warmTimer);this.warmTimer=null;}
    }
    scheduleWarm(delay=WARM_IDLE) {
      if (this.disposed || !this.viewportEnabled || this.map.opt.imageIdlePrewarm===false ||
          this.warming || this.warmTimer!==null || !this.records.size ||
          Date.now()-this.lastViewChange<VIEW_IDLE || env.document && env.document.hidden) return;
      // Once every candidate has been tried, do not keep an empty timer running.
      if (![...this.records.values()].some(r=>r.attached && !r.visible && !r.raw && !r.heavyInline && !r.warmDone)) return;
      this.warmTimer=env.setTimeout(()=>{this.warmTimer=null;this.warmNext();},delay);
    }
    warmNext() {
      if (this.disposed || !this.map.el.isConnected || env.document && env.document.hidden ||
          Date.now()-this.lastViewChange<VIEW_IDLE) return;
      const area=this.map.el.getBoundingClientRect();
      if (area.width<=0 || area.height<=0) return;
      if (this.active || this.queue.length || this.pendingDom.size || this.viewportFrame!==null) {
        this.scheduleWarm(100);return;
      }
      let candidate=null,tried=0;
      this.records.forEach(record=>{
        if (!record.attached || !this.isAttached(record) || record.raw || record.heavyInline) return;
        if (record.warmDone) {tried++;return;}
        if (record.visible) return;
        if (this.readyEntry(record.src,LOW,record.cachePrefix) || this.readyEntry(record.src,'256',record.cachePrefix)) {record.warmDone=true;tried++;return;}
        if (!candidate || record.distance<candidate.distance) candidate=record;
      });
      if (!candidate || tried>=WARM_LIMIT) return;
      const record=candidate;record.warmDone=true;this.warming=true;this.stats.warmRequests++;
      // Only one speculative job at a time. It fills memory, never inserts
      // an offscreen DOM image, and visible work can use the other decode slot.
      this.request(record.src,record.width,record.height,
        ()=>!this.disposed && this.records.get(record.id)===record && this.isAttached(record),
        [Number(LOW)],()=>0,false).then(url=>{
          if (url && url!==MISSING && this.readyEntry(record.src,LOW,record.cachePrefix)) this.stats.warmedImages++;
        else if (!url && !this.isAttached(record)) record.warmDone=false;
      }).finally(()=>{
        this.warming=false;
        this.scheduleWarm(WARM_GAP);
      });
    }
    size(width, height, scaleX = 1, scaleY = scaleX) {
      const ratio = Math.max(1, env.devicePixelRatio || 1);
      const physical = Math.max(width * Math.abs(scaleX), height * Math.abs(scaleY)) * ratio;
      return [TIERS.find(tier => tier >= physical) || 'original'];
    }
    request(src, width, height, needed, size = this.size(width, height), priority = () => 0, allowMotion = false) {
      const prefix=this.sourcePrefix(src), key=prefix+'\n'+size.join('x');
      const cached = this.entries.get(key);
      if (this.fresh(src,cached)) {
        if (!needed) cached.needed = null;
        else if (cached.needed) cached.needed.add(needed);
        if (cached.priorities) cached.priorities.add(priority);
        cached.allowMotion=cached.allowMotion||allowMotion;
        this.touch(key,cached); if (!this.collecting) this.pump(); return cached.promise;
      }
      let resolve;
      const promise = new Promise(done => { resolve = done; });
      const entry = { promise, at: Date.now(), resolve, source:src,prefix,bytes: 0, decodedBytes:0, settled:false, failed: false, allowMotion, needed: needed ? new Set([needed]) : null, priorities: new Set([priority]) };
      this.entries.set(key, entry);
      this.queue.push({ key, src, size, entry }); if (!this.collecting) this.pump();
      return promise;
    }
    pump() {
      if (this.disposed || this.collecting) return;
      const moving=Date.now()-this.lastViewChange<VIEW_IDLE;
      while (this.active<2 && this.queue.length) {
        // Cancel stale work before choosing the highest live viewport priority.
        let best=-1,bestPriority=-Infinity;
        for (let i=this.queue.length-1;i>=0;i--) {
          const task=this.queue[i],entry=task.entry;
          if (entry.needed && ![...entry.needed].some(check=>check())) {
            this.queue.splice(i,1);
            if (this.entries.get(task.key)===entry) this.entries.delete(task.key);
            this.stats.cancelledQueued++;entry.resolve(null);
            if (best>i) best--;
            continue;
          }
          if (moving && !entry.allowMotion) continue;
          const priority=Math.max(0,...Array.from(entry.priorities||[],fn=>fn()));
          if (priority>=bestPriority) {best=i;bestPriority=priority;}
        }
        if (best<0) {
          if (this.queue.length && moving && this.resumeTimer===null)
            this.resumeTimer=env.setTimeout(()=>{this.resumeTimer=null;this.pump();},VIEW_IDLE+10);
          break;
        }
        const task=this.queue.splice(best,1)[0],entry=task.entry;
        this.active++; if (moving) this.stats.motionRequests++;
        this.stats.maxConcurrent=Math.max(this.stats.maxConcurrent,this.active);
        this.build(task).then(async result=>{
          if (this.disposed) return null;
          if (result && !entry.preloaded) entry.keeper=await preload(result);
          return result;
        }).then(result=>{
          entry.needed=null;entry.priorities=null;entry.settled=true;entry.at=Date.now();
          if (!result) {
            if (this.entries.get(task.key)===entry) this.entries.delete(task.key);
            this.stats.cancelledActive++;entry.resolve(null);return;
          }
          entry.url=result;entry.bytes=result.length*2;
          // Retain references to decoded thumbnail Images (best-effort browser
          // decode cache). Don't pin animations or very large original surfaces.
          const decoded=entry.keeper?(entry.keeper.naturalWidth||0)*(entry.keeper.naturalHeight||0)*4:0;
          if (!decoded || entry.animated || result===task.src && decoded>1024*1024 || decoded>MAX_DECODED) entry.keeper=null;
          entry.decodedBytes=entry.keeper?decoded:0;
          entry.resolve(result);
        },()=>{
          entry.needed=null;entry.priorities=null;entry.settled=true;entry.failed=true;entry.at=Date.now();entry.keeper=null;
          this.stats.fallbacks++;entry.resolve(MANAGED.test(task.src)?MISSING:task.src);
        }).finally(()=>{this.active--;this.trim();this.pump();this.scheduleWarm();});
      }
    }
    async build(task) {
      const controller = new env.AbortController(); this.controllers.add(controller);
      const timer = env.setTimeout(() => controller.abort(), 20000);
      let bitmap;
      const needed = () => !task.entry.needed || [...task.entry.needed].some(check => check());
      try {
        const managed=/^\/assets\/kmind-image-([a-f0-9]{64})-20000101000000-[a-f0-9]{7}\./.exec(task.src);
        if (managed) {
          // Generated asset names contain the verified original content hash.
          // Read an already-generated preview directly, without refetching the
          // high-resolution original. Bound the initial disk wait.
          const ready=await timeout(diskRead(managed[1]+':'+task.size.join('x')),160);
          if (!needed()) return null;
          if (ready && /^data:image\/(?:webp|png|jpeg);base64,/.test(ready)) {
            try {task.entry.keeper=await preload(ready);task.entry.preloaded=true;this.stats.diskHits++;return ready;}
            catch (_) { /* regenerate corrupt cache */ }
          }
        }
        this.stats.requests++;
        const response = await env.fetch(task.src, { signal: controller.signal, cache: 'no-cache', credentials: 'same-origin' });
        if (!response.ok) throw new Error('Image request failed');
        const blob = await response.blob();
        if (this.disposed) return null;
        if (!needed()) return null;
        const bytes = new Uint8Array(await blob.arrayBuffer());
        if (animated(bytes, blob.type)) {task.entry.animated=true;return task.src;}
        const hash = await fingerprint(bytes, task.size);
        const saved = await diskRead(hash);
        if (saved && /^data:image\/(?:webp|png|jpeg);base64,/.test(saved)) {
          try { task.entry.keeper=await preload(saved); task.entry.preloaded=true; this.stats.diskHits++; return saved; }
          catch (_) { /* corrupt generated cache: regenerate from the original */ }
        }
        if (this.disposed) return null;
        if (!needed()) return null;
        bitmap = await decode(blob); this.stats.decoded++;
        if (this.disposed) return null;
        if (!needed()) return null;
        const width = bitmap.width || bitmap.naturalWidth, height = bitmap.height || bitmap.naturalHeight;
        const scale = task.size[0] === 'original' ? 1 : Math.min(1, task.size[0] / Math.max(width, height));
        if (!Number.isFinite(scale) || scale >= 1) return task.src;
        const targetWidth=Math.max(1,Math.round(width*scale)), targetHeight=Math.max(1,Math.round(height*scale));
        const paint = canvas => {
          const context=canvas.getContext('2d');
          if (!context) throw new Error('Canvas unavailable');
          context.imageSmoothingEnabled=true; context.imageSmoothingQuality='high';
          context.drawImage(bitmap,0,0,targetWidth,targetHeight);
        };
        let url;
        if (env.OffscreenCanvas && env.FileReader) {
          let canvas;
          try {
            canvas=new env.OffscreenCanvas(targetWidth,targetHeight); paint(canvas);
            // Encoding WebP at the high tiers can be expensive. Use the browser's
            // asynchronous encoder instead of blocking pointer/keyboard events.
            const encoded=await canvas.convertToBlob({type:'image/webp',quality:0.95});
            if (!needed()) return null;
            url=await new Promise((resolve,reject)=>{
              const reader=new env.FileReader();
              reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(reader.error);
              reader.readAsDataURL(encoded);
            });
            this.stats.asyncEncodes++;
          } catch (_) { /* older embedded browsers use the DOM canvas fallback */ }
          finally {if(canvas){canvas.width=canvas.height=0;}}
        }
        if (!url) {
          if (!needed()) return null;
          const canvas=env.document.createElement('canvas');
          canvas.width=targetWidth; canvas.height=targetHeight;
          try {paint(canvas);url=canvas.toDataURL('image/webp',0.95);}
          finally {canvas.width=canvas.height=0;}
        }
        if (!url.startsWith('data:image/')) throw new Error('Thumbnail encode failed');
        this.stats.thumbnails++;
        // Persistence never blocks image display or editing.
        void diskWrite(hash, url);
        return url;
      } finally {
        if (bitmap && bitmap.close) bitmap.close();
        env.clearTimeout(timer); this.controllers.delete(controller);
      }
    }
    trim() {
      this.pruneSourceKeys();
      let bytes=0,decoded=0;
      this.entries.forEach((entry,key)=>{bytes+=(entry.bytes||0)+key.length*2;decoded+=entry.decodedBytes||0;});
      const priority=new Map();
      this.records.forEach(record=>{
        if (!record.visible) return;
        const weight=record.inViewport?3:2;
        for (const tier of [record.currentKey,record.wantedKey,LOW]) if (tier) {
          const key=record.cachePrefix+'\n'+tier;
          priority.set(key,Math.max(priority.get(key)||0,weight));
        }
      });
      // LRU within each priority level: keep low-tier previews ahead of unused
      // distant high-resolution variants. Drop decoded refs before encoded data.
      const weight=key=>priority.get(key)|| (key.endsWith('\n'+LOW)?1:0);
      const ordered=[...this.entries].sort((a,b)=>weight(a[0])-weight(b[0]));
      for (const [,entry] of ordered) {
        if (decoded<=MAX_DECODED) break;
        if (entry.decodedBytes) {
          decoded-=entry.decodedBytes;entry.decodedBytes=0;entry.keeper=null;
        }
      }
      for (const [key,entry] of ordered) {
        if (this.entries.size<=MAX_ITEMS && bytes<=MAX_BYTES) break;
        if (!entry.settled && !entry.bytes) continue;
        this.entries.delete(key);bytes-=(entry.bytes||0)+key.length*2;decoded-=entry.decodedBytes||0;
        entry.decodedBytes=0;entry.keeper=null;
      }
      this.pruneSourceKeys();
      this.stats.cacheEntries=this.entries.size;this.stats.cacheBytes=bytes;this.stats.retainedDecodedBytes=decoded;
      this.stats.peakCacheBytes=Math.max(this.stats.peakCacheBytes,bytes);
      this.stats.peakRetainedDecodedBytes=Math.max(this.stats.peakRetainedDecodedBytes,decoded);
    }
    schedule(id, url, apply) {
      if (this.disposed) return;
      this.pendingDom.set(id, { url, apply });
      if (this.frame !== null) return;
      const request = env.requestAnimationFrame || (fn => env.setTimeout(fn, 16));
      this.frame = request(() => {
        this.frame = null;
        if (this.disposed) return;
        this.stats.flushes++;
        const jobs = this.pendingDom; this.pendingDom = new Map();
        jobs.forEach(({ url, apply }, id) => { if (apply) apply(url); });
      });
    }
    dispose() {
      if (this.disposed) return;
      this.disposed = true;
      this.controllers.forEach(controller => controller.abort());
      this.queue.forEach(task => task.entry.resolve(task.src)); this.queue = [];
      this.pendingDom.clear(); this.entries.clear();
      this.stats.cacheEntries=this.stats.cacheBytes=this.stats.retainedDecodedBytes=0;
      this.records.clear(); this.sourceKeys.clear(); this.sourceTokens.forEach(marker=>originalSources.delete(marker));this.sourceTokens.clear();
      this.groups.forEach((node, group) => { if (group.hasAttribute(HIDDEN)) { group.style.visibility = group.getAttribute(HIDDEN); group.removeAttribute(HIDDEN); } }); this.groups.clear();
      if (this.viewportFrame !== null) (env.cancelAnimationFrame || env.clearTimeout)(this.viewportFrame);
      if (this.resumeTimer !== null) env.clearTimeout(this.resumeTimer);
      if (this.viewIdleTimer !== null) env.clearTimeout(this.viewIdleTimer);
      this.cancelWarmTimer();
      if (this.retryTimer !== null) env.clearTimeout(this.retryTimer);
      if (this.resizeObserver) this.resizeObserver.disconnect();
      if (env.removeEventListener) env.removeEventListener('resize', this.onRender);
      if (env.document && env.document.removeEventListener) env.document.removeEventListener('visibilitychange', this.onVisibility);
      this.map.off('node_tree_render_end', this.onRender); this.map.off('view_data_change', this.onView); this.map.off('node_active', this.onActive);
      this.map.el.removeEventListener('error', this.onImageError, true);
      if (this.frame !== null) (env.cancelAnimationFrame || env.clearTimeout)(this.frame);
      this.map.off('beforeDestroy', this.onDestroy); this.map.off('afterExecCommand', this.onCommand);
      managers.delete(this.map);
    }
  }
  function manager(node) {
    const map = node.mindMap || node;
    if (!managers.has(map)) managers.set(map, new Manager(map));
    return managers.get(map);
  }
  function loadSvg(node, svg, src, size) {
    const cache = manager(node), id = String(++sequence);
    const originalMarker=cache.originalMarker(src);svg.attr(ORIGINAL, originalMarker);
    const valid = rasterSource(src) && size.every(value => Number.isFinite(value) && value > 0);
    if (!node.getData) {
      if (!valid) { svg.load(src); return svg; }
      svg.attr('href', EMPTY);
      cache.request(src, size[0], size[1]).then(url => cache.schedule(id, url, value => svg.attr('href', value)));
      return svg;
    }
    const prior = cache.latestNative.get(node);
    const previous = prior && prior.src === src && prior.displayed && prior.svg.node.getAttribute('href');
    svg.attr('href', previous || EMPTY);
    const record = {id,node,svg,src,originalMarker,width:size[0],height:size[1],raw:!valid,
      currentKey: previous ? prior.currentKey : null};
    cache.latestNative.set(node,record);
    cache.track(record);
    return svg;
  }
  function prepareHTML(node, html, maxWidth) {
    if (typeof html !== 'string' || !/<img\b/i.test(html)) return html;
    const template = env.document.createElement('template'); template.innerHTML = html;
    let changed = false;
    template.content.querySelectorAll('img').forEach(image => {
      const src = image.getAttribute('src');
      if (!rasterSource(src) || image.hasAttribute('srcset')) return;
      const dimension = (attribute, style) => {
        const raw = image.getAttribute(attribute) || image.style[style];
        return /^\d+(?:\.\d+)?(?:px)?$/.test(raw || '') ? Number.parseFloat(raw) : 0;
      };
      const width = dimension('width', 'width'), height = dimension('height', 'height');
      // Unknown intrinsic sizes retain the original layout rather than guessing.
      if (!(width > 0 && height > 0)) return;
      const cache = manager(node), id = String(++sequence);
      const originalMarker=cache.originalMarker(src);image.setAttribute(ORIGINAL, originalMarker); image.setAttribute(KEY, id);
      image.setAttribute('src', EMPTY); image.setAttribute('decoding', 'async'); changed = true;
      cache.track({id,node,src,originalMarker,width:Math.min(width, maxWidth || width),height});
    });
    return changed ? template.innerHTML : html;
  }
  function restoreOriginals(root) {
    const element = root.node || root;
    if (!element || !element.querySelectorAll) return;
    element.querySelectorAll('[' + HIDDEN + ']').forEach(group => {
      group.style.visibility = group.getAttribute(HIDDEN); group.removeAttribute(HIDDEN);
    });
    element.querySelectorAll('[' + ORIGINAL + ']').forEach(image => {
      const marker=image.getAttribute(ORIGINAL);const src=originalSources.get(marker)||marker;
      if (image.localName === 'image') {
        image.setAttribute('href', src);
        if (image.hasAttribute('xlink:href')) image.setAttribute('xlink:href', src);
      } else image.setAttribute('src', src);
      image.removeAttribute(ORIGINAL); image.removeAttribute(KEY);
    });
  }
  return { loadSvg, prepareHTML, restoreOriginals, manager, rasterSource, animated };
}
module.exports = createImagePerformance;
