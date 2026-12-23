# Travel Studio 1.6.0

从首页「导入照片」，一张照片即可在本机生成可转动的 3D 场景。先手动选中造型再导入，照片会按该造型打开。也可以点击「体验示例」试转雪山木屋，示例不会进入自己的旅行项目。

## 本次更新

- 首页轮播支持暂停、触摸切换与减少动态效果。旅行地图、地图相纸和项目管理保留独立入口。
- 浮岛和十种艺术造型接入与空间模式相同的 [3D Core](https://github.com/blackkcold/Travel-Studio/blob/v1.6.0/docs/CORE3D.md)。切换造型复用估深结果，导出 PLY 可核对几何来源。
- 整理画质、焦距、取景与导出控件，修复手机横屏主按钮超出首屏和空项目刷新丢失界面偏好的问题。
- 界面使用本地 Noto Sans SC，艺术模板保留 Noto Serif SC。详见 [20 条操作路径复核](https://github.com/blackkcold/Travel-Studio/blob/v1.6.0/docs/STUDIO_FLOWS.md)。

## 下载与启动

[网页版](https://blackkcold.github.io/Travel-Studio/) 可直接使用。离线建模请下载本页的 `Travel-Studio-1.6.0.zip` 或 `.tar.gz`，解压并安装 Node.js 24。Windows 运行 `start.bat`，macOS 运行 `start.command`，Linux 运行 `sh start.sh`。浏览器打开 <http://127.0.0.1:4173>。

发行包包含应用、模型、许可、文档与两份可编辑示例。另附验收证据和 SHA256SUMS.txt。升级前请备份 .travelstudio 项目，沿用原本机地址可继续使用当前浏览器存储。

单图估计的是相对深度。看不见的结构为推断，无法作为测量依据。大角度下可能出现拉伸和缺口。地图与搜索需要网络。[使用与复测指南](https://github.com/blackkcold/Travel-Studio/blob/v1.6.0/docs/SINGLE_PHOTO.md)

本页发行包面向浏览器与桌面本地运行。[原生宿主](https://github.com/blackkcold/Travel-Studio/tree/v1.6.0/native)需另行编译。GPU 和 NPU 的实际分派、兼容性与持续性能需在目标设备验证。
