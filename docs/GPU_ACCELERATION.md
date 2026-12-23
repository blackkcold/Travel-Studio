# 单图重建的本机加速

本页说明 Travel Studio 的网页推理。原生端的 NPU 接口与 WebGPU 分开验证。三维预览仍使用 WebGL 2。开启 WebGL 2 只能说明能绘制场景，不能判断深度模型用什么设备计算。

## 使用与核查

- 保留基础包里的 uint8 文件。如果手动安装 GPU 版，选择下表中对应的原始 ONNX 文件，重新建模后查看实际后端。手动导入依赖浏览器 Cache API 和可用空间。无法持久保存时，可改用下述本地目录。
- 具备 WebGPU 和 shader-f16 的设备优先尝试 FP16。若缺少 shader-f16 或未安装 FP16，仅尝试已安装的 FP32。系统或浏览器无兼容设备时保留 CPU。本程序不会从第三方自动下载浮点模型，也不会向它们提交照片。
- 现有场景可能复用缓存的深度。测试新硬件须重新建模。切换显示风格不重新推理。首次使用加速包需要加载、编译和比对，可能比纯 CPU 更慢。
- 浏览器会话从 CPU 开始。满足跨源隔离、SharedArrayBuffer 和处理器余量条件时，在单独的 Worker 运行两或四个 WASM 线程。小内存设备和不具备条件的网页使用单线程。多线程失败后在独立运行环境中以同一输入重试单线程。
- 首次 WebGPU 自检使用相同的输入和有效裁切区域，CPU 与 GPU 各做一次初始推理和两次预热后推理，单列首轮和初始化时间。GPU 三次结果都与 CPU 参考结果对比。每轮要求平均绝对差 ≤0.05，误差超过 0.15 的样本占比 ≤1%。自动选择还要求预热后两次 GPU 耗时的平均值比同口径 CPU 至少短 15%。手动请求 GPU 允许速度较慢，精度要求一致。这里未测物理芯片分派和持续使用时的温度。详见[单图计算与验证](compute15.md)。
- 若检查通过，后续局部和照片沿用 WebGPU 会话。设备丢失、超时、输出异常时关闭该 Worker，以 CPU 重算当前输入。WebGPU 后端允许部分算子在 CPU 执行。实际处理器占用、功耗和画质仍需逐设备复测。

## 浮点模型与许可

| 精度 | [ONNX Community 原版文件](https://huggingface.co/onnx-community/depth-anything-v2-small/tree/f7421df0cc30f121782ab050d42f0a423291dcde/onnx) | 字节数 | 本地名称 |
|---|---|---:|---|
| FP16 | [model_fp16.onnx](https://huggingface.co/onnx-community/depth-anything-v2-small/resolve/f7421df0cc30f121782ab050d42f0a423291dcde/onnx/model_fp16.onnx) | 49,642,442 | depth-anything-v2-small-fp16.onnx |
| FP32 | [model.onnx](https://huggingface.co/onnx-community/depth-anything-v2-small/resolve/f7421df0cc30f121782ab050d42f0a423291dcde/onnx/model.onnx) | 99,060,839 | depth-anything-v2-small-fp32.onnx |

两份文件来自 Depth Anything V2 Small，作者 Lihe Yang、Bingyi Kang、Zilong Huang、Zhen Zhao、Xiaogang Xu、Jiashi Feng 和 Hengshuang Zhao，ONNX Community 转换。产品使用未修改的转换文件，仅更改本地文件名。采用 [Apache License 2.0](https://github.com/DepthAnything/Depth-Anything-V2/blob/main/LICENSE)，许可证随包提供于 models/LICENSE.txt。摘要值与版本固定在 src/app/spatial/depthPacks.json，导入时及从缓存读取时均校验。切勿以其他型号或重新量化的权重替换。

若从源码构建，按需选择以下一条安装命令，再执行 npm run build。安装脚本会复核已有模型，错误摘要不会覆盖现有文件。

```sh
node scripts/prepare-gpu-depth.mjs fp16
node scripts/prepare-gpu-depth.mjs fp32
node scripts/prepare-gpu-depth.mjs fp16 ./model_fp16.onnx
```

已构建的本机版本可将校验通过的模型按表格命名，放在 dist/models 下。放入一个包即可，另一个按需安装。跨源隔离需要同时配置 COOP same-origin 和 COEP credentialless 或合适的 require-corp 策略，且 Worker 资源也应满足策略。确保 .mjs 为 JavaScript MIME，.wasm 为 application/wasm。仅本机地址或 HTTPS 提供完整功能。

## 实现与验证线索

1. ORT Web 1.23.2 的基础 uint8 图包含 DynamicQuantizeLinear、ConvInteger 和 MatMulInteger 等 WebGPU 支持表未列出的算子，故另用浮点图验证 WebGPU。FP16 转换图仍使用 float32 输入输出。GPU 会话设置 basic 图优化，避免部分 CPU 节点在 SimplifiedLayerNormFusion 初始化时出错。
2. [WebGPU 推理文档](https://onnxruntime.ai/docs/tutorials/web/ep-webgpu.html) 与 [WASM 线程条件](https://onnxruntime.ai/docs/tutorials/web/env-flags-and-session-options.html) 说明了实际依赖项。摄像头权限不是条件，用户只需一张照片。
3. 运行单元测试时可指定已校验的 CPU 文件，额外执行加速 Worker 失败后的真实单线程推理。此测试使用模拟线程故障，不能代替 GPU 硬件测试。

```sh
TRAVEL_DEPTH_MODEL=public/models/depth-anything-v2-small-uint8.onnx npx vitest run tests/accelerator.test.ts
```
