const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
for(const file of ['index.js','app/js/chunk-df089062.js']){
 const source=fs.readFileSync(file,'utf8'),events={},calls=[];
 class Quill {constructor(){this.root={addEventListener(){}};this.clipboard={addMatcher(){}}}on(key,fn){events[key]=fn}getBounds(){return{left:0,top:0,right:100,bottom:20,width:100}}getFormat(){return{}}setSelection(...args){calls.push(['selection',...args])}formatText(...args){calls.push(['text',...args])}formatLine(...args){calls.push(['line',...args])}removeFormat(...args){calls.push(['clear',...args])}}
 const initStart=source.indexOf('initQuillEditor(){'),initEnd=source.indexOf('getPasteTextStyle(){',initStart);
 const alias=source.slice(initStart,initEnd).match(/new (\w+)\["a"\]/)[1];
 const context={ [alias]:{a:Quill},Node:{ELEMENT_NODE:1} };
 const init=vm.runInNewContext('(class{'+source.slice(initStart,initEnd)+'})',context).prototype.initQuillEditor;
 const fmtStart=source.indexOf('formatText(formats='),fmtEnd=source.indexOf('removeFormat(){',fmtStart);
 const format=vm.runInNewContext('(class{'+source.slice(fmtStart,fmtEnd)+'})').prototype.formatText;
 const editor={showTextEdit:true,isInserting:false,mindMap:{opt:{},emit(){}},textEditNode:{getBoundingClientRect:()=>({left:0,top:0})},getEditText:()=>'',range:null,lastRange:null};
 init.call(editor);
 events['selection-change']({index:4,length:12});
 events['selection-change'](null); events['selection-change'](null);
 assert.equal(editor.lastRange.index,4);assert.equal(editor.lastRange.length,12);
 for(const formats of [{font:'Microsoft Yahei'},{size:'32px'},{color:'#ff0000'},{background:'#ffff00'},{align:'center'},{align:'right'},{align:''},{bold:true}]){
  format.call(editor,formats);const call=calls.findLast(c=>c[0]===('align' in formats?'line':'text'));
  assert.equal(call[1],4);assert.equal(call[2],12);
  assert.deepEqual(calls.at(-1),['selection',4,12,'silent']);
 }
 format.call(editor,{},true);assert.deepEqual(calls.at(-2),['clear',4,12]);
 events['selection-change']({index:8,length:0});assert.equal(editor.lastRange,null);
 const count=calls.length;format.call(editor,{font:'Arial'});assert.equal(calls.length,count);
 editor.range={index:0,length:5};editor.showTextEdit=false;format.call(editor,{size:'50px'});assert.equal(calls.length,count);
 editor.showTextEdit=true;editor.mindMap.opt.readonly=true;format.call(editor,{bold:true});assert.equal(calls.length,count);
 const component=source.indexOf('name:"RichTextToolbar"'),renderStart=source.lastIndexOf('=function(){',component)+1;
 const tail=/},\w+=\[\];const/.exec(source.slice(renderStart));assert.ok(tail);
 const render=vm.runInNewContext('('+source.slice(renderStart,renderStart+tail.index+1)+')');
 function element(tag,data,children){return{tag,data:data||{},children:children||[]}}
 const view={_self:{_c:element},$t:x=>x,formatInfo:{},fontFamilyList:[{name:'Arial',value:'Arial'}],fontSizeList:[24],alignList:[{name:'left',value:'left'}],_l:(list,fn)=>list.map(fn),_v:x=>x,_s:String};
 const tree=render.call(view);let stopped=false,prevented=false;
 tree.data.on.mousedown({target:{closest:()=>null},stopPropagation(){stopped=true},preventDefault(){prevented=true}});assert.ok(stopped&&prevented);
 const popovers=[];function visit(v){if(!v||typeof v!=='object')return;if(v.data&&v.data.staticClass==='kmind-format-panel')popovers.push(v);for(const c of v.children||[])visit(c)}visit(tree);
 assert.equal(popovers.length,5);assert.ok(popovers.every(v=>v.data.directives[0].value===false));
 console.log(file+': retained selection across repeated blur; font, size, colors, alignment, clear, readonly and popover guards passed');
}
for(const file of ['index.js','app/js/chunk-034978b9.js']){
 const source=fs.readFileSync(file,'utf8');for(const name of ['onBodyMousedown','onBodyClick']){
 const start=source.indexOf(name+'(' ,source.indexOf('onDrawClick('));
 const match=source.match(new RegExp(name+'\\(([et])\\)\\{if\\(this.mindMap.richText[^}]+\\}'));assert.ok(match);
 const method=vm.runInNewContext('(class{'+match[0]+'})').prototype[name];let emitted=0;
 const owner={mindMap:{richText:{showTextEdit:true}},emit(){emitted++}};
 method.call(owner,{target:{closest:()=>({})}});assert.equal(emitted,0);
 method.call(owner,{target:{closest:()=>null}});assert.equal(emitted,1);
 }
}

