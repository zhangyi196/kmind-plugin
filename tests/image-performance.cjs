'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const createImagePerformance = require('../scripts/image-performance.cjs');
const service = createImagePerformance({setTimeout,clearTimeout});
const listeners = new Map(), events = new Map();
const map = {opt:{},el:{addEventListener:(name,fn)=>listeners.set(name,fn),removeEventListener:(name,fn)=>{if(listeners.get(name)===fn)listeners.delete(name)}},on:(name,fn)=>events.set(name,fn),off:(name,fn)=>{if(events.get(name)===fn)events.delete(name)}};
const cache = service.manager(map);
for(let i=0;i<322;i++)cache.entries.set('image-'+i,{bytes:100});
cache.trim();
assert.equal(cache.entries.size,320);
assert.equal(cache.entries.has('image-0'),false);
assert.equal(cache.entries.has('image-1'),false);
assert.equal(cache.entries.has('image-321'),true);
cache.entries.clear();
// Decoded refs are evicted separately, so a costly decoded surface need
// not discard its small encoded preview.
for(let i=0;i<7;i++)cache.entries.set('decoded-'+i,{bytes:100,decodedBytes:8*1024*1024,keeper:{}});
cache.trim();
assert.equal(cache.entries.size,7);
assert.equal(cache.entries.get('decoded-0').keeper,null);
assert.equal(cache.stats.retainedDecodedBytes,48*1024*1024);
cache.entries.clear();
cache.entries.set('pending',{bytes:0});
cache.entries.set('too-large',{bytes:30*1024*1024});
cache.trim();assert.equal(cache.entries.has('pending'),true);assert.equal(cache.entries.has('too-large'),false);
assert.equal(service.rasterSource('assets/example.png'),true);
assert.equal(service.rasterSource('pictures/example.jpg'),true);
for(const path of ['assets/a.gif','https://example.test/a.svg?x=1','data:image/gif;base64,abc','data:image/svg+xml,x','javascript:invalid'])assert.equal(service.rasterSource(path),false,path);
const gif = new Uint8Array(Buffer.from('GIF89a'));
assert.equal(service.animated(gif,'image/png'),true);
const apng = new Uint8Array(20);apng.set([137,80,78,71],0);apng.set(Buffer.from('acTL'),12);
assert.equal(service.animated(apng,'image/png'),true);
const webp = new Uint8Array(24);webp.set(Buffer.from('RIFF'),0);webp.set(Buffer.from('WEBP'),8);webp.set(Buffer.from('ANIM'),12);
assert.equal(service.animated(webp,'image/webp'),true);
assert.equal(service.animated(new Uint8Array([255,216,255]),'image/jpeg'),false);
const largeSource='data:image/png;base64,'+'a'.repeat(6000);
const marker=cache.originalMarker(largeSource);assert.ok(marker.length<100);
const exported={localName:'image',attrs:{'data-kmind-original-src':marker,href:'thumbnail'},getAttribute(key){return this.attrs[key]},setAttribute(key,value){this.attrs[key]=value},hasAttribute(key){return key in this.attrs},removeAttribute(key){delete this.attrs[key]}};
service.restoreOriginals({querySelectorAll(selector){return selector.includes('original-src')?[exported]:[]}});
assert.equal(exported.attrs.href,largeSource);assert.equal(exported.attrs['data-kmind-original-src'],undefined);
cache.releaseMarker(marker);assert.equal(cache.sourceTokens.size,0);cache.originalMarker(largeSource);
// Inline originals use one short canonical cache key instead of hashing a
// giant Base64 string for every tier/frame. Release it when its last node goes.
const prefix=cache.sourcePrefix(largeSource);
assert.ok(prefix.length<100);assert.equal(cache.sourcePrefix(largeSource),prefix);
// A collision in samples must never show another document's picture.
const different=largeSource.slice(0,500)+'b'+largeSource.slice(501);
assert.notEqual(cache.sourcePrefix(different),prefix);
cache.records.set('owner',{cachePrefix:prefix,visible:false});
cache.entries.set(prefix+'\n128',{source:largeSource,prefix,settled:true,bytes:100});
cache.trim();assert.equal(cache.entries.has(prefix+'\n128'),true);
cache.records.delete('owner');cache.trim();
assert.equal(cache.entries.has(prefix+'\n128'),false);assert.equal(cache.sourceKeys.size,0);
cache.entries.set('cached',{bytes:100});events.get('afterExecCommand')('SET_NODE_IMAGE');assert.equal(cache.entries.size,0);
let cancelled=0,settled=0;
cache.controllers.add({abort(){cancelled++}});
cache.queue.push({src:'original',entry:{resolve(value){assert.equal(value,'original');settled++}}});
events.get('beforeDestroy')();
assert.equal(cancelled,1);assert.equal(settled,1);assert.equal(listeners.size,0);assert.equal(events.size,0);assert.equal(cache.queue.length,0);assert.equal(cache.disposed,true);assert.equal(cache.sourceTokens.size,0);
const source = fs.readFileSync(require.resolve('../scripts/image-performance.cjs'),'utf8').replace('module.exports = createImagePerformance;', 'module.exports = createImagePerformance(globalThis);');
for(const file of ['index.js','app/js/chunk-034978b9.js'])assert.ok(fs.readFileSync(file,'utf8').includes(source),file+' must contain current maintained module');
console.log('Image performance: cache bounds, oldest-entry eviction, image invalidation, animated formats, cancellation, lifecycle cleanup and embedded module consistency passed.');

(async()=>{
 const skipped=service.manager(map);
 assert.equal(await skipped.request('assets/offscreen.png',100,100,()=>false),null);
 assert.equal(skipped.stats.cancelledQueued,1);assert.equal(skipped.entries.size,0);skipped.dispose();
 const paused=service.manager(map);paused.lastViewChange=Date.now();
 const pending=paused.request('assets/panning.png',100,100,()=>true);
 assert.equal(paused.active,0);assert.equal(paused.queue.length,1);assert.notEqual(paused.resumeTimer,null);
 // An urgent low-tier job bypasses the pause, even while another HQ job is queued.
 paused.build=async task=>task.src+'-preview';
 const urgent=paused.request('assets/entering.png',100,100,()=>true,[128],()=>4,true);
 assert.equal(await urgent,'assets/entering.png-preview');
 assert.equal(paused.stats.motionRequests,1);
 assert.equal(paused.queue.length,1);
 paused.dispose();assert.equal(await pending,'assets/panning.png');
 assert.equal(events.size,0);assert.equal(listeners.size,0);
 console.log('Viewport scheduling: offscreen queued work is skipped and motion pauses HQ work but urgent first previews bypass the pause; no pending promises remain.');
})().catch(error=>{console.error(error);process.exitCode=1;});
