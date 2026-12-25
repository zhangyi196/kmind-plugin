"""Embed maintained native-image interaction into both distributed webpack builds."""
from pathlib import Path
import re
root = Path(__file__).resolve().parents[1]
source = (root/'scripts/image-resize.cjs').read_text('utf-8-sig').replace('module.exports=ImageResize;', 't["a"]=ImageResize;')
for filename in ['index.js', 'app/js/chunk-37cf6f14.js']:
    p = root/filename
    text = p.read_text('utf-8')
    start = re.search(r'(?:"fa22"|fa22):function\([^)]*\)\{',text)
    assert start, filename
    marker = '/* end kmind image resize module */}'
    if marker in text[start.start():]:
        end = text.index(marker,start.end()) + len(marker)
    else:
        old = 'o.instanceName="nodeImgAdjust",t["a"]=o}'
        end = text.index(old,start.end())+len(old)
    text = text[:start.start()]+'fa22:function(e,t,n){\n'+source+'\n'+marker+text[end:]
    p.write_text(text,'utf-8',newline='')
    print('Embedded image resize:',filename)
for filename,cmd,data,fields in [
    ('index.js','t','e','width:r,height:o,custom:a'),
    ('app/js/chunk-034978b9.js','e','t','width:o,height:r,custom:s')
]:
    p=root/filename
    text=p.read_text('utf-8')
    start=text.index('setNodeImage('+data+','+cmd+'){')
    end=text.index('setNodeIcon(',start)
    body=text[start:end]
    old='imageSize:{'+fields+'}'
    new='imageSize:{'+fields+',...('+cmd+'&&'+cmd+'.originalWidth>0&&'+cmd+'.originalHeight>0?{originalWidth:'+cmd+'.originalWidth,originalHeight:'+cmd+'.originalHeight}:{})}'
    if new not in body:
        assert body.count(old)==1,filename
        text=text[:start]+body.replace(old,new,1)+text[end:]
    anchor=' const key=Object.keys(this.shortcutMap).find(key=>this.checkKey(event,key));'
    hook=' const adjust=this.mindMap.nodeImgAdjust;if(adjust&&adjust.handleShortcut(event))return;\n'
    if hook not in text:
        assert text.count(anchor)==1,filename
        text=text.replace(anchor,hook+anchor,1)
    p.write_text(text,'utf-8',newline='')
    print('Integrated image resize history and keyboard:',filename)