// The toolbar must recover its own selection even if Quill clears BOTH ranges.
for(const file of ['index.js','app/js/chunk-df089062.js']){
 const source=fs.readFileSync(file,'utf8'),component=source.indexOf('name:"RichTextToolbar"');
 const start=source.indexOf('openFormatPanel(id){',component),end=source.indexOf('toggleBold(){',start);
 const Toolbar={prototype:vm.runInNewContext('({'+source.slice(start,end)+'})',{window:{innerWidth:1200},clearTimeout(){},setTimeout(fn){return fn}})};
 const node={},applied=[];
 const rich={node,showTextEdit:true,range:{index:3,length:7},formatText(formats,clear){applied.push({formats,clear,range:this.range})}};
 const toolbar={mindMap:{richText:rich,opt:{}},style:{},formatInfo:{},isDomMode:false,isMocMode:false,savedRichTextSelection:null};
 toolbar.$nextTick=()=>{};Object.assign(toolbar,Toolbar.prototype);toolbar.openFormatPanel("color");assert.equal(toolbar.activeFormatPanel,"color");toolbar.openFormatPanel("font");assert.equal(toolbar.activeFormatPanel,"font");toolbar.scheduleCloseFormatPanel();toolbar.formatPanelTimer();assert.equal(toolbar.activeFormatPanel,null);
 Toolbar.prototype.onRichTextSelectionChange.call(toolbar,true,{left:0,width:100,top:100},{});
 rich.range=null;rich.lastRange=null;
 toolbar.showRichTextToolbar=true;
 Toolbar.prototype.onRichTextSelectionChange.call(toolbar,false,null,null);assert.equal(toolbar.showRichTextToolbar,true);
 rich.showTextEdit=false;Toolbar.prototype.onRichTextSelectionChange.call(toolbar,false,null,null);assert.equal(toolbar.showRichTextToolbar,false);rich.showTextEdit=true;
 for(const formats of [{font:'serif'},{size:'32px'},{color:'#ff0000'},{background:'#00ff00'},{align:'right'}]){
  toolbar.applyRichTextFormat(formats);assert.equal(applied.at(-1).range.index,3);assert.equal(applied.at(-1).range.length,7);
  rich.range=null;rich.lastRange=null;
 }
 toolbar.applyRichTextFormat({},true);assert.equal(applied.at(-1).clear,true);
 rich.node={};rich.range=null;toolbar.applyRichTextFormat({bold:true});assert.equal(applied.at(-1).range,null);
 const renderStart=source.lastIndexOf('=function(){',component);
 const render=source.slice(renderStart,component);
 assert.equal((render.match(/staticClass:"kmind-format-panel"/g)||[]).length,5);
 toolbar.openFormatPanel("color");toolbar.onEndRichTextEdit();assert.equal(toolbar.activeFormatPanel,null);assert.equal(toolbar.savedRichTextSelection,null);assert.equal(toolbar.showRichTextToolbar,false);
 console.log(file+': independent toolbar selection recovery and inline menus passed');
}

