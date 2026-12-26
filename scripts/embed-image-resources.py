"""Embed verified automatic resource migration into the shipped desktop/widget Vue and engine chunks."""
from pathlib import Path
import re
root=Path(__file__).resolve().parents[1]
service=(root/'scripts/image-resources.cjs').read_text('utf-8-sig').replace('module.exports = createImageResources;', 'module.exports = createImageResources(globalThis);')
module='"kmind-image-resources":function(module){\n'+service+'\n},'
marker='\n/* end kmind image resources module */'
def once(s,old,new,filename):
    assert s.count(old)==1,(filename,old[:150],s.count(old))
    return s.replace(old,new,1)
for filename in ['index.js','app/js/chunk-df089062.js','app/js/chunk-034978b9.js']:
    p=root/filename;s=p.read_text('utf-8')
    ui=filename!='app/js/chunk-034978b9.js'
    engine=filename!='app/js/chunk-df089062.js'
    exists='"kmind-image-resources":function(module){' in s
    if ui:
        if exists:
            a=s.index('"kmind-image-resources":function(module){');b=s.index(marker,a)+len(marker);s=s[:a]+s[b:]
        anchor='return o(o.s="7d0e")}({' if filename=='index.js' else '"chunk-df089062"],{'
        at=s.index(anchor)+len(anchor);s=s[:at]+module+marker+s[at:]
    if ui and not exists:
        s=once(s,'const kmindSavePerformance=n("kmind-save-performance");' if filename=='app/js/chunk-df089062.js' else '"5fca":function(e,t,n){"use strict";const kmindSavePerformance=n("kmind-save-performance");',
            ('const kmindSavePerformance=n("kmind-save-performance");' if filename=='app/js/chunk-df089062.js' else '"5fca":function(e,t,n){"use strict";const kmindSavePerformance=n("kmind-save-performance");')+'const kmindImageResources=n("kmind-image-resources");',filename)
        s=once(s,'bindSaveEvent(){this.kmindSaveDataHandler=', 'bindSaveEvent(){kmindImageResources.bind(this,an,kmindSavePerformance,Object(n("1e48")["a"])());this.kmindSaveDataHandler=',filename)
        s=once(s,'beforeDestroy(){kmindSavePerformance.disposeEditor(this);','beforeDestroy(){kmindImageResources.dispose(this);kmindSavePerformance.disposeEditor(this);',filename)
        s=once(s,'if(this.kmindManualSaving)return false;','if(kmindImageResources.isBusy(this)){this.$message.info("图片资源正在写入或迁移，请完成后再保存");return false;}if(this.kmindManualSaving)return false;',filename)
        vm,el=('e','t') if filename=='index.js' else ('t','e')
        s=once(s,vm+'.showMoreBtn?', '('+vm+'.showMoreBtn||kmindImageResources.supported('+vm+'.injectConfig.type))?',filename)
        old=el+'("ToolbarNodeBtnList",{attrs:{dir:"v",list:'+vm+'.verticalList},nativeOn:{click:function('+el+'){'+vm+'.popoverShow=!1}}}),'
        new=old+','.join('kmindImageResources.supported('+vm+'.injectConfig.type)?'+el+'("div",{staticClass:"toolbarBtn",staticStyle:{width:"100%","margin-right":"0",cursor:"pointer"},on:{click:()=>{'+vm+'.popoverShow=!1;'+vm+'.$bus.$emit("'+event+'")}}},['+el+'("span",{staticClass:"text"},['+vm+'._v("'+label+'")])]):'+vm+'._e()' for event,label in [('kmindResourcesMigrate','优化当前导图图片'),('kmindResourcesRestore','恢复图片迁移备份')])+','
        s=once(s,old,new,filename)
        for old,new in [('{name:"专有文件",type:"kmind",icon:"iconwenjian",desc:"KMind私有格式，可用于再次导入"}', '{name:"完整导图",type:"kmind",icon:"iconwenjian",desc:"将本地图片重新内嵌，可在其他工作空间导入"}'), ('{name:"Dedicated file",type:"kmind",icon:"iconwenjian",desc:"KMind private format, can be used for re import."}', '{name:"Complete map",type:"kmind",icon:"iconwenjian",desc:"Embeds local images for import into another workspace."}'), ('{name:"專用檔案",type:"kmind",icon:"iconwenjian",desc:"KMind私有格式，可用于再次導入"}', '{name:"完整導圖",type:"kmind",icon:"iconwenjian",desc:"將本地圖片重新內嵌，可在其他工作空間匯入"}')]:
            s=once(s,old,new,filename)
        # Use the existing KMind file option as the self-contained export.
        m=re.search(r'downloadKmind\(\)\{this\.\$bus\.\$emit\("getMindMapData",async \w+=>\{const .*?URL\.revokeObjectURL\(\w+\)\}\)\}',s)
        assert m,filename
        s=s[:m.start()]+'downloadKmind(){this.$bus.$emit("getMindMapData",async data=>{try{await kmindImageResources.download({...this.$store.getters.mindMapFullDataWithConfig,...data},this.fileName);this.$message.success("完整导图已导出")}catch(error){this.$message.error(String(error.message||error))}})}'+s[m.end():]
        s=once(s,'"subKMind"!==this.exportType&&this.$notify.info', '"subKMind"!==this.exportType&&"kmind"!==this.exportType&&this.$notify.info',filename)
        # Existing upload dialog already shows the local preview before confirm.
        old='this.activeNodes.forEach(n=>{n.setImage({url:'+('t||"none",title:this.imgTitle,width:e.width||100,height:e.height||100' if filename=='index.js' else 'e||"none",title:this.imgTitle,width:t.width||100,height:t.height||100')+'})}),this.cancel()'
        url='t' if filename=='index.js' else 'e'
        new='const kmindTargets=[...this.activeNodes],kmindTitle=this.imgTitle,kmindMap=kmindTargets[0]&&kmindTargets[0].mindMap;if(kmindMap&&kmindMap.opt.kmindShouldPrepareImage&&kmindMap.opt.kmindShouldPrepareImage('+url+')){const initialImage=this.img,initialUrl=this.imgUrl,previous=kmindTargets.map(node=>node.getData("image"));'+url+'=await kmindMap.opt.kmindPrepareImage('+url+');if(!this.dialogVisible||this.img!==initialImage||this.imgUrl!==initialUrl||!kmindTargets.every((node,i)=>node.group&&node.group.node&&node.group.node.isConnected&&node.getData("image")===previous[i]))return;}'+old.replace('this.activeNodes.forEach','kmindTargets.forEach').replace('title:this.imgTitle','title:kmindTitle')
        s=once(s,old,new,filename)
        s=once(s,",const kmindTargets=",";const kmindTargets=",filename)
    if engine and '/* KMIND_RESOURCE_PASTE */' not in s:
        if filename=='index.js':
            old='this.activeNodeList.length>0&&this.activeNodeList.forEach(t=>{this.mindMap.execCommand("SET_NODE_IMAGE",t,{url:e.url,title:"",width:e.size.width,height:e.size.height})})'
            target='e'
        else:
            old='this.activeNodeList.length>0&&this.activeNodeList.forEach(e=>{this.mindMap.execCommand("SET_NODE_IMAGE",e,{url:t.url,title:"",width:t.size.width,height:t.size.height})})'
            target='t'
        # Capture the target before any async resource upload; don't redirect a paste to a different node.
        new='/* KMIND_RESOURCE_PASTE */await (async()=>{const targets=[...this.activeNodeList],map=this.mindMap;if(!map.opt.kmindShouldPrepareImage||!map.opt.kmindShouldPrepareImage('+target+'.url)){'+old+';return;}const previous=targets.map(node=>node.getData("image"));if(targets.length)'+target+'.url=await map.opt.kmindPrepareImage('+target+'.url);targets.forEach((node,i)=>{if(!map.opt.readonly&&node.group&&node.group.node&&node.group.node.isConnected&&node.getData("image")===previous[i])map.execCommand("SET_NODE_IMAGE",node,{url:'+target+'.url,title:"",width:'+target+'.size.width,height:'+target+'.size.height})})})()'
        s=once(s,old,new,filename)
    if ui:
        # Explicit save can also be the first successful save of an imported/edited map.
        old='const data=this.mindMap.getData(true);'
        if 'this.kmindResourcesRecordEdit?.(data);' not in s:
            s=once(s,old,old+'this.kmindResourcesRecordEdit?.(data);',filename)
        # Reactive status in More; retry is available in addition to manual migration.
        vm,el=('e','t') if filename=='index.js' else ('t','e')
        if 'kmindResourcesRetry")' not in s:
            anchor=el+'("ToolbarNodeBtnList",{attrs:{dir:"v",list:'+vm+'.verticalList},nativeOn:{click:function('+el+'){'+vm+'.popoverShow=!1}}}),'
            extra='kmindImageResources.supported('+vm+'.injectConfig.type)&&'+vm+'.$store.state.kmindImageResourceStatus?'+el+'("div",{staticClass:"toolbarBtn",staticStyle:{width:"100%","margin-right":"0","white-space":"normal"}},['+el+'("span",{staticClass:"text"},['+vm+'._v('+vm+'.$store.state.kmindImageResourceStatus)])]):'+vm+'._e(),'
            extra+='kmindImageResources.supported('+vm+'.injectConfig.type)&&'+'['+'"图片优化未完成，可重试","导图保存失败，可重试"'+'].includes('+vm+'.$store.state.kmindImageResourceStatus)?'+el+'("div",{staticClass:"toolbarBtn",staticStyle:{width:"100%","margin-right":"0",cursor:"pointer"},on:{click:()=>{'+vm+'.popoverShow=!1;'+vm+'.$bus.$emit("kmindResourcesRetry")}}},['+el+'("span",{staticClass:"text"},['+vm+'._v("重试图片优化")])]):'+vm+'._e(),'
            s=once(s,anchor,anchor+extra,filename)
        s=s.replace(vm+'.$store.state.kmindImageResourceStatus==="图片优化未完成，可重试"','["图片优化未完成，可重试","导图保存失败，可重试"].includes('+vm+'.$store.state.kmindImageResourceStatus)')
    if filename=='index.js':
        # Use the native global settings form and persisted global.kmindconf.
        if 'autoOptimizeImageResources:!0' not in s:
            s=once(s,'newKmindAutoZenMode:!0,','autoOptimizeImageResources:!0,newKmindAutoZenMode:!0,',filename)
        if 'expression:"config.autoOptimizeImageResources"' not in s:
            anchor='t("el-form-item",{attrs:{label:e.t("globalConfig.autoReadOnlyMode")}},[t("el-switch",{model:{value:e.config.openKmindAutoReadOnlyMode,callback:function(t){e.$set(e.config,"openKmindAutoReadOnlyMode",t)},expression:"config.openKmindAutoReadOnlyMode"}})],1)'
            extra=',t("el-form-item",{attrs:{label:e.t("globalConfig.autoOptimizeImageResources")}},[t("el-switch",{model:{value:!1!==e.config.autoOptimizeImageResources,callback:function(t){e.$set(e.config,"autoOptimizeImageResources",t)},expression:"config.autoOptimizeImageResources"}})],1)'
            s=once(s,anchor,anchor+extra,filename)
            s=once(s,'"autoReadOnlyMode":"自动进入只读模式"','"autoReadOnlyMode":"自动进入只读模式","autoOptimizeImageResources":"自动优化图片资源"',filename)
            s=once(s,'"autoReadOnlyMode":"Auto Enter Read-only Mode"','"autoReadOnlyMode":"Auto Enter Read-only Mode","autoOptimizeImageResources":"Automatically optimize image resources"',filename)
    p.write_text(s,'utf-8',newline='');print('Embedded resource separation:',filename)

