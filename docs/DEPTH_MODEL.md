# 单张照片的空间重建

每张照片在浏览器的后台线程中单独推理。Depth Anything V2 Small 输出相对逆深度，数值越大，物体越近。空间场景使用照片颜色和深度图生成高斯，不需要 GPS 或多张重叠照片。不同照片的深度没有统一的米制尺度。大角度旋转可能暴露遮挡空洞，镜面、玻璃、细枝和天空边缘容易出现误差。

## 模型与隐私

- [Depth Anything V2 作者说明](https://github.com/DepthAnything/Depth-Anything-V2#license)和 [ONNX Community 的 Small 量化转换](https://huggingface.co/onnx-community/depth-anything-v2-small/tree/4472b7362082ad9968fee890ca0f1e5aca36b93d)均标注 Apache-2.0。其他尺寸的模型许可不同。
- [固定版本的 model_quantized.onnx](https://huggingface.co/onnx-community/depth-anything-v2-small/resolve/4472b7362082ad9968fee890ca0f1e5aca36b93d/onnx/model_quantized.onnx) 为 27,258,801 字节。使用前校验长度和 SHA-256，摘要为 `fcf51f1b230362b28690bb9d1809bf0431f29cad20534e3f589bd7285547f20d`。
- 依次检查浏览器缓存、同源 `models/depth-anything-v2-small-uint8.onnx`、上述固定下载地址。外部请求只获取权重，不附带凭据、来源页面、照片、位置或深度图。端侧推理无需 API 密钥。清除站点数据或更换浏览器后可能需要重新下载。
- 模型下载受限时，可导入上方原始 ONNX 文件。浏览器不允许持久缓存时，手动载入的模型仅供当前工作线程使用。也可以将文件重命名为 `depth-anything-v2-small-uint8.onnx`，构建前放到 `public/models/`，或在本地构建完成后放到 `dist/models/`。若再分发权重，请附上[许可证及适用声明](https://github.com/DepthAnything/Depth-Anything-V2/blob/main/LICENSE)。

## 处理与验证

使用 ONNX Runtime Web 的单线程 WASM 后端。为控制注意力矩阵占用，照片按原比例缩放到长边 518 像素，边缘填充到 14 的整数倍。采用[转换仓库的 RGB 归一化参数](https://huggingface.co/onnx-community/depth-anything-v2-small/blob/4472b7362082ad9968fee890ca0f1e5aca36b93d/preprocessor_config.json)。预测后去除填充，裁掉两端各 0.5% 的极端值，再映射到 0 至 1。无有效输出时标记失败，不以固定深度替代。

浏览器需要 HTTPS 或本机地址、WebAssembly SIMD、OffscreenCanvas 和 Web Crypto。自托管时允许同源 Worker 编译 WebAssembly，按 `application/wasm` 提供运行时文件。

默认单元测试无需联网。若已下载上述权重，可执行真实 CPU 推理测试。

```sh
TRAVEL_DEPTH_MODEL=/path/to/model_quantized.onnx npm test -- tests/depth.test.ts
```

## 使用空间相册

1. 在工作台、空间相册或拖放区域导入照片。每张成功入库的照片都会排队。旧项目和导入的项目包也会补建。可在顶部查看完成数量，暂停或重试。打开某张待处理的照片会提高它在队列中的顺序。
2. “空间”保留原图构图，适合小范围移动视点。“浮岛”基于同一张深度图重新塑形，用照片颜色生成地层与天空笔触，适合有清晰前景和天际线的风景。导入照片后点击“探索造型”，可选落日剧场、初雪水晶球、镜湖暮色、金箔折扇、地形手记、弧光底片、玫瑰花窗、积木山谷、极光长夜和星环旅人。切换造型复用每张照片的深度数据，按需生成不同的三维几何。等高线、默认路线、天体、水面与天气为艺术装饰。两座内置示例岛由程序绘制，需导入照片才能使用十种造型。
3. 拖动转动视角，双指或滚轮缩放，双击复位。左右方向键切换照片，Shift 加左右方向键转动，方向键上下俯仰，0 复位。预览默认静止。手动选择“微动”或“舒展”后相机只水平摆动，不改变焦距与俯仰。触碰画布、滚轮缩放或启用系统减弱动态效果时停止运镜。可打开原图对比，或回到带有坐标的拍摄地点。
4. 原色、油彩、星尘和蓝晒共用几何。导出 PNG（长边 2560）或 6 秒运镜视频（长边 1440，24 fps）会保留当前风格。视频默认使用水平微动，选中舒展后使用更大幅度。视频需要 WebCodecs，优先使用 MP4 / H.264，其次 WebM / VP9 或 VP8。模型下载可独立于 WebGL 2 预览使用。

## 模型与渲染

- 以原照片的资源摘要为键，将归一化深度量化为 16 位数值保存在本机 IndexedDB。批量导入使用单个推理会话，逐张创建高斯，空闲后释放推理线程。相册切换时可用深度图与本机照片重建高斯。存储空间不足时，本次会话暂存深度。原始照片与项目格式保持不变，项目包不携带深度缓存与模型权重。
- 对相机内参做近似估计，将每个采样点反投影到相机空间。局部表面方向决定高斯的旋转和三个轴向尺度。沿遮挡边缘补一层背景样本以减少小视差空洞。近邻的颜色无法提供被挡住的真实细节。不同照片各自成景，不合并为一个可自由穿行的环境。
- WebGL 2 预览用投影雅可比矩阵将三维高斯协方差投到屏幕上，按视深从远到近做透明度混合。空间与浮岛的主体区额外按高斯表面重投影照片纹理，按投影尺寸采样多级纹理，保留屋檐、枝叶等细节。其他十种造型用其自身的高斯颜色表达材质。所有造型都可导出二进制 PLY，包含位置、零阶球谐颜色、不透明度、对数尺度和旋转四元数。文件采用相机坐标（右、下、前），空间模式附带近似内参。PLY 不含照片纹理、屏幕效果和 EXIF，但几何和颜色可以重现画面，分享时请注意隐私。
- [Spark](https://github.com/sparkjsdev/spark) 提供已有高斯模型的渲染能力。此处直接实现投影、笔触和场景渲染，以复用应用的导出画布。[Apple SHARP 权重许可](https://github.com/apple/ml-sharp/blob/main/LICENSE_MODEL)限制了产品开发用途，本项目未集成其权重。

运行完整相册浏览器测试前安装 Chromium 并指定权重路径。测试会阻止对外请求，在本机完成真实推理、切换和高斯文件回读。

```sh
TRAVEL_DEPTH_MODEL=/path/to/model_quantized.onnx npx playwright test tests/spatial.e2e.spec.ts
```

## 调整造型

选择造型后点「调整」。金框对应照片与深度图的共同取景范围，先提高裁去比例，再左右或上下移动。点「应用调整」重新生成当前造型。点「恢复默认」再应用可重置。本次打开空间相册期间，各照片、各造型独立记忆调整。退出后不写入项目，成品请直接导出。

| 造型 | 可调参数 | 说明 |
| --- | --- | --- |
| 落日剧场 | 纸雕层次 | 改变分层间距、切边与投影 |
| 初雪水晶球 | 风雪浓度 | 改变积雪厚度、雪片与冷暖 |
| 镜湖暮色 | 水位高度 | 同步重算水线和倒影 |
| 金箔折扇 | 金箔浓度 | 调整金墨、洒金和织纹 |
| 地形手记 | 等高线密度 | 可选已确认的到访点，按录入顺序连线，跳过未确认位置。地点只保留相对位置。地形来自照片，非实测海拔或实际行车轨迹 |
| 弧光底片 | 胶片弧度 | 默认两边为当前照片的负片，可选前后照片的局部，首尾相接。两张照片时两侧采用同一相邻照片 |
| 玫瑰花窗 | 玻璃颗粒 | 控制色块大小与接缝 |
| 积木山谷 | 地标高度 | 按相对深度改变凸起，不识别建筑类别 |
| 极光长夜 | 极光亮度 | 改变光幕和环境反射 |
| 星环旅人 | 星环倾角 | 改变星环和球面的遮挡关系 |

到访连线、相邻照片需要手动勾选，会出现在导出的画面或模型中。公开分享前请检查。

## 样片

README 和造型菜单用同一张照片在默认参数下实际渲染。原片为 Z3lvs 拍摄的 [T. A. Moulton Barn and the Teton Range in the morning](https://commons.wikimedia.org/wiki/File:T._A._Moulton_Barn_and_the_Teton_Range_in_the_morning,_Grand_Teton_National_Park.jpg)，[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)。

## 打包

构建前运行 `bash scripts/prepare-depth.sh` 下载并验证固定版本，已有文件则只校验。GitHub Pages 和正式发行包均使用该步骤。构建产物内的模型和归属声明位于 `dist/models/`，许可证随包提供。
