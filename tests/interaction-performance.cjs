'use strict';
const assert=require('node:assert/strict');
const create=require('../scripts/interaction-performance.cjs');
const helper=create();
const large='data:image/png;base64,'+'a'.repeat(4*1024*1024);
const data={uid:'one',text:large,styles:{color:'#000',nested:[{a:1}]},isActive:false,expand:false,unknown:undefined,array:[undefined,NaN,null],date:new Date('2026-01-01')};
const snapshot=helper.snapshot(data);
assert.deepEqual(snapshot,JSON.parse(JSON.stringify(data)));
assert.equal(snapshot.text,large);assert.notEqual(snapshot.styles,data.styles);
assert.equal(helper.nodeChanged(snapshot,{...data,isActive:true,expand:true}),false);
data.styles.nested[0].a=2;assert.equal(helper.nodeChanged(snapshot,data),true);
assert.equal(snapshot.styles.nested[0].a,1);
assert.equal(helper.sameData({data:{expand:false}},{data:{expand:true}}),false);
assert.deepEqual(helper.cloneJSON({list:[{toJSON(){}}],empty:{toJSON(){}}}),{list:[null]});
assert.equal(helper.cloneJSON(undefined),null);const cycle={};cycle.self=cycle;assert.equal(helper.cloneJSON(cycle),null);
let reads=0,rbox=0,transform={scaleX:1,scaleY:1,translateX:0,translateY:0};
const listeners=new Map(),map={elRect:{left:10,top:20},draw:{bbox(){reads++;return{x:-40,y:20,width:200,height:100}},rbox(){rbox++;return{rotated:true}},transform(){return transform}},on(name,fn){listeners.set(name,fn)},off(name,fn){if(listeners.get(name)===fn)listeners.delete(name)}};
assert.deepEqual(helper.scrollbarRect(map),{x:-30,y:40,x2:170,y2:140,width:200,height:100});
for(let i=0;i<100;i++){transform={scaleX:2,scaleY:2,translateX:i,translateY:i};helper.scrollbarRect(map)}
assert.equal(reads,1);assert.equal(rbox,0);
listeners.get('node_tree_render_end')();helper.scrollbarRect(map);assert.equal(reads,2);
transform.b=1;assert.equal(helper.scrollbarRect(map).rotated,true);assert.equal(rbox,1);
listeners.get('beforeDestroy')();assert.equal(listeners.size,0);assert.equal(helper.bounds.has(map),false);
// Presentation copies and unchanged histories must not stringify megabytes of images.
const stringify=JSON.stringify;let copy;
try {JSON.stringify=()=>{throw Error('Unexpected image serialization')};copy=helper.cloneJSON(data);assert.equal(helper.sameData(copy,helper.cloneJSON(data)),true);}finally{JSON.stringify=stringify}
console.log('Interaction performance: immutable large-image copies, nested change detection, full history state comparisons, JSON-compatible values, viewport geometry cache and cleanup passed.');
const fs=require('node:fs');
for(const file of ['index.js','app/js/chunk-df089062.js']){
 const source=fs.readFileSync(file,'utf8');
 assert.ok(source.includes('kmindSavePerformance.onData(this,an,e)'),file);
 assert.ok(source.includes('kmindSavePerformance.onView(this,an,e)'),file);
 assert.ok(source.includes('kmindSavePerformance.disposeEditor(this)'),file);
}
console.log('Root and widget editors use the queued save lifecycle.');