// Check propagation through the COMPILED render tree, including the Color child.
for(const file of ['index.js','app/js/chunk-df089062.js']){
 const source=fs.readFileSync(file,'utf8');
 function rendererBefore(name){const p=source.indexOf('name:"'+name+'"'),start=source.lastIndexOf('=function(){',p)+1,tail=/},\w+=\[\],|},\w+=\[\];const/.exec(source.slice(start));assert.ok(tail);return vm.runInNewContext('('+source.slice(start,start+tail.index+1)+')')}
 const p=source.indexOf('name:"RichTextToolbar"'),start=source.indexOf('methods:{',p)+9,last='removeFormat(){this.applyRichTextFormat({},!0)}',end=source.indexOf(last,start)+last.length;
 const methods=vm.runInNewContext('({'+source.slice(start,end)+'})',{kmindRecentColors:{remember(){}},clearTimeout(){},setTimeout(){},window:{innerWidth:1200}});
 const commands=[],rich={node:{},showTextEdit:true,range:null,lastRange:null,formatText(value){commands.push({value,range:this.range})}};
 const view={...methods,mindMap:{richText:rich,opt:{}},savedRichTextSelection:{node:rich.node,range:{index:2,length:8}},formatInfo:{},fontFamilyList:[{name:'Arial',value:'Arial'}],fontSizeList:[24],alignList:[{name:'right',value:'right'}],activeFormatPanel:'color',_l:(list,fn)=>list.map(fn),_v:x=>x,_s:String,$t:x=>x};
 for(const key of Object.keys(methods))view[key]=methods[key].bind(view);
 function element(tag,data,children){return{tag,data:data||{},children:children||[]}}
 view._self={_c:element};const root=rendererBefore('RichTextToolbar').call(view);
 function pathTo(node,predicate,path=[]){const current=[...path,node];if(predicate(node))return current;for(const child of node.children||[]){if(child&&typeof child==='object'){const found=pathTo(child,predicate,current);if(found)return found}}}
 function click(path){let stopped=false;const event={target:{closest:()=>null},stopPropagation(){stopped=true},preventDefault(){}};
  for(const node of path){const fn=node.data?.on?.['&click'];if(fn)fn(event);if(stopped)return}
  for(const node of [...path].reverse()){const fn=node.data?.on?.click||node.data?.nativeOn?.click;if(fn)fn(event);if(stopped)return}
 }
 const panels=[];function visit(node){if(node.data?.staticClass==='kmind-format-panel')panels.push(node);for(const child of node.children||[])if(child&&typeof child==='object')visit(child)}visit(root);
 for(const panelIndex of [2,3]){
  const panel=panels[panelIndex],color=panel.children[0];assert.equal(color.tag,'Color');
  const colorView={_self:{_c:element},colorList:['#ff0000'],_l:(list,fn)=>list.map(fn),_v:x=>x,_s:String,$t:x=>x,clickColorItem(value){color.data.on.change(value)}};
  const colorRoot=rendererBefore('Color').call(colorView);color.children=[colorRoot];
  const path=pathTo(root,node=>node.data?.staticClass==='colorItem iconfont'&&pathTo(panel,n=>n===node));assert.ok(path);click(path);
  assert.equal(commands.at(-1).value[panelIndex===2?'color':'background'],'#ff0000');assert.equal(commands.at(-1).range.length,8);
 }
 const alignPanel=panels[4],option=alignPanel.children[0].children[0],alignPath=pathTo(root,n=>n===option);click(alignPath);assert.equal(commands.at(-1).value.align,'right');
 assert.equal(root.data.on['&click'],undefined);assert.equal(typeof root.data.on.click,'function');
 const mountStart=source.indexOf('mounted(){',p),mountEnd=source.indexOf('beforeDestroy(){',mountStart);assert.ok(source.slice(mountStart,mountEnd).includes('document.body.appendChild'));
 console.log(file+': color swatch, background swatch and alignment clicks traverse the toolbar and reach formatting with the saved range');
}
for(const file of ['index.js','app/js/chunk-df089062.js']){
 const source=fs.readFileSync(file,'utf8'),start=source.indexOf('positionFormatPanel(){'),end=source.indexOf('openFormatPanel(id){',start);
 const methods=vm.runInNewContext('({'+source.slice(start,end)+'})',{window:{innerWidth:1000,innerHeight:700}});
 let barTop=240;
 const panel={style:{},parentElement:{getBoundingClientRect:()=>({left:850,top:barTop})},getBoundingClientRect:()=>({width:240,height:160})};
 const root={querySelectorAll:()=>[panel],getBoundingClientRect:()=>({top:barTop,bottom:barTop+55})};
 const owner={$refs:{richTextToolbar:root},activeFormatPanel:'color',mindMap:{richText:{textEditNode:{getBoundingClientRect:()=>({top:barTop+60,bottom:barTop+120})}}}};
 methods.positionFormatPanel.call(owner);assert.equal(parseFloat(panel.style.top)+barTop,80);assert.equal(parseFloat(panel.style.left)+850,752);
 barTop=20;methods.positionFormatPanel.call(owner);assert.equal(parseFloat(panel.style.top)+barTop,148);
 console.log(file+': panel placement prefers above toolbar, falls below the edited node and stays inside horizontal viewport bounds');
}
