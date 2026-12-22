const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
(async()=>{for(const file of ['index.js','app/js/chunk-df089062.js']){
 const source=fs.readFileSync(file,'utf8'),start=source.indexOf('kmindRecentColors=')+'kmindRecentColors='.length,end=source.indexOf('})()',start)+4,code=source.slice(start,end);let disk=null;
 function open(document){const handlers=new Map(),memory=new Map();return vm.runInNewContext(code,{document,Blob,FormData,console,CustomEvent:class{constructor(type){this.type=type}},window:{addEventListener(key,fn){handlers.set(key,fn)},removeEventListener(key){handlers.delete(key)},dispatchEvent(event){handlers.get(event.type)?.(event)}},localStorage:{getItem:key=>memory.get(key)||null,setItem:(key,val)=>memory.set(key,val)},fetch:async(url,opt)=>{if(url.endsWith('getFile'))return{ok:disk!==null,status:disk===null?404:200,json:async()=>disk};assert.equal(opt.body.get('path'),'/data/storage/petal/kmind/config/recent-font-colors.json');disk=JSON.parse(await opt.body.get('file').text());return{ok:true,json:async()=>({code:0})}}})}
 const colors=open();for(const color of ['#111111','#222222','#333333','#444444','#555555','#666666'])colors.remember({id:color,src:color});await colors.flush();assert.equal(colors.read().length,5);
 colors.remember({id:'#333333',src:'#333333'});await colors.flush();assert.equal(colors.read()[0].id,'#333333');assert.equal(colors.read().length,5);
 // Rich text must replace inline colors instead of merely changing node defaults.
 const styles=[{color:'#ff9900','font-size':'24px'},{color:'#ff9900','background-color':'#ffff00'},{'font-weight':'bold'}];
 const elements=styles.map((style,index)=>({tagName:index===1?'FONT':'SPAN',style:{setProperty(key,value){style[key]=value}},setAttribute(key,value){if(key==='color')this.fontColor=value}}));
 const original='<p><span style="color:#ff9900;font-size:24px">橙色</span><strong>加粗</strong></p>';
 const dom={createElement(tag){assert.equal(tag,'div');return{set innerHTML(value){assert.equal(value,original)},get innerHTML(){return JSON.stringify(styles)},querySelectorAll(selector){assert.equal(selector,'*');return elements}}}};
 const richColors=open(dom),richChanges=[];
 richColors.apply([{getData:key=>key==='richText'?true:original,setStyles:value=>richChanges.push(value),setStyle(){throw Error('Must update rich text, not just defaults')}}],{id:'#000000',src:'#000000'},false);
 assert.equal(richChanges[0].color,'#000000');assert.ok(styles.every(style=>style.color==='#000000'));assert.equal(styles[0]['font-size'],'24px');assert.equal(styles[1]['background-color'],'#ffff00');assert.equal(styles[2]['font-weight'],'bold');assert.equal(elements[1].fontColor,'#000000');await richColors.flush();
 const liveCalls=[],editingNode={setStyle(){throw Error('Do not render stale node text during editing')}};
 editingNode.mindMap={richText:{node:editingNode,showTextEdit:true,formatAllText:formats=>liveCalls.push(formats)}};
 richColors.apply([editingNode],{id:'#000000',src:'#000000'},false);assert.equal(liveCalls[0].color,'#000000');await richColors.flush();
 const previous=disk;colors.remember({id:'url(javascript:bad)',src:'url(javascript:bad)'});await colors.flush();assert.equal(disk,previous);
 const restored=open();await restored.hydrate();assert.equal(restored.read()[0].id,'#000000');
 const changes=[],nodes=[{setStyle:(...args)=>changes.push(args)},{setStyle:(...args)=>changes.push(args)}];restored.apply(nodes,{id:'#ff0000',src:'#ff0000'},false);assert.equal(changes.length,2);assert.deepEqual(Array.from(changes[0]),['color','#ff0000']);restored.apply(nodes,{id:'#000000',src:'#000000'},true);assert.equal(changes.length,2);await restored.flush();
 const name=file==='index.js'?'Iu':'lp',renderStart=source.indexOf(name+'=function(){',end)+name.length+1,tail=/},\w+=\[\],/.exec(source.slice(renderStart));const render=vm.runInNewContext('('+source.slice(renderStart,renderStart+tail.index+1)+')');
 const state={showToolbar:true,globalConfig:{},activeNodes:[{}],recentIcons:[{id:'status_1',src:'data:image/svg+xml,x'}],recentColors:[{id:'#ff0000',src:'#ff0000'}],buttonList:[],handleRecentColor:item=>changes.push(item.id)};
 const view={_self:{_c:(tag,data,children)=>({tag,data,children}),_setupProxy:state},_e:()=>null,_l:(list,fn)=>list.map(fn),$t:key=>key};let tree=render.call(view);assert.equal(tree.children[0].data.staticClass,'recent-node-icons recent-font-colors');assert.equal(tree.children[1].data.staticClass,'recent-node-icons');assert.equal(tree.children[0].data.style.bottom,'calc(100% + 62px)');tree.children[0].children[0].data.on.click({stopPropagation(){}});assert.equal(changes.at(-1),'#ff0000');state.recentIcons=[];tree=render.call(view);assert.equal(tree.children[0].data.style.bottom,'calc(100% + 8px)');state.readonly=true;assert.equal(render.call(view).children[0],null);
 assert.equal((source.match(/kmindRecentColors.remember\(\{id:/g)||[]).length,2);
 console.log(file+': recent font colors deduplicate, persist, apply to selected nodes and display above recent icons');
}})().catch(error=>{console.error(error);process.exitCode=1});
