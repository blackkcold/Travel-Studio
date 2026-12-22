# Travel Studio 1.2.0

把一张照片做成可环绕的微缩舞台，也可以从一组已标定的机位重建立体场景。

## 上手试试

- 导入照片后打开「空间相册 → 背面与多帧」。侧面补全默认启用。选择「微缩舞台」可查看有厚度的侧壁、底座和山景背板。
- 在「预览 3D 浮岛 → 全部场景 → 单图背面与多帧建模」选择「灯塔 · 18 帧」，拖动环绕，或用自己的 [.tsmv 采集包](https://github.com/blackkcold/Travel-Studio/blob/v1.2.0/docs/MULTIVIEW.md)。支持轻量建模和可选的颜色精修。
- 保留原有十种造型、浮岛和连续旋转。可导出 PNG、6 秒运镜短片与 PLY。

## 下载与启动

[网页版](https://blackkcold.github.io/Travel-Studio/) 可直接使用。离线建模请下载本页的 `Travel-Studio-1.2.0.zip` 或 `.tar.gz`，解压并安装 Node.js 24。Windows 运行 `start.bat`，macOS 运行 `start.command`，Linux 运行 `sh start.sh`。浏览器打开 <http://127.0.0.1:4173>。

发行包包含构建好的应用、深度模型、许可、文档与两份可编辑示例。另附 `Travel-Studio-1.2.0-verification-evidence.zip` 和 `SHA256SUMS.txt`，记录验收证据与归档校验值。升级前建议备份 `.travelstudio` 项目，沿用原本机地址可继续使用当前浏览器存储。

## 适用范围

多帧输入需要相机位姿、内参和对齐深度。普通照片或视频需先在外部处理。采集包只在本次会话中使用，请单独保留。舞台和曲面属于艺术补全，不能作为未拍摄面的测量依据。精修只调整颜色，重叠不足时仍可能模糊或重影。在线地图与搜索需要网络。
