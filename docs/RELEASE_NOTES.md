# Travel Studio 1.1.1

修复空间相册的鼠标拖动。现在按住左键即可从任意方向查看已生成的模型，松手停在当前角度。

## 下载与启动

[网页版](https://blackkcold.github.io/Travel-Studio/) 可直接使用。离线建模请下载本页的 `Travel-Studio-1.1.1.zip` 或 `.tar.gz`，解压并安装 Node.js 24。Windows 运行 `start.bat`，macOS 运行 `start.command`，Linux 运行 `sh start.sh`。浏览器打开 <http://127.0.0.1:4173>。

发行包包含构建好的应用、深度模型、许可、文档与两份可编辑示例。另附 `Travel-Studio-1.1.1-verification-evidence.zip` 和 `SHA256SUMS.txt`，记录验收证据与归档校验值。升级前建议备份 `.travelstudio` 项目，沿用原本机地址可继续使用当前浏览器存储。

## 交互修复

- 空间、浮岛、十个造型和演示场景共用同一套操作。水平可连续环绕 360°，竖直可以查看顶面与底面。
- 向右拖动时近景跟随鼠标向右移动。放大后拖动灵敏度保持一致。双击或按 0 可回到正面。
- 触碰画布后停止自动运镜和轮播。窗口失去焦点或取消指针操作后，移动鼠标不会继续带动场景。
- 大角度查看时改用高斯自身的颜色。初雪水晶球补齐底座，星环旅人背面加入独立的夜空半球。

## 使用边界

单张照片使用相对深度，无法可靠还原背面。装饰路线和到访连线不提供导航。空间调整在本次相册会话内有效，导出前请确认是否包含其他照片或位置关系。实时地图和搜索需要网络。网页版不提供本机 AI 网关。

## 文档

[使用说明](https://github.com/blackkcold/Travel-Studio/blob/v1.1.1/docs/USER_GUIDE.md) · [空间建模](https://github.com/blackkcold/Travel-Studio/blob/v1.1.1/docs/DEPTH_MODEL.md) · [验收记录](https://github.com/blackkcold/Travel-Studio/blob/v1.1.1/docs/ACCEPTANCE.md) · [更新记录](https://github.com/blackkcold/Travel-Studio/blob/v1.1.1/CHANGELOG.md) · [全部改动](https://github.com/blackkcold/Travel-Studio/compare/v1.1.0...v1.1.1)
