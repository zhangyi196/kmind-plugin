/* KMind image presentation cache. Originals remain exclusively in the document data.
 * This module is embedded into both shipped webpack bundles by embed-image-performance.py.
 */
'use strict';
function createImagePerformance(env) {
  const ORIGINAL = 'data-kmind-original-src';
  const KEY = 'data-kmind-image-key';
  const HIDDEN = 'data-kmind-viewport-visibility';
  const EMPTY = 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/%3E';
  const managers = new WeakMap(), originalSources = new Map();
  let originalSequence = 0;
  const MAX_ITEMS = 128, MAX_BYTES = 16 * 1024 * 1024;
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
      try { request = env.indexedDB.open('kmind-image-thumbnails-v1', 1); } catch (_) { resolve(null); return; }
      request.onupgradeneeded = () => { if (!request.result.objectStoreNames.contains('thumbnails')) request.result.createObjectStore('thumbnails', { keyPath: 'key' }); };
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
        const transaction = db.transaction('thumbnails', 'readwrite');
        transaction.oncomplete = transaction.onerror = transaction.onabort = resolve;
        const store = transaction.objectStore('thumbnails');
        store.put({ key, url, at: Date.now() });
        const all = store.getAll();
        all.onsuccess = () => {
          const records = all.result.sort((a, b) => b.at - a.at);
          let bytes = 0;
          records.forEach((record, index) => {
            bytes += record.url.length * 2;
            if (index >= MAX_ITEMS || bytes > MAX_BYTES) store.delete(record.key);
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
  class Manager {
    constructor(map) {
      this.map = map; this.entries = new Map(); this.queue = []; this.active = 0;
      this.controllers = new Set(); this.pendingDom = new Map(); this.frame = null; this.disposed = false;
      this.records = new Map(); this.groups = new Map(); this.sourceTokens = new Set(); this.viewportFrame = null; this.geometryDirty = false;
      this.lastViewChange = 0; this.resumeTimer = null;
      this.viewportEnabled = map.opt.imageViewportOptimization !== false;
      this.onRender = () => this.queueViewport(true);
      this.onView = () => { this.lastViewChange = Date.now(); this.queueViewport(false); };
      this.onActive = () => this.queueViewport(false);
      map.on('node_tree_render_end', this.onRender); map.on('view_data_change', this.onView); map.on('node_active', this.onActive);
      this.onVisibility = () => { if (!env.document.hidden) this.queueViewport(true); };
      if (env.document && env.document.addEventListener) env.document.addEventListener('visibilitychange', this.onVisibility);
      if (env.ResizeObserver && map.el.nodeType) { this.resizeObserver = new env.ResizeObserver(this.onRender); this.resizeObserver.observe(map.el); }
      this.stats = { requests: 0, decoded: 0, memoryHits: 0, diskHits: 0, thumbnails: 0, fallbacks: 0, flushes: 0, maxConcurrent: 0, viewportRefreshes: 0, visibleImages: 0, deferredImages: 0, cancelledQueued: 0 };
      this.failedImages = new WeakMap();
      this.onImageError = event => {
        const image = event.target;
        if (!image || !image.getAttribute) return;
        const marker = image.getAttribute(ORIGINAL);
        const original = originalSources.get(marker) || marker;
        if (!original) return;
        const attribute = image.localName === 'image' ? 'href' : 'src';
        const failures = this.failedImages.get(image) || 0;
        if (!failures && image.getAttribute(attribute) !== original) {
          this.failedImages.set(image, 1); image.setAttribute(attribute, original);
        } else if (failures < 2 && image.localName === 'image' && this.map.opt.defaultNodeImage) {
          this.failedImages.set(image, 2); image.setAttribute(attribute, this.map.opt.defaultNodeImage);
        }
      };
      map.el.addEventListener('error', this.onImageError, true);
      this.onDestroy = () => this.dispose();
      this.onCommand = command => { if (command === 'SET_NODE_IMAGE') this.entries.clear(); };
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
    track(record) {
      record.visible = false; record.requested = false; record.displayed = false; record.targets = [];
      this.records.set(record.id, record); this.queueViewport(true);
    }
    refreshViewport(measure) {
      if (this.disposed || !this.map.el.isConnected) return;
      const area = this.map.el.getBoundingClientRect();
      if (area.width <= 0 || area.height <= 0) return;
      const transform = this.map.draw.transform();
      const sx = transform.scaleX || 1, sy = transform.scaleY || 1;
      const tx = transform.translateX || 0, ty = transform.translateY || 0;
      const margin = 320;
      const intersects = bounds => bounds && bounds.left * sx + tx + bounds.width * sx >= -margin &&
        bounds.top * sy + ty + bounds.height * sy >= -margin &&
        bounds.left * sx + tx <= area.width + margin && bounds.top * sy + ty <= area.height + margin;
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
      let visible = 0, deferred = 0;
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
        const attached = group && group.isConnected;
        const show = !!attached && (!this.viewportEnabled || record.node.isDrag || intersects(record.bounds));
        if (!show) {
          if (record.visible) record.targets.forEach(target => target.setAttribute(record.svg ? 'href' : 'src', EMPTY));
          record.visible = false; record.displayed = false; deferred++; return;
        }
        visible++;
        const entering = !record.visible; record.visible = true;
        if ((entering || !record.displayed) && !record.requested) {
          record.requested = true;
          const job = record.raw ? Promise.resolve(record.src) : this.request(record.src, record.width, record.height, () => record.visible && this.records.has(id));
          job.then(url => {
            record.requested = false;
            if (!url || !record.visible || !this.records.has(id)) { if (!url && record.visible) this.queueViewport(false); return; }
            this.schedule(id, url, value => {
              if (record.visible && this.records.has(id)) { record.targets.forEach(target => target.setAttribute(record.svg ? 'href' : 'src', value)); record.displayed = true; }
            });
          });
        }
      });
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
    }
    size(width, height) {
      const ratio = Math.max(2, Math.min(3, env.devicePixelRatio || 1));
      return [width, height].map(value => Math.min(2048, Math.max(128, Math.ceil(value * ratio / 128) * 128)));
    }
    request(src, width, height, needed) {
      const size = this.size(width, height), key = src + '\n' + size.join('x');
      const cached = this.entries.get(key);
      if (cached && Date.now() - cached.at < (cached.failed ? 5000 : 60000)) {
        if (needed && cached.needed) cached.needed.add(needed);
        this.entries.delete(key); this.entries.set(key, cached); this.stats.memoryHits++; return cached.promise;
      }
      let resolve;
      const promise = new Promise(done => { resolve = done; });
      const entry = { promise, at: Date.now(), resolve, bytes: 0, failed: false, needed: needed ? new Set([needed]) : null };
      this.entries.set(key, entry);
      this.queue.push({ key, src, size, entry }); this.pump();
      return promise;
    }
    pump() {
      if (this.viewportEnabled && Date.now() - this.lastViewChange < 100 && !this.disposed) {
        if (this.resumeTimer === null) this.resumeTimer = env.setTimeout(() => { this.resumeTimer = null; this.pump(); }, 110);
        return;
      }
      while (!this.disposed && this.active < 2 && this.queue.length) {
        const task = this.queue.shift();
        if (task.entry.needed && !Array.from(task.entry.needed).some(check => check())) {
          if (this.entries.get(task.key) === task.entry) this.entries.delete(task.key);
          this.stats.cancelledQueued++; task.entry.resolve(null); continue;
        }
        this.active++;
        this.stats.maxConcurrent = Math.max(this.stats.maxConcurrent, this.active);
        this.build(task).then(result => {
          task.entry.needed = null; task.entry.bytes = result.length * 2; task.entry.resolve(result);
        }, () => {
          task.entry.needed = null; task.entry.failed = true; this.stats.fallbacks++; task.entry.resolve(task.src);
        }).finally(() => { this.active--; this.trim(); this.pump(); });
      }
    }
    async build(task) {
      const controller = new env.AbortController(); this.controllers.add(controller);
      const timer = env.setTimeout(() => controller.abort(), 20000);
      let bitmap;
      try {
        this.stats.requests++;
        const response = await env.fetch(task.src, { signal: controller.signal, cache: 'no-cache', credentials: 'same-origin' });
        if (!response.ok) throw new Error('Image request failed');
        const blob = await response.blob();
        if (this.disposed) return task.src;
        const bytes = new Uint8Array(await blob.arrayBuffer());
        if (animated(bytes, blob.type)) return task.src;
        const hash = await fingerprint(bytes, task.size);
        const saved = await diskRead(hash);
        if (saved && /^data:image\/(?:webp|png|jpeg);base64,/.test(saved)) { this.stats.diskHits++; return saved; }
        if (this.disposed) return task.src;
        bitmap = await decode(blob); this.stats.decoded++;
        if (this.disposed) return task.src;
        const width = bitmap.width || bitmap.naturalWidth, height = bitmap.height || bitmap.naturalHeight;
        const scale = Math.min(1, task.size[0] / width, task.size[1] / height);
        if (!Number.isFinite(scale) || scale >= 0.9) return task.src;
        const canvas = env.document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(width * scale)); canvas.height = Math.max(1, Math.round(height * scale));
        const context = canvas.getContext('2d');
        if (!context) throw new Error('Canvas unavailable');
        context.imageSmoothingEnabled = true; context.imageSmoothingQuality = 'high';
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        const url = canvas.toDataURL('image/webp', 0.9); canvas.width = canvas.height = 0;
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
      let bytes = 0;
      this.entries.forEach((entry, key) => { bytes += entry.bytes + key.length * 2; });
      // Evict the oldest resolved entries; never discard an in-flight promise.
      for (const [key, entry] of this.entries) {
        if (this.entries.size <= MAX_ITEMS && bytes <= MAX_BYTES) break;
        if (!entry.bytes) continue;
        this.entries.delete(key); bytes -= entry.bytes + key.length * 2;
      }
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
      this.records.clear(); this.sourceTokens.forEach(marker=>originalSources.delete(marker));this.sourceTokens.clear();
      this.groups.forEach((node, group) => { if (group.hasAttribute(HIDDEN)) { group.style.visibility = group.getAttribute(HIDDEN); group.removeAttribute(HIDDEN); } }); this.groups.clear();
      if (this.viewportFrame !== null) (env.cancelAnimationFrame || env.clearTimeout)(this.viewportFrame);
      if (this.resumeTimer !== null) env.clearTimeout(this.resumeTimer);
      if (this.resizeObserver) this.resizeObserver.disconnect();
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
    if (!cache.viewportEnabled || !node.getData) {
      if (!valid) { svg.load(src); return svg; }
      svg.attr('href', EMPTY);
      cache.request(src, size[0], size[1]).then(url => cache.schedule(id, url, value => svg.attr('href', value)));
      return svg;
    }
    svg.attr('href', EMPTY);
    cache.track({id,node,svg,src,originalMarker,width:size[0],height:size[1],raw:!valid});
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
