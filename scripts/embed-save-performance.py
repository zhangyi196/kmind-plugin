"""Embed save scheduling, immutable store snapshots and background serialization."""
from pathlib import Path
import re
root=Path(__file__).resolve().parents[1]
service=(root/'scripts/save-performance.cjs').read_text('utf-8-sig').replace('module.exports = createSavePerformance;', 'module.exports = createSavePerformance();')
module='"kmind-save-performance":function(module){\n'+service+'\n},'
marker='\n/* end kmind save performance module */'
def segment(s,name,fn):
 pattern=r'(?:"'+name+r'"|'+name+r'):function\([^)]*\)\{'
 m=re.search(pattern,s);assert m,name
 end=re.search(r'\},(?:"[a-f0-9]+"|[a-f0-9]+):function',s[m.end():])
 b=m.end()+end.start()+1 if end else len(s)-3
 return s[:m.start()]+fn(s[m.start():b])+s[b:]
def inject(s):
 return re.sub(r'(:function\([^)]*,(\w+)\)\{"use strict";)',lambda m:m[1]+'const kmindSavePerformance='+m[2]+'("kmind-save-performance");',s,count=1)
for filename in ['index.js','app/app.js','app/js/chunk-df089062.js']:
 p=root/filename;s=p.read_text('utf-8')
 exists='"kmind-save-performance":function(module){' in s
 if exists:
  a=s.index('"kmind-save-performance":function(module){');b=s.index(marker,a)+len(marker);s=s[:a]+s[b:]
 anchor='return o(o.s="7d0e")}({' if filename=='index.js' else '})({' if filename=='app/app.js' else '"chunk-df089062"],{'
 at=s.index(anchor)+len(anchor);s=s[:at]+module+marker+s[at:]
 if not exists:
  if filename!='app/js/chunk-df089062.js':
   def backend(m):
    m=inject(m)
    widget=re.search(r'saveDataToWidget:(\w+)',m)[1];doc=re.search(r'saveDataToDoctreeDoc:(\w+)',m)[1];plugin=re.search(r'saveDataToPlugin:(\w+)',m)[1];info=re.search(r'getWidgetBlockInfo:(\w+)',m)[1]
    for name,key in [(widget,'"widget:"+'+info+'().id'),(doc,'"doc:"+t.type+":"+(t.doctreeDocPath||t.syDocId)'),(plugin,'"plugin:"+t.name')]:
     old=name+'=async(e,t)=>{';new=name+'=(e,t={})=>kmindSavePerformance.enqueue('+key+',manual=>kmindWrite'+name+'(e,{...t,manualSave:manual||t.manualSave}),t),kmindWrite'+name+'=async(e,t)=>{'
     assert m.count(old)==1,(filename,name);m=m.replace(old,new)
    pattern=r'const (\w+)=(?:JSON.stringify\(e\)|\w+\(e\)),(\w+)=new Blob\(\[\1\],\{type:"application/json"\}\)'
    m,n=re.subn(pattern,lambda q:'const kmindFileData=await kmindSavePerformance.serialize(e),'+q[2]+'=kmindFileData.blob',m);assert n==3,(filename,'file serialization',n)
    return m
   s=segment(s,'1e48',backend)
   def store(m):
    m=inject(m);m=m.replace('mindMapDataJson:"{}",','mindMapDataJson:"{}",kmindDocumentData:null,')
    m,n=re.subn(r'mergeMindMapDataJson\(e,t\)\{const \w+=Object\(a\["merge"\]\)\(JSON.parse\(e.mindMapDataJson\),t\);e.mindMapDataJson=JSON.stringify\(\w+\)\},setMindMapDataJson\(e,t\)\{e.mindMapDataJson=t\}', 'mergeMindMapDataJson(e,t){kmindSavePerformance.mergeDocument(e,t,(base,patch)=>Object(a["merge"])(base,patch))},setMindMapDataJson(e,t){kmindSavePerformance.resetDocument(e,t)},setMindMapDataObject(e,t){kmindSavePerformance.setDocument(e,t)}',m);assert n==1,(filename,'mutations')
    m,n=re.subn(r'mindMapFullDataWithConfig\(e\)\{const t=\{\.\.\.JSON.parse\(e.mindMapDataJson\),config:\{\.\.\.e.config\},localConfig:\{\.\.\.e.localConfig\}\};return t\}', 'mindMapFullDataWithConfig(e){return kmindSavePerformance.fullDocument(e)},kmindDocumentJson(e){return JSON.stringify(kmindSavePerformance.documentData(e))}',m);assert n==1
    return m
   s=segment(s,'c0d6',store)
  if filename!='app/app.js':
   s=segment(s,'5fca',inject)
   a=s.index('bindSaveEvent(){');b=s.index('handleAutoSaveHistory(){',a)
   s=s[:a]+'''bindSaveEvent(){this.kmindSaveDataHandler=e=>kmindSavePerformance.onData(this,an,e);this.kmindSaveViewHandler=e=>kmindSavePerformance.onView(this,an,e);this.$bus.$on("data_change",this.kmindSaveDataHandler);this.$bus.$on("view_data_change",this.kmindSaveViewHandler)},'''+s[b:]
   a=s.index('bindSaveEvent(){');q=s.rfind('beforeDestroy(){',0,a)+len('beforeDestroy(){')
   s=s[:q]+'''kmindSavePerformance.disposeEditor(this);this.$bus.$off("data_change",this.kmindSaveDataHandler);this.$bus.$off("view_data_change",this.kmindSaveViewHandler);'''+s[q:]
   old='const data=this.mindMap.getData(true);';assert s.count(old)==1
   s=s.replace(old,old+'\n  this.$store.commit("setMindMapDataObject",data);')
   old='mindMapDataJson:this.$store.state.mindMapDataJson';assert s.count(old)==1;s=s.replace(old,'mindMapDataJson:this.$store.getters.kmindDocumentJson')
 if filename!='app/js/chunk-df089062.js':
  def resource_keys(m):
   info=re.search(r'getWidgetBlockInfo:(\w+)',m)[1]
   for field,kind in [('saveDataToWidget','widget'),('saveDataToDoctreeDoc','doc'),('saveDataToPlugin','plugin')]:
    name=re.search(field+r':(\w+)',m)[1]
    a=m.index(name+'=(e,t={})=>kmindSavePerformance.enqueue(')+len(name+'=(e,t={})=>kmindSavePerformance.enqueue(');b=m.index(',manual=>',a)
    m=m[:a]+'kmindSavePerformance.resourceKey("'+kind+'",t'+(','+info+'()' if kind=='widget' else '')+')'+m[b:]
   return m
  s=segment(s,'1e48',resource_keys)
  def observe_write(m):
   # Wrap the actual backend call within the coalescing queue.
   return re.sub(r'manual=>kmindWrite(\w+)\(e,\{\.\.\.t,manualSave:manual\|\|t\.manualSave\}\)',lambda q:'manual=>kmindSavePerformance.observedWrite(e,t,()=>kmindWrite'+q[1]+'(e,{...t,manualSave:manual||t.manualSave}))',m)
  s=segment(s,'1e48',observe_write)
 # Resource progress is per editor/store, not shared across open maps.
 if filename!='app/js/chunk-df089062.js':
  s=s.replace('mindMapDataJson:"{}",kmindDocumentData:null,','mindMapDataJson:"{}",kmindDocumentData:null,kmindImageResourceStatus:"",') if 'kmindImageResourceStatus:""' not in s else s
  if 'setKmindImageResourceStatus(e,t)' not in s:
   s=s.replace('setMindMapDataObject(e,t){','setKmindImageResourceStatus(e,t){e.kmindImageResourceStatus=t},setMindMapDataObject(e,t){')
 s=s.replace('this.$bus.$off("data_change",this.kmindSaveDataHandler);this.$bus.$off("view_data_change",this.kmindSaveViewHandler);', 'this.kmindSaveDataHandler&&this.$bus.$off("data_change",this.kmindSaveDataHandler);this.kmindSaveViewHandler&&this.$bus.$off("view_data_change",this.kmindSaveViewHandler);')
 s=s.replace('await kmindSavePerformance.serialize(e)', 'await kmindSavePerformance.serialize(e,!!t.kmindIncludeText)')
 p.write_text(s,'utf-8',newline='');print('Embedded save optimization:',filename)
