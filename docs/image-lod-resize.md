# KMind 图片清晰度与交互优化（第二、三阶段）

## 用户可见行为

- 节点原生图片单击后出现选择边框和四角手柄。移动鼠标不会取消选择；单击空白或其他节点、Esc 会退出选择。
- 任意角手柄按原比例缩放，对角固定。拖动过程中仅改变图片预览和尺寸提示，松手才提交一次 SET_NODE_IMAGE；不移动的点击不会新增历史。可撤销、重做。
- 选中图片按 Delete（或 Backspace）仅移除图片；未选中图片按 Delete 仍删除节点。Tab / Enter 退出图片选择，保留原有插入子节点 / 同级节点逻辑。文本编辑继续使用原快捷键路由。
- 在已选图片上右键，可恢复默认大小（跟随当前主题）或删除图片。双击仍交由原有原图浏览器。
- 只读不显示可编辑手柄。富文本中有已知尺寸的图片参加动态清晰度优化，单独拖拽富文本图片的尺寸仍属于后续范围。

## 图片分级显示

显示需求 = 图片逻辑尺寸 × 画布缩放 × 设备像素比。按长边取 128 / 256 / 512 / 1024 / 2048 像素分档，高于最高档或原图小于目标时直接用原图。不放大原始像素或修改原始资源。拖动与连续缩放期间保留现有清晰度，视图静止约 150ms 后再请求适合的档位；选中节点优先，失去需求的排队任务和可取消解码阶段跳过。解码完成后再交换，升级失败保留旧预览并自动重试。

缩略图生成优先使用 OffscreenCanvas 的异步 WebP 编码，旧环境退回 DOM canvas。缓存按源内容及档位复用；磁盘缓存升级至 v2 元数据结构，淘汰时只读取 key/大小/时间而非复制所有缩略图。编码缓存限制仍为 128 条 / 16MiB，内存缓存尽量保留可视档位。磁盘旧缓存升级不涉及任何思源文档和资产。GIF、SVG、动画 WebP/APNG 等保持原始显示方式。

| 画布比例 | DPR 1 实际预览 | DPR 2 实际预览 |
|---|---:|---:|
| 50% | 128×96 | 256×192 |
| 100% | 256×192 | 512×384 |
| 200% | 512×384 | 1024×768 |
| 400% | 1024×768 | 1600×1200（原图） |

上表来自 Chromium 使用 1600×1200 原始图片、默认节点图片逻辑尺寸约 133.33×100 的测试。用户修改节点显示尺寸后，实际使用档位也会随之调整。

图片自定义大小使用已有 imageSize.width、height、custom；第一次缩放时附加 originalWidth、originalHeight 记录原始尺寸用于恢复默认大小。旧版自定义大小缺少原始尺寸时，仅在恢复默认大小时解码原图取得。资源地址、字节与第一阶段索引/备份机制不变；未自动启用资源迁移。

## 运行文件与迁移

已通过第一阶段的安装，只需同时更新以下三个文件，不需要重新迁移图片或替换索引笔记本：

- index.js
- app/js/chunk-034978b9.js
- app/js/chunk-37cf6f14.js

如果从未安装第一阶段，还需要采用第一阶段的 app/app.js、app/js/chunk-df089062.js；建议从同一个项目版本一起复制，避免混用运行文件。

## 维护与测试

维护源码：scripts/image-performance.cjs、scripts/image-resize.cjs。重新嵌入时依次执行：

```powershell
python scripts/embed-image-performance.py
python scripts/embed-interaction-performance.py
python scripts/embed-save-performance.py
python scripts/embed-image-resources.py
python scripts/embed-image-resize.py
```

相关回归：

```powershell
python -X utf8 tests/image-lod-resize.browser.py
python -X utf8 tests/image-performance.browser.py
python -X utf8 tests/image-viewport.browser.py
python -X utf8 tests/image-interaction.browser.py --cases url-native,url-rich,embedded-native,embedded-rich
```

两套发布引擎均以 Chromium 实测 50/100/200/400% 及 DPR 1/2 档位、连续缩放、失败重试、四角命中（含思源容器 z-index 7）、不同画布比例下缩放、取消、不动不记历史、右键恢复、仅删图、撤销、Tab/Enter、原图查看事件、节点删除与只读；同时验证富文本已知尺寸图片。真实思源客户端、用户实际大图数据和跨设备同步仍需实机验证。性能基准的合成图片用于回归，不代表承诺所有文档均达到固定帧率；尤其未迁移的 Base64 富文本仍可能造成折叠展开的单帧延迟。



## 本轮性能抽样

折叠 13 张合成大图的分支，使用第一阶段通过实机测试的工作副本作为基线，统计展开动作附近最长帧间隔（毫秒，单次 Chromium 抽样）：

| 存储方式 | 第一阶段 | 第二、三阶段 |
|---|---:|---:|
| 图片地址：原生节点 | 50.1 | 18.8 |
| 图片地址：富文本 | 50.1 | 25.0 |
| Base64 内嵌：原生节点 | 56.2 | 74.9 |
| Base64 内嵌：富文本 | 99.9 | 100.1 |

图片地址场景展开时的单帧阻塞有改善；未迁移的 Base64 场景仍存在阻塞，部分抽样甚至退化，不应宣称已完全解决。合成的 100 张原生图片场景仅请求可视区域及邻近的 10 张；120 张富文本图片场景仅请求 11 张。100 张全部强制可视时，异步编码全部使用浏览器的 OffscreenCanvas 路径；首轮所有缩略图加载可能需要约 3.5 秒，但逐步显示而且不会等待全部完成再允许操作。完整 13 图抽样结果见 docs/image-lod-resize-benchmark.json。
