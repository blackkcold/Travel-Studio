# Travel Studio 1.6.0-dev.1 · 端侧推理

网页可独立运行。宿主通过同源消息接收少量 RGB 像素，返回相对逆深度。打开浏览器页面不会直接调用 Core ML、Windows ML 或 LiteRT。手机、电脑实测仍须由测试者在目标设备完成。

| 用户选择 | Android 12+ arm64 | iOS / macOS | Windows |
| --- | --- | --- | --- |
| 自动 | 动态图 ORT，12–14 首选 NNAPI，15+ 使用 ORT CPU | Core ML `.all` | 已注册 NPU 优先，其次 GPU、CPU |
| 原生 | 兼容方图使用 LiteRT，尝试 NPU、GPU，失败或非方图用 ORT CPU | Core ML `.all` | 同自动 |
| NPU | 先试 LiteRT 厂商路径，缺失时显式尝试 NNAPI，注明失败原因 | `.cpuAndNeuralEngine`，iOS 16 / macOS 13 起 | `PREFER_NPU`，缺失时记录原因并用 CPU |
| GPU | LiteRT GPU，失败时交回网页 | `.cpuAndGPU` | `PREFER_GPU`，缺失时记录原因并用 CPU |
| CPU | 网页 WASM，跳过宿主 | 网页 WASM | 网页 WASM |

固定图只接收实际张量大小为 518 × 518 的调用。非方图的动态主推理、742 高分辨率图等可能仍在网页运行，逐次以诊断 JSON 为准。宿主返回的 `provider` 和 `policy` 指框架及配置，不能证明具体算子的执行芯片。Android NNAPI、Apple Core ML 和 Windows ML 均可能部分或全部在 CPU 上执行。

| 目标 | 本次可复核结果 | 尚待验证 |
| --- | --- | --- |
| Android | Kotlin 2.3.0 编译 ONNX 和 LiteRT 两套源码，SDK 36、AAPT2、D8 9.6.3 直接构建 arm64 测试包，校验签名、对齐和 ZIP | Gradle 全链、真机安装、推理、导出、帧率、能耗 |
| Apple | 3 份 Swift 语法树和 shell 脚本语法检查 | Xcode 编译、Core ML 端侧推理、文件导出 |
| Windows | .NET SDK 8.0.428，Windows App SDK ML 2.7.2，框架依赖模式交叉编译 C# 的 Compile 目标，0 错误、0 警告 | Linux 完整 publish 在 MakePri.exe 阶段失败，待 Windows 打包、安装、WebView2 和实际 EP 分派 |

## 1　离线构建约定

从仓库根目录运行。先按项目说明准备获准的 DA2 Small 基础包及其许可，执行 `npm run build`。要求 `dist/models/depth-anything-v2-small-uint8.onnx` 存在且与 v1.2.0 校验值一致。不要在打包目录中放入私人照片。为避免重复分发增强模型，准备宿主时可选择只构建基础网页包。

只用项目基准 ONNX 即可为 Windows 制作固定输入图。以下命令先生成独立文件，打印其摘要，再将**经过审核的摘要**填入第二条命令。构建产物默认生成在 `native/out/<平台>`。再次打包前先将已有产物移出这个目录。

```sh
node native/fixed-onnx.cjs native/windows/depth.onnx
node native/prepare.mjs windows native/windows/depth.onnx <已审核的SHA256>
```

