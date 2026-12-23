# Travel Studio 1.6 开发版单文件离线体验

在浏览器中直接打开 `Travel-Studio-1.6-Preview-Portable.html`，选择轻量、标准或精细，再选一张 JPEG、PNG 或 WebP 照片。拖动旋转，双击回正。左右按钮每次转 45°。可保存当前角度的 PNG，或导出不含环境天空和原片贴图的高斯 PLY。单图只估计相对深度，背面属于推测。关闭页面后需重新选择照片。

文件已包含 CPU 单线程 ONNX Runtime Web、Depth Anything V2 Small 量化权重和第三方许可。页面不依赖本地服务器，不写入相册或项目缓存。浏览器需支持 Blob Worker、WebAssembly SIMD、OffscreenCanvas 2D 和 Web Crypto。交互和 PNG 还需要 WebGL 2。系统文件预览器可能会禁用 JavaScript，须在支持本地 HTML 的浏览器里打开。遇到内存限制请降低档位或缩小原片。硬件推理、队列及十种造型保留在完整版。

## 重新构建

在项目根目录安装锁文件中的依赖，确认本地有 `public/models/depth-anything-v2-small-uint8.onnx`，再运行下列命令。构建器和预测线程均核验权重摘要。生成的 HTML 写入 `tmp/`。

```sh
node scripts/portable/build.mjs
node scripts/portable/smoke.mjs /path/to/photo.webp
PHONE=1 node scripts/portable/smoke.mjs /path/to/photo.webp
```

测试使用 Playwright Chromium，可用 `CHROMIUM` 指定本机程序路径。脚本在离线浏览器上下文中检查取消、重新选图、水平旋转、复位、PNG 摘要、PLY 文件头和外部请求。可设 `QUALITY=fine` 复测精细档。手机选项只模拟触摸和视口尺寸。更改 ORT 或打包器后需复测 Blob Worker 入口及内嵌 WASM 定位逻辑。
