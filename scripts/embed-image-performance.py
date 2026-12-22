"""Embed the maintained image presentation module in both distributed webpack builds."""
from pathlib import Path
import re
root = Path(__file__).resolve().parents[1]
service = (root / 'scripts/image-performance.cjs').read_text('utf-8').replace('module.exports = createImagePerformance;', 'module.exports = createImagePerformance(globalThis);')
module = '"kmind-image-performance":function(module){\n' + service + '\n},'
for filename, require in [('index.js', 'n'), ('app/js/chunk-034978b9.js', 'i')]:
    p = root / filename
    s = p.read_text('utf-8')
    if '"kmind-image-performance":function(module){' in s:
        start = s.index('"kmind-image-performance":function(module){')
        end = s.index('\n/* end kmind image performance module */', start) + len('\n/* end kmind image performance module */')
        s = s[:start] + module + '\n/* end kmind image performance module */' + s[end:]
    else:
        anchor = '}({0:function' if filename == 'index.js' else '"chunk-034978b9"],{'
        assert s.count(anchor) >= 1, (filename, anchor)
        at = s.index(anchor) + (3 if filename == 'index.js' else len(anchor))
        s = s[:at] + module + '\n/* end kmind image performance module */' + s[at:]
        for name in ['"108f"', '7145']:
            pattern = rf'({name}:function\([^)]*\)\{{"use strict";)'
            s, count = re.subn(pattern, rf'\1const kmindImagePerformance={require}("kmind-image-performance");', s, count=1)
            assert count == 1, (filename, name)
        if filename == 'index.js':
            old = 'const t=this.getImgShowSize(),n=(new o["e"]).load(e).size(...t),{defaultNodeImage:i}=this.mindMap.opt;if(i){const t=new Image;t.onerror=()=>{n.load(i)},t.src=e}'
            new = 'const t=this.getImgShowSize(),n=new o["e"];n.size(...t);kmindImagePerformance.loadSvg(this,n,e,t);'
            rich_old, rich_new = 'const h=`<div>${n}</div>`;d.innerHTML=h;', 'const h=`<div>${kmindImagePerformance.prepareHTML(this,n,i)}</div>`;d.innerHTML=h;'
            export_old, export_new = 'f.size(g,v),m.transform(b),{svg:C,', 'f.size(g,v),m.transform(b),kmindImagePerformance.restoreOriginals(C),{svg:C,'
        else:
            old = 'const e=this.getImgShowSize(),i=(new r["e"]).load(t).size(...e),{defaultNodeImage:n}=this.mindMap.opt;if(n){const e=new Image;e.onerror=()=>{i.load(n)},e.src=t}'
            new = 'const e=this.getImgShowSize(),i=new r["e"];i.size(...e);kmindImagePerformance.loadSvg(this,i,t,e);'
            rich_old, rich_new = 'const u=`<div>${i}</div>`;c.innerHTML=u;', 'const u=`<div>${kmindImagePerformance.prepareHTML(this,i,n)}</div>`;c.innerHTML=u;'
            export_old, export_new = 'p.size(m,b),g.transform(x),{svg:_,', 'p.size(m,b),g.transform(x),kmindImagePerformance.restoreOriginals(_),{svg:_,'
        for old_text, new_text in [(old, new), (rich_old, rich_new), (export_old, export_new)]:
            assert s.count(old_text) == 1, (filename, old_text)
            s = s.replace(old_text, new_text, 1)
    p.write_text(s, 'utf-8', newline='')
    print('Embedded image performance module:', filename)
