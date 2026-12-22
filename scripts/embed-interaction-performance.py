"""Embed interaction helpers and apply narrowly scoped engine/UI hooks."""
from pathlib import Path
import re
root=Path(__file__).resolve().parents[1]
service=(root/'scripts/interaction-performance.cjs').read_text('utf-8-sig').replace('module.exports = createInteractionPerformance;', 'module.exports = createInteractionPerformance();')
module='"kmind-interaction-performance":function(module){\n'+service+'\n},'
marker='\n/* end kmind interaction performance module */'
for filename in ['index.js','app/js/chunk-034978b9.js','app/js/chunk-df089062.js']:
 p=root/filename;s=p.read_text('utf-8')
 if '"kmind-interaction-performance":function(module){' in s:
  a=s.index('"kmind-interaction-performance":function(module){');b=s.index(marker,a)+len(marker);s=s[:a]+s[b:]
  anchor='return o(o.s="7d0e")}({' if filename=='index.js' else '"'+p.stem+'"],{'
  at=s.index(anchor)+len(anchor);s=s[:at]+module+marker+s[at:]
 else:
  anchor='return o(o.s="7d0e")}({' if filename=='index.js' else '"'+p.stem+'"],{'
  at=s.index(anchor)+len(anchor);s=s[:at]+module+marker+s[at:]
  modules=['"108f"','"7c25"'] if '034978b9' in filename else ['"5fca"'] if 'df089062' in filename else ['"108f"','"7c25"','"5fca"']
  for name in modules:
   pattern=rf'({name}:function\([^)]*,(\w+)\)\{{"use strict";)'
   def inject(m):return m.group(1)+'const kmindInteractionPerformance='+m.group(2)+'("kmind-interaction-performance");'
   s,n=re.subn(pattern,inject,s,count=1);assert n==1,(filename,name)
  if 'df089062' not in filename:
   s,n=re.subn(r'checkIsNodeDataChange\((\w+),(\w+)\)\{return .*?\}createNode\(',lambda m:'checkIsNodeDataChange('+m[1]+','+m[2]+'){return kmindInteractionPerformance.nodeChanged('+m[1]+','+m[2]+')}createNode(',s,count=1);assert n==1
   old='this.nodeDataSnapshot=JSON.stringify(this.getData())';assert s.count(old)==1;s=s.replace(old,'this.nodeDataSnapshot=kmindInteractionPerformance.snapshot(this.getData())')
   # Only the cached-node branch serializes getData into a local variable.
   a=s.index('checkIsNodeDataChange(');b=s.index('checkGetGeneralizationChange(e,t){' if filename=='index.js' else 'checkGetGeneralizationChange(t,e){',a)
   segment=s[a:b];segment,n=re.subn(r'JSON.stringify\((\w+)\.getData\(\)\)',r'kmindInteractionPerformance.snapshot(\1.getData())',segment);assert n==1;s=s[:a]+segment+s[b:]
  if '034978b9' not in filename:
   a=s.index('calculationScrollbar(){');start=s.rfind('class ',0,a);b=s.index('.instanceName="scrollbar"',a)
   segment=s[start:b];assert segment.count('this.mindMap.draw.rbox()')==2
   segment=segment.replace('this.mindMap.draw.rbox()','kmindInteractionPerformance.scrollbarRect(this.mindMap)');s=s[:start]+segment+s[b:]
   # Templates are inert: word counting must never initiate full-image requests.
   name='ka' if filename=='index.js' else '_a'
   old=name+'=document.createElement("div")';assert s.count(old)==1;s=s.replace(old,name+'=document.createElement("template")')
   old='this.words='+name+'.textContent.length';assert s.count(old)==1;s=s.replace(old,'this.words='+name+'.content.textContent.length')
 if 'df089062' not in filename and '/* kmind cheap history copies */' not in s:
  for name in ['"1e42"','7145']:
   pattern=rf'({name}:function\([^)]*,(\w+)\)\{{"use strict";)'
   # This script uses regex syntax, not a quoted regex stored in a generated bundle.
   def inject_history(m):return m.group(1)+'const kmindInteractionPerformance='+m.group(2)+'("kmind-interaction-performance");'
   s,n=re.subn(pattern,inject_history,s,count=1);assert n==1,(filename,name)
  utility=s.index('"1e42":function')
  exports=re.search(r'\.d\(\w+,"r",\(function\(\)\{return (\w+)\}\)\)',s[utility:utility+1500])
  assert exports,(filename,'tree clone export')
  clone=exports.group(1)
  pattern=rf'({clone}=\((\w+),(\w+),\w+=!1\)=>\{{if\(!\3\|\|!\3\.data\)return null;if\(\2\.data=)\w+\(\3\.data\)'
  s,n=re.subn(pattern,lambda m:m.group(1)+'kmindInteractionPerformance.cloneJSON('+m.group(3)+'.data)',s,count=1);assert n==1,(filename,'tree data clone')
  a=s.index('addHistory(){');a=s.rfind('class ',0,a)
  end=re.search(r'\}var [$\w]+=[$\w]+;class ',s[s.index('getCopyData(){',a):])
  assert end,(filename,'history class')
  b=s.index('getCopyData(){',a)+end.start()+1
  segment=s[a:b]
  segment,n=re.subn(r'JSON.stringify\((\w+)\)===JSON.stringify\((\w+)\)',r'kmindInteractionPerformance.sameData(\1,\2)',segment);assert n==1
  segment,n=re.subn(r'Object\(\w+\["yb"\]\)\(',r'kmindInteractionPerformance.cloneJSON(',segment);assert n>=4,(filename,n)
  segment=re.sub(r'Object\(\w+\["db"\]\)\(',r'kmindInteractionPerformance.sameData(',segment)
  s=s[:a]+segment+s[b:]
  at=s.index('/* end kmind interaction performance module */')+len('/* end kmind interaction performance module */')
  s=s[:at]+'/* kmind cheap history copies */'+s[at:]
 if '034978b9' not in filename and '/* kmind cached word counts */' not in s:
  a=s.index('name:"Count"');b=s.index('},walk(',a)
  start=s.index('onDataChange(',s.index('methods:{',a))
  method=s[start:b];arg=re.search(r'onDataChange\((\w+)\)',method).group(1)
  words=re.search(r'(\w+)\.value=this.words',method).group(1);nodes=re.search(r'(\w+)\.value=this.num',method).group(1)
  replacement='onDataChange('+arg+'){const count=kmindInteractionPerformance.countDocument(this,'+arg+');this.textStr="";this.words=count.words;this.num=count.nodes;'+words+'.value=this.words;'+nodes+'.value=this.num'
  s=s[:start]+replacement+s[b:]
  at=s.index('/* end kmind interaction performance module */')+len('/* end kmind interaction performance module */')
  s=s[:at]+'/* kmind cached word counts */'+s[at:]
 if 'df089062' not in filename and '/* kmind full data snapshot */' not in s:
  a=s.index('getData('+('e' if filename=='index.js' else 't')+'){let '+('t' if filename=='index.js' else 'e')+'=this.command.getCopyData()')
  b=s.index('async export(',a)
  segment=s[a:b];segment,n=re.subn(r'Object\(\w+\["yb"\]\)\(',r'kmindInteractionPerformance.cloneJSON(',segment);assert n==1,(filename,'full data clone')
  s=s[:a]+segment+s[b:]
  at=s.index('/* end kmind interaction performance module */')+len('/* end kmind interaction performance module */')
  s=s[:at]+'/* kmind full data snapshot */'+s[at:]
 if '034978b9' not in filename and '/* kmind reuse data serialization */' not in s:
  found=re.search(r'const (\w+)=this\.mindMap\.getData\(!0\);if\(this\.logData\.debug',s);assert found
  a=found.start();b=s.index('this.$bus.$on("view_data_change"',a);segment=s[a:b];name=found.group(1)
  needle='this.safeStringify('+name+')';assert segment.count(needle)==3
  segment=segment.replace(needle,'kmindSerializedChange',2)
  segment=segment.replace('=this.mindMap.getData(!0);if(', '=this.mindMap.getData(!0),kmindSerializedChange=this.safeStringify('+name+');if(',1)
  s=s[:a]+segment+s[b:]
  at=s.index('/* end kmind interaction performance module */')+len('/* end kmind interaction performance module */')
  s=s[:at]+'/* kmind reuse data serialization */'+s[at:]
 p.write_text(s,'utf-8',newline='');print('Embedded interaction fixes:',filename)
