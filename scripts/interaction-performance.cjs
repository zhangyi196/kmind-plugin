'use strict';
// Presentation snapshots share immutable strings; history and saved data remain unchanged.
function createInteractionPerformance(env = globalThis) {
  const bounds = new WeakMap(), counters = new WeakMap();
  const omit = value => value === undefined || typeof value === 'function' || typeof value === 'symbol';
  const jsonValue = value => typeof value === 'number' && !Number.isFinite(value) ? null : value && typeof value.toJSON === 'function' ? value.toJSON() : value;
  function snapshot(value, ancestors = new Set()) {
    value = jsonValue(value);
    if (omit(value)) return undefined;
    if (typeof value === 'bigint') throw new TypeError('BigInt cannot be serialized');
    if (!value || typeof value !== 'object') return value;
    if (ancestors.has(value)) throw new TypeError('Circular node data');
    ancestors.add(value);
    let copy;
    if (Array.isArray(value)) copy = Array.from(value, item => { const result=snapshot(item,ancestors);return omit(result)?null:result; });
    else {
      copy = {};
      Object.keys(value).forEach(key => { const result=snapshot(value[key],ancestors);if (!omit(result)) Object.defineProperty(copy,key,{value:result,enumerable:true,writable:true,configurable:true}); });
    }
    ancestors.delete(value);
    return copy;
  }
  function equal(left, right, top = false) {
    left = jsonValue(left); right = jsonValue(right);
    if (left === right) return true;
    if (!left || !right || typeof left !== 'object' || typeof right !== 'object') return false;
    if (Array.isArray(left) !== Array.isArray(right)) return false;
    if (Array.isArray(left)) return left.length === right.length && Array.from(left).every((item,index) => equal(omit(item)?null:item,omit(right[index])?null:right[index]));
    const keys = value => Object.keys(value).filter(key => !(top && (key === 'isActive' || key === 'expand')) && !omit(value[key]));
    const a=keys(left), b=keys(right);
    return a.length === b.length && a.every(key => Object.prototype.hasOwnProperty.call(right,key) && equal(left[key],right[key]));
  }
  function cloneJSON(value) { try { const result=snapshot(value);return result===undefined?null:result; } catch (_) { return null; } }
  function sameData(left,right) { return equal(left,right); }
  function nodeChanged(previous, next) {
    if (!previous) return true;
    if (typeof previous === 'string') { try { previous = JSON.parse(previous); } catch (_) { return true; } }
    return !equal(previous,next,true);
  }
  function countDocument(owner, documentData) {
    let cache=counters.get(owner);if(!cache){cache=new Map();counters.set(owner,cache);}
    const live=new Set();let words=0,nodes=0;
    const walk=node=>{
      if(!node||!node.data)return;
      const key=node.data.uid||'index:'+nodes;nodes++;live.add(key);
      const text=String(node.data.text||'');let entry=cache.get(key);
      if(!entry||entry.text!==text){
        let length;
        if(!/[<&]/.test(text))length=text.length;
        else{const template=env.document.createElement('template');template.innerHTML=text;length=template.content.textContent.length;}
        entry={text,length};cache.set(key,entry);
      }
      words+=entry.length;(node.children||[]).forEach(walk);
    };
    const roots=Array.isArray(documentData)?documentData:documentData&&documentData.multiRoot&&Array.isArray(documentData.roots)?documentData.roots:documentData?[documentData]:[];
    roots.forEach(walk);cache.forEach((entry,key)=>{if(!live.has(key))cache.delete(key)});
    return {words,nodes};
  }
  function scrollbarRect(map) {
    if (map._destroyed) return {x:0,y:0,x2:0,y2:0,width:0,height:0};
    let entry = bounds.get(map);
    if (!entry) {
      entry = { box:null, dirty:true, reads:0 };
      entry.invalidate = () => { entry.dirty = true; };
      entry.events = ['node_tree_render_end','resize','node_dragging','node_dragend','after_update_config'];
      entry.events.forEach(event => map.on(event,entry.invalidate));
      entry.dispose = () => { entry.events.forEach(event=>map.off(event,entry.invalidate));map.off('beforeDestroy',entry.dispose);bounds.delete(map); };
      map.on('beforeDestroy',entry.dispose);bounds.set(map,entry);
    }
    if (entry.dirty || !entry.box) {
      const box = map.draw.bbox();
      entry.box = {x:box.x,y:box.y,width:box.width,height:box.height};entry.dirty=false;entry.reads++;
    }
    const transform = map.draw.transform(), area = map.elRect;
    const sx=transform.scaleX||1,sy=transform.scaleY||1;
    if ((transform.b||0)!==0 || (transform.c||0)!==0 || sx<=0 || sy<=0) return map.draw.rbox();
    const x=entry.box.x*sx+(transform.translateX||0)+area.left;
    const y=entry.box.y*sy+(transform.translateY||0)+area.top;
    const width=entry.box.width*sx,height=entry.box.height*sy;
    return {x,y,x2:x+width,y2:y+height,width,height};
  }
  return {snapshot,cloneJSON,sameData,nodeChanged,countDocument,scrollbarRect,bounds};
}
module.exports = createInteractionPerformance;
