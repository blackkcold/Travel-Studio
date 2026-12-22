# Travel Studio 1.1.0

导入一张旅行照片，生成可以转动的三维高斯场景。打开「空间相册 → 探索造型」查看十款作品，点「调整」选取构图和效果。

## 下载与启动

[网页版](https://blackkcold.github.io/Travel-Studio/) 可直接使用。离线建模请下载本页的 `Travel-Studio-1.1.0.zip` 或 `.tar.gz`，解压并安装 Node.js 24。Windows 运行 `start.bat`，macOS 运行 `start.command`，Linux 运行 `sh start.sh`。浏览器打开 <http://127.0.0.1:4173>。

发行包包含构建好的应用、深度模型、许可、文档与两份可编辑示例。另附 `Travel-Studio-1.1.0-verification-evidence.zip` 和 `SHA256SUMS.txt`，记录验收证据与归档校验值。升级前建议备份 `.travelstudio` 项目，沿用原本机地址可继续使用当前浏览器存储。

## 本版功能

- **空间相册**　无需 GPS。每张照片在本地逐张建模，可旋转、缩放、比较原图和切换造型。支持导出 PNG、六秒运镜视频和高斯 PLY。
- **十种造型**　纸雕、雪景、水面、折扇、地形、胶片、花窗、积木、极光与星环均可单独调整，支持重新取景。地形和胶片可选用已确认的到访点与相邻照片。
- **观看与细节**　默认静止，触碰即可停止可选的水平运镜。空间和浮岛主体使用照片纹理还原细节。
- **地图相纸**　相较上一正式版增加描边、相纸与横竖翻面视频。静态网页版支持地图、编辑和导出。

## 使用边界

单张照片使用相对深度，无法可靠还原背面。装饰路线和到访连线不提供导航。空间调整在本次相册会话内有效，导出前请确认是否包含其他照片或位置关系。实时地图和搜索需要网络。网页版不提供本机 AI 网关。

## 文档

[使用说明](https://github.com/blackkcold/Travel-Studio/blob/v1.1.0/docs/USER_GUIDE.md) · [空间建模](https://github.com/blackkcold/Travel-Studio/blob/v1.1.0/docs/DEPTH_MODEL.md) · [验收记录](https://github.com/blackkcold/Travel-Studio/blob/v1.1.0/docs/ACCEPTANCE.md) · [更新记录](https://github.com/blackkcold/Travel-Studio/blob/v1.1.0/CHANGELOG.md) · [全部改动](https://github.com/blackkcold/Travel-Studio/compare/v1.0.0...v1.1.0)
