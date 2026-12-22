# 保存与同步性能优化

本轮根据用户提供的 Trace-20261222T195820.json 定位。约 52 秒的录制中，主线程有 83 次超过 50ms 的任务，最长约 982ms。保存序列化、Blob 构造、状态 JSON 合并、广播均有显著成本。累计调用耗时不能解释为单次展开耗时，嵌套调用也不能相加。

## 实现

- 新增 `scripts/save-performance.cjs`，通过 `scripts/embed-save-performance.py` 嵌入插件入口、独立页面入口和编辑器 UI。
- Vuex 增加私有、冻结的对象快照；元数据更新直接合并 view/layout/theme，完整 getter 返回独立的可变副本。字符串共享，不复制图片字节。旧的 JSON 初始化入口继续可用；需要完整字符串的界面通过 `kmindDocumentJson` getter 获取。
- 视角更新不再调用引擎 getData、JSON.parse/stringify，也不记录内容历史或广播整图。后台仍将视角持久化到兼容的完整 .kmind 文件，未引入旁路文件格式。
- 每个实际文件路径共用一个写入队列。自动保存等待 450ms，连续请求最长等待 1500ms；写入中只保留最新待写版本。手动保存立即刷新队列，等待之前写入完成再写最新版本，成功提示仍要求后端确认。
- Worker 执行完整 JSON 转换和 Blob 构造。相同内容版本仅首次传入图片树，后续只传元数据。Worker 最多保留 4 个内容版本，换版本时清理缓存；浏览器拒绝 Worker 或线程失败时回退到原线程转换。
- 内容变更立即更新内存和保存队列，连续编辑合并历史文件生成及同步广播。广播复用文件转换结果；撤销/重做的引擎历史保持即时。同步保留原有消息格式和接收目标兼容逻辑。
- 销毁编辑器时解除保存监听，处理最后待同步内容，立即启动待保存任务；页面退出同样刷新队列。强制终止进程不能保证异步磁盘写入完成，Ctrl+S 仍提供确认写入的途径。

## 浏览器验证

`tests/save-performance.browser.py` 使用真实 Chromium、发行包中的 Vuex、保存后端、编辑器事件处理器和实际 Worker。思源文件 API 使用可校验 Blob 的替身，不写入用户笔记。场景含 13 张嵌入 JPEG（约 23MB JSON），三轮拖动/缩放元数据更新、连续 10 次编辑。基线是本轮修改前的第三轮运行包，不是最初仓库版本。

| 指标 | 本轮前 | 本轮后（插件入口） |
| --- | ---: | ---: |
| 视角操作最长帧间隔 | 318.7 ms | 14.0 ms |
| 连续编辑最长帧间隔 | 481.2 ms | 43.7 ms |
| 连续 10 次编辑的文件写入 | 10 | 1 |
| 三轮视角操作的文件写入 | 3 | 3 |

独立页面入口同场景通过：视角最长帧间隔 6.4ms、连续编辑最长帧间隔 50.0ms，10 次编辑合并为 1 次写入。两种入口均使用 Worker，未触发回退；初始内容和最终编辑内容各传一次完整图片树，三轮视角更新只传元数据。最后保存的节点、图片完整字节、视角及同步消息均校验一致，手动保存包含最新内容。

这些是保存链路隔离测试的结果，不等同于真实思源完整界面的帧率。图片展开、解码和绘制仍有独立成本，实际导图需迁移后复验。

## 回归及复现

- `node tests/save-performance.cjs`：100 次元数据变更不做全量 JSON 转换、快照隔离、30 请求合一、写入顺序、手动等待/失败、Worker 启动和运行失败回退、关闭同步、共享路径排队。
- 所有现有 `.cjs` 回归通过，包括快捷键、文本样式、最近图标、手动保存和启动恢复。
- `tests/image-interaction.browser.py --cases url-rich,embedded-rich`：前几轮图片呈现、导出原图、折叠展开、撤销重做回归通过。该测试保留代表性同步保存适配器，不代表本轮完整保存链路，结果与上表分开记录。
- 四个运行文件通过 `node --check`，三个嵌入脚本重复执行结果一致，`git diff --check` 通过。
- 浏览器测试依赖 Python playwright/Pillow、Chrome。保存性能测试基线默认取临时目录 `kmind-phase3-save-baseline/index.js`；该副本不进入版本库，缺失时须先用本轮前运行包恢复。

更新发行包的顺序：

```powershell
python scripts/embed-image-performance.py
python scripts/embed-interaction-performance.py
python scripts/embed-save-performance.py
```

## 迁移

从 `E:\VsCode Projects\kmind-plugin` 同步以下四个文件，完整退出并重启思源：

- `index.js`
- `app/app.js`（本轮新增修改，负责独立页面的保存与状态处理）
- `app/js/chunk-034978b9.js`
- `app/js/chunk-df089062.js`

仅修改开发项目，没有覆盖已安装插件，没有修改用户导图，没有执行 Git 提交。
