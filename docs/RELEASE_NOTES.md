# Travel Studio 1.5.0

一张照片即可在本机生成高斯场景。导入照片，打开「空间相册 → 背面与多帧」，从正面转到侧面，检查细杆、屋檐、树冠与山脊的前后关系。

## 本次更新

- 默认启用单图重建。加入局部估深、镜头校正、分层建模和多视角遮挡检查。背面按微缩模型补全，转动时复用同一份几何。
- 七个快捷角度，可隐藏天空或只看原片采样。保留十种造型、微缩舞台、旧版侧面补全和已标定的多帧导入。
- 提供轻量、标准和实验性精细档。精细档尝试多次整图推理，耗时更长，个别照片误差可能增加。
- 可选择推理引擎，导出调用、缓存和回退记录。本地运行包提供 CPU 和 WebGPU 模型。[原生宿主](https://github.com/blackkcold/Travel-Studio/tree/v1.5.0/native)需另行编译。硬件实际分派与持续性能仍需真机复测。

## 下载与启动

[网页版](https://blackkcold.github.io/Travel-Studio/) 可直接使用。离线建模请下载本页的 `Travel-Studio-1.5.0.zip` 或 `.tar.gz`，解压并安装 Node.js 24。Windows 运行 `start.bat`，macOS 运行 `start.command`，Linux 运行 `sh start.sh`。浏览器打开 <http://127.0.0.1:4173>。

发行包包含应用、模型、许可、文档与两份可编辑示例。另附验收证据和 SHA256SUMS.txt。升级前请备份 .travelstudio 项目，沿用原本机地址可继续使用当前浏览器存储。

单图估计的是相对深度。看不见的结构为推断，无法作为测量依据。大角度下可能出现拉伸和缺口。地图与搜索需要网络。[使用与复测指南](https://github.com/blackkcold/Travel-Studio/blob/v1.5.0/docs/SINGLE_PHOTO.md)
