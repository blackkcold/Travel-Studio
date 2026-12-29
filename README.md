# Travel Studio

[![Quality](https://github.com/blackkcold/Travel-Studio/actions/workflows/quality.yml/badge.svg)](https://github.com/blackkcold/Travel-Studio/actions/workflows/quality.yml) [![Release](https://img.shields.io/github/v/release/blackkcold/Travel-Studio)](https://github.com/blackkcold/Travel-Studio/releases/latest) [![Pages](https://github.com/blackkcold/Travel-Studio/actions/workflows/pages.yml/badge.svg)](https://blackkcold.github.io/Travel-Studio/) [![MITNC-1.0](https://img.shields.io/badge/license-MITNC--1.0-blue.svg)](LICENSE)

**把旅行照片做成立体相册、地图相纸和可编辑的行程作品。** 在浏览器里导入照片，拖动视角，看看近处的木屋和远处的山如何错开。没有 GPS 也能开始。

[直接体验](https://blackkcold.github.io/Travel-Studio/) · [下载桌面运行包](https://github.com/blackkcold/Travel-Studio/releases/latest) · [使用说明](docs/USER_GUIDE.md) · [English](README.en.md)

## 适合哪些旅行创作场景

- 从一张普通旅拍照片开始制作可环绕的立体相册，查看深度估算和遮挡补全的边界。
- 制作旅行足迹地图与艺术相纸；没有 GPS 的照片也可以先导入，再补充旅行信息。
- 将作品导出为图片、短视频或适用的点云文件；电脑或手机浏览器在本机处理照片。具体格式和硬件要求见 [使用说明](docs/USER_GUIDE.md) 与 [单图重建](docs/SINGLE_PHOTO.md)。

## 1.6.0 · 3D 创作首页

首页选择「导入照片」即可建模，不需要地点。先点一张造型预览再导入，照片会用选中的造型打开。也可以用「体验示例」试转雪山木屋，示例不会写入自己的旅行项目。

| 示例原图 | 空间重建 | 浮岛 | 星环旅人 |
| --- | --- | --- | --- |
| ![生成的雪山木屋](public/showcase/photo.webp) | ![空间](public/showcase/space.webp) | ![浮岛](public/showcase/island.webp) | ![星环](public/showcase/orbit.webp) |

「空间」、浮岛和十种艺术造型共用 [3D Core](docs/CORE3D.md) 的原片采样与结构补全。不同材质有各自的几何约束，背面为推断。可在「立体建模」修改画质、检查推理记录，或在首页「设置」关闭轮播。界面使用本地 Noto Sans SC 字体。参见 [20 个操作场景](docs/STUDIO_FLOWS.md)。

## 一张照片生成可环绕的立体场景

导入一张照片后自动打开空间相册。先看预览，再检查局部精修、前后遮挡和推断结构。可选轻量、标准或精细。电脑与手机按本机能力选择推理后端。参见[使用步骤和精度边界](docs/SINGLE_PHOTO.md)与[硬件加速](docs/GPU_ACCELERATION.md)。

在「背面与多帧」中用 7 个固定角度检查轮廓，切换「仅原片采样」核对自动补全，也可手动校正等效焦距。标准档仍为常规选择，精细档属于实验功能。导出本次推理记录可核对实际运行库、回退与耗时。网页和桌面包使用浏览器，原生加速需[单独构建宿主](native/README.md)。

## 转到照片背面

![同一张谷仓照片的微缩舞台，水平角 35°、90° 和 135°](public/scenes/miniature.webp)

打开「空间相册 → 背面与多帧」。默认选择「单图重建」。旧版的「侧面补全」仍可选。选择「微缩舞台」，可将照片做成浅浮雕，转过木质侧壁，背面是根据照片色彩和轮廓绘制的山景。

想看完整环拍，从「体验示例 → 立体建模 → 多帧」载入 **灯塔 · 18 帧**。也可导入[带相机位姿和深度的 .tsmv 采集包](docs/MULTIVIEW.md)，在本机融合、精修和导出。

## 用同一张照片试十种造型

| 落日剧场 | 初雪水晶球 | 镜湖暮色 | 金箔折扇 | 地形手记 |
| :---: | :---: | :---: | :---: | :---: |
| ![落日剧场](public/scenes/theatre.webp) | ![初雪水晶球](public/scenes/globe.webp) | ![镜湖暮色](public/scenes/tide.webp) | ![金箔折扇](public/scenes/fan.webp) | ![地形手记](public/scenes/atlas.webp) |

| 弧光底片 | 玫瑰花窗 | 积木山谷 | 极光长夜 | 星环旅人 |
| :---: | :---: | :---: | :---: | :---: |
| ![弧光底片](public/scenes/filmstrip.webp) | ![玫瑰花窗](public/scenes/cathedral.webp) | ![积木山谷](public/scenes/voxel.webp) | ![极光长夜](public/scenes/silk.webp) | ![星环旅人](public/scenes/orbit.webp) |

[样片来源与渲染说明](docs/DEPTH_MODEL.md#样片) · 以上十张为早期谷仓样片。当前版本的造型预览使用雪山木屋。

1. 在首页点击「导入照片」。每张照片在本机自动建立独立的三维高斯场景。
2. 在「空间相册」选择「空间」「浮岛」或「选择造型」。点「调整」改变取景、风雪、光幕或星环角度。画面默认静止。按住鼠标左键或单指拖动，近景跟着手走。左右可连续旋转 360°，上下可看顶面和底面。松手即停，双击复位。
3. 导出 PNG、6 秒运镜视频或高斯 PLY。单张照片适合小角度观察，遮挡的背面可能不完整。PLY 不包含高清照片纹理和屏幕滤镜。

## 色彩标本

在首页或工作区打开「色彩标本」，从原片提取最多五个色彩，点按画面替换任意色块。支持独立横幅、竖幅 PNG 和浏览器本机草稿。无需地点或模型。参见[使用和验收说明](docs/COLOR_SPECIMEN.md)。

## 旅行与创作

| 功能 | 可以做什么 |
| --- | --- |
| 旅行地图 | 从 EXIF 读取拍摄地，补录地点，保留重访，按日期、距离筛选，在矢量地图、建筑与地形中浏览行程 |
| 地图相纸 | 把路网或地形融入照片，保留前景、描出天际线，导出横竖相纸和翻面视频 |
| 图文排版 | 用 6 个模板家族、12 种结构排版。调整照片、文字和地图，锁定位置、撤销编辑、导出图片或印刷文件 |
| 保存与迁移 | 浏览器自动保存，用 `.travelstudio` 备份完整项目或单件作品。网页版和本机地址的存储相互独立 |

## 开始使用

**网页**　[直接打开](https://blackkcold.github.io/Travel-Studio/)，无需账号或付费密钥。三维预览需要 WebGL 2，首次建模加载约 27 MB 的深度模型。在线地图和地点搜索需要网络。

**本机**　下载并解压 [最新发行包](https://github.com/blackkcold/Travel-Studio/releases/latest)，安装 Node.js 24。在 Windows 运行 `start.bat`，macOS 运行 `start.command`，Linux 运行 `sh start.sh`，然后访问 <http://127.0.0.1:4173>。发行包包含已校验的深度模型，可离线建模。

**隐私**　空间建模在设备上完成。导出的项目包包含原图和位置信息。使用到访连线或相邻照片时，请在分享前检查画面。可选 AI 需要[本机网关和单独授权](docs/DEPLOYMENT.md)，静态网页版不包含网关。

## 从源码运行

```sh
npm ci
bash scripts/prepare-depth.sh
npm run build
npm start
```

### 开发与验证

```sh
npm run check
npm run licenses -- --check
export TRAVEL_DEPTH_MODEL=public/models/depth-anything-v2-small-uint8.onnx
npm test
npx playwright install chromium
npm run test:e2e
npm run build
npm run test:studio
```

[空间建模](docs/DEPTH_MODEL.md) · [几何与补全](docs/geometry15.md) · [30 组精度对照](docs/compute15.md) · [架构](docs/ARCHITECTURE.md) · [项目格式](docs/FORMAT.md) · [扩展](examples/extensions) · [验收范围](docs/ACCEPTANCE.md) · [更新记录](CHANGELOG.md)

本仓库原创项目内容采用 [MITNC-1.0](LICENSE)（`LicenseRef-MITNC-1.0`），属于源码可用（source-available），并非 OSI 认可的开源许可。历史版本保留其原有许可；第三方组件和独立授权材料继续适用其原许可。

[项目许可](LICENSE) · [第三方许可](docs/THIRD_PARTY_NOTICES.md) · [地图与服务来源](docs/PROVIDERS.md) · [深度模型许可](public/models/NOTICE.txt)