要导出浮点精度版本，提前准备 [Depth Anything V2 Small 的 Transformers 快照](https://huggingface.co/depth-anything/Depth-Anything-V2-Small-hf)。固定可信 revision，核对来源及许可证。用独立转换环境安装匹配版本的 PyTorch、Transformers 和 safetensors，再按目标安装 Android 的 litert-torch、Apple 的 coremltools 或 Windows 的 onnx。转换脚本只读取本地文件，禁止下载与仓库自定义代码。该途径需要自行验证对应转换器的算子覆盖。

```sh
python3 native/export.py android <本地快照目录> <导出目录>
node native/prepare.mjs digest <导出目录>/depth.tflite
node native/prepare.mjs android <导出目录>/depth.tflite <已审核的SHA256>

python3 native/export.py apple <本地快照目录> <导出目录>
node native/prepare.mjs digest <导出目录>/depth.mlpackage
node native/prepare.mjs apple <导出目录>/depth.mlpackage <已审核的目录摘要>
```

每个平台使用独立导出目录。可将导出目标设为 `windows` 获得 `depth.onnx`。转换时同步写出随机数种子固定的原始 FP32 输入及参考预测，便于在对应宿主复查张量输出。它们仅用于测试，不进入原生包。若转换失败、精度不达标或 SDK 不支持设备，应回到网页包继续使用。

`prepare.mjs` 打包前检查模型、基础包和符号链接，复制后核对同一摘要。Core ML 目录按相对文件名及各文件 SHA-256 排序计算目录摘要，其他目标直接校验模型文件。部署时将模型和摘要一起放在签名且不可由网页改写的宿主资源中。摘要用于发现损坏，来源真实性由可信构建流程及安装包签名保证。Windows 未签名调试目录应限于本地开发。

## 2　各端运行方式

### Android

默认包复用网页目录中经过 SHA-256 核验的 DA2 Small 动态图，不需要转换 LiteRT。1.6 预览包沿用 1.5 的 LiteRT 模型和 Google 分派库。用 Android Studio 打开 `native/android`，或在根目录使用 JDK 17、Android SDK 36、Gradle 8.13 运行以下命令。

```sh
node native/prepare.mjs android
gradle -p native/android assembleDebug
```

1.6.0-dev.1 调试包使用独立标识 `studio.travel.depth.preview16`，版本代码为 10600。它与 1.3 和 1.5 预览包分开安装，数据目录相互独立。需要迁移旧项目时，请先从旧版导出项目包，再用预览版打开。私测包使用单独的开发签名。最低 Android 12，限 arm64-v8a。使用最新 Android System WebView。工程直接读取 `native/out/android`。文件选择器通过系统文档选择框返回 content URI。该调试壳无网络权限，在线地图不可用。

当前网页通过本地 Blob 和临时下载链接导出。Android 宿主在本地顶层文档中拦截该调用，使用 [ACTION_CREATE_DOCUMENT](https://developer.android.com/training/data-storage/shared/documents-files#create-file) 打开系统保存框，不额外申请存储权限。支持 PNG、JPG、WebP、PLY、MP4、WebM、JSON、.travelstudio、ZIP。视频是否能生成仍取决于 WebView 编码能力。需要 WebView 实现 WEB_MESSAGE_LISTENER 和 DOCUMENT_START_SCRIPT。仅允许用户选定的 content URI 作为输出，不处理远程 URL、任意文件路径或通用浏览器下载。

单文件上限 2,147,483,647 字节，每次只传 96 KiB，每块确认写入后再发下一块。若保存中断，目标可能保留不完整文件。系统选择器、实际视频编码和 Android 写入未在设备上验证。

- 默认包内置 ONNX Runtime Android 1.23.2。Android 12–14 尝试 [NNAPI](https://onnxruntime.ai/docs/execution-providers/NNAPI-ExecutionProvider)，禁用 NNAPI 自身的 CPU 后端，未覆盖的算子仍可在 ORT CPU 上运行。设备拒绝或推理报错会重新尝试 ORT CPU。[Android 15 起 NNAPI 已弃用](https://developer.android.com/ndk/guides/neuralnetworks/migration-guide)，默认直接使用 ORT CPU。查看诊断中的 `ORT/cpu` 或 `NNAPI/nnapi`。
- 原生失败后回到网页推理。按系统返回键也能切换模式。切换将重新加载页面，请先保存编辑。
- 要测试 LiteRT，改用第 1 节有模型参数的 Android 准备命令，再执行 `gradle -p native/android -PtravelLite=1 assembleDebug`。此配置才包含 LiteRT 和厂商分派依赖。LiteRT 2.3.0 使用 `CompiledModel`，同一串行队列内创建、推理和释放。自动选择的加速器编译失败时，30 秒内避免逐块重复编译。

按 LiteRT 的 [NPU 指南](https://developers.google.com/edge/litert/next/npu) 和 [Google 官方示例](https://github.com/google-ai-edge/litert-samples/tree/main/samples/litert/image_segmentation/kotlin_npu/android/litert_npu_runtime_libraries) 选择匹配版本。工程声明了 LiteRT 2.3.0 的两种分派 AAR。另需依照厂商许可下载目标芯片对应的运行库，在构建前放入 `native/android/src/main/jniLibs/arm64-v8a/`。例如 [NeuroPilot](https://developers.google.com/edge/litert/next/mediatek) 使用正确的 V8 或 V9 adapter，[QNN](https://developers.google.com/edge/litert/next/qualcomm) 使用 QnnSystem、QnnHtp、对应 DSP Stub 与 Skel。不要在不兼容的机型上混装。分派库本身无法替代厂商运行库。本次测试 APK 不含厂商专有适配器。仅安装此包无法使用上述厂商直连路径。NPU 选项会尝试 NNAPI，允许失败后转网页模型。Android 15+ 仅在明确请求 NPU 时尝试已弃用的 NNAPI。可在系统追踪中检查 `TravelDepth/<模式>/<形状>` 区段，并结合芯片工具分析真实节点分派。

沿用 1.5 的 LiteRT 浮点模型。模型摘要为 `ab10a29028d3dfd2447bbc6e6dc5d9f28c7cf10a90e8ce18f8942f8a384b7355`。1.5 的本地 Python LiteRT XNNPACK 对照测试在种子 13 的同一浮点输入上，对比导出时的参考输出，平均绝对差 3.43 × 10⁻⁶，最大绝对差 9.06 × 10⁻⁶。该值只验证转换的一例数值一致性，不能衡量三维还原精度或手机加速效果。

### Apple 平台

可选 SwiftUI 应用入口为 `native/apple/app/TravelStudioApp.swift`，iOS 16+ 或 macOS 13+。在已安装 Xcode 的 Mac 上，完成上方 apple 资源准备后运行 `sh native/apple/build-macos.sh`，输出 `native/out/Travel Studio.app`，仅作本机临时签名测试。iOS 使用 SwiftUI App 目标，加入此入口并移除模板入口，按下方说明放入另外两个组件及资源。同一时刻只启动一个本地实例。

将 `native/apple/TravelDepth.swift` 和 `native/apple/LocalWeb.swift` 加入现有 iOS 15+ 或 macOS 12+ 应用目标，链接 WebKit、CoreML、Network 和 CryptoKit，使用 Swift 5.9 及兼容设置。用文件夹资源拷贝 `native/out/apple`，保留原始 `depth.mlpackage`，不要让 Xcode 在拷贝阶段将它改成 mlmodelc。Swift 实现会先核验再按需编译。确保资源目录中只有预期的文件，禁止额外的 .DS_Store 等元数据进入模型目录。

在主线程创建并持有 `try TravelDepth(resources: appleDirectoryURL)`，将 `makeWebView()` 返回的组件放入 UI。组件只在 127.0.0.1 的 41731 端口提供当前包内的静态网页，使用随机路径，模型请求只走 WKWebView 消息通道。使用本地 HTTP 源以便模块 Worker 和 Web Crypto 在可用的安全上下文中运行。端口被占用时不会载入外部页面。根据目标签名和沙盒设置允许本地网络，macOS 沙盒需允许本地服务和客户端连接。Swift 组件的最低部署版本并不保证网页功能。深度 Worker 依赖 [Safari 16.4 起的 2D OffscreenCanvas](https://webkit.org/blog/14445/)，WebGL OffscreenCanvas 需要 Safari 17 或更高。还需核查当前 WebKit 是否实现模块 Worker、Web Crypto 和 AbortSignal.any。使用最新系统测试，传入 `makeWebView(enableNative:false)` 可只启用网页推理。macOS 已加入打开文件面板，原生导出和下载处理尚待验证。使用 [Core ML .all](https://developer.apple.com/documentation/coreml/mlcomputeunits/all) 允许系统分派，NPU 偏好使用 [.cpuAndNeuralEngine](https://developer.apple.com/documentation/coreml/mlcomputeunits/cpuandneuralengine)，允许 CPU 运算。必须经 Instruments 检查后才能认定某些图段确实落到 Neural Engine。此协议使用固定 NCHW 浮点输入，与 Apple 模型卡中的图像输入包不能直接互换。

### Windows

在可运行相应 Windows SDK 的 .NET 8 主机上安装 WebView2 Runtime。打包网页和模型后运行以下命令。

```sh
dotnet run --project native/windows/TravelDepth.csproj -r win-x64
```

ARM64 可选 `win-arm64`。在 Windows 11 24H2+ 上，按 [Windows ML 指南](https://learn.microsoft.com/en-us/windows/ai/new-windows-ml/supported-execution-providers) 提前安装与硬件兼容的驱动和执行提供程序。程序只注册已安装的认证后端，依据 `OrtEnv.GetEpDevices()` 选择 [PREFER_NPU / PREFER_GPU](https://learn.microsoft.com/en-us/windows/ai/new-windows-ml/select-execution-providers) 或 CPU 策略，不在导入照片时下载依赖。Intel、AMD、高通和 NVIDIA 的硬件分配须以实际会话分析为准。当前量化图可能有算子回退，可对照经审核的浮点版。传入 `--web-only` 可关闭原生推理。传入 `--profile` 启用 ORT 分析，关闭程序或切换模式时将跟踪写入 `%LOCALAPPDATA%\TravelStudioDepth\Profiles`。核对 Node 事件中的 provider 分布，避免将 EP 列表误作执行证据。

## 3　通信及回退

- 仅限本地顶层页面。Android 使用 AndroidX WebMessageListener，Apple 使用带回复的 WKScriptMessageHandler，Windows 使用 WebView2 WebMessage。不可把桥暴露给远端页面或任意 iframe。
- 请求为 JSON 字符串，字段为 `kind = travel-depth-v1`、递增 `id`、`mode`、`shape`、有效区 `width`、`height` 和 `rgb`。只传 518 × 518 RGB8，原始比例由网页保留，短边复制边界值填充。采用标准 Base64，不包含文件名、EXIF、路径或原始文件。主机按 ImageNet 均值与标准差归一化为 1 × 3 × 518 × 518 的 NCHW Float32。Android ORT 另按有效区尺寸向上补齐至 14 的倍数，和网页模型的动态输入一致。
- 回应保留 `kind` 和 `id`，增加 `backend`、`provider`、`policy`、`shape`、`modelHash`、`initMs`、`inferMs`、可选的 `fallback` 及 `depth`。固定图和动态图不可互换，拒收不符合本次请求的形状或来源。深度为 518 × 518 的未归一化相对逆深度，小端 Float32 编码后转 Base64。网页校验长度、数值、有效范围和令牌，去掉填充区域，交给同一估深链。固定方形时较长的填充可能影响窄幅、长焦和全景图，需按横竖照片分别对比。
- 主线程同时只接受一条请求，每种模式与形状首次等待 45 秒，成功后等待 15 秒，Worker 额外留 2 秒。连续两次失败进入 5 秒冷却，多次失败逐次翻倍，最多 60 秒。形状不兼容及桥忙不触发冷却。取消后丢弃迟到回复，不中断已经提交的设备命令。宿主故障或无可用模型时返回空结果，继续本地网页推理。未验证吞吐量前保留此有拷贝的参考路径。首次加载及跨进程拷贝不得从测速中扣除。

## 4　可复测项目

```sh
npx vitest run tests/nativeDepth.test.ts
node --test native/check.mjs
```

桥接测试覆盖顶层来源检查、编码和裁切、畸形返回、超时、取消、Worker 回退。打包测试验证错误摘要、错误基础包、链接和已存在目录的处理。固定图测试通过 ORT Web 的 Node 构建比较原始图和导出图在同一合成张量上的结果，不代表 Windows ML 设备测试。

真机验收顺序为本地加载 → 断网启动 → 缺失或损坏原生模型回退 → 同图数值与轮廓对照 → 连续 10 次建模 → 休眠及恢复 → 分别记录首次加载、传输、推理、融合、峰值内存和温度变化。多种加速器同时存在时以完整链路的耗时和质量决定是否启用。
