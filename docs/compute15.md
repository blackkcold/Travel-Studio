# 1.4–1.5 单图深度与运行时核查

默认仍按设备选择轻量或标准。精细档是手动开启的实验功能。新增 30 个场景的平均视差误差下降，但个别场景明显变差，达不到切换默认档的条件。对特定旅行照片，建议固定机位、造型和焦距，对照标准档与实验档。

## 同一张图怎样计算

| 路径 | 整图 | 局部区域上限 |
|---|---|---|
| 轻量 | 长边 518，补至 14 的整数倍 | 1 |
| 标准 | 同上 | 3 |
| 精细实验 | 标准整图，加可用的 518 方图和长边 742 整图 | 输入长边超过 1036 时 6，其余 3 |

三路使用同一张照片、同一裁切集合。方图复制右、下边缘到 518 × 518，不拉伸主体。高分辨率图改变视觉块数量。局部图只推理一次，各路分别与整图对齐。裁切填充、裁去两端各 0.5% 极端值并归一化后，辅助整图必须与基础图的采样相关系数大于 0.35。局部融合后按像素中心映射回基础网格，再等权平均。遇到辅助路失败、无效数值或整体远近次序异常时保留已有结果。相关性无法证明局部精度，可能漏掉物体位置错判。

输入长边不超过 518 时省略额外整图。短边补齐后小于 196 或等于 518 时省略方图。浏览器报告内存不超过 2 GiB 时跳过 742，至多 4 GiB 时仅在填充面积不超过 45 万像素时尝试，缺失按 4 GiB 处理。内存提示无法保证可用余量。最终字段不超过 1,048,576 个采样点。桌面网页与离线单文件共用融合逻辑，单文件仅用单线程 WASM。算法更新会使之前的深度缓存失效，原项目与照片保持原样。

## 样本与结果

[逐场景记录](depth-15-results.csv)中 base 为标准，candidate 为实验档。数值为各场景等权平均，越低越好。

| 指标 | 标准 | 实验 | 变化 | 改善场景 |
|---|---:|---:|---:|---:|
| 全图平均绝对误差，像素 | 4.0772 | 3.9694 | −2.65% | 22/30 |
| 深度边界平均绝对误差，像素 | 7.1641 | 7.0600 | −1.45% | 20/30 |
| 误差超过 4 像素的比例 | 37.12% | 36.42% | −0.70 个百分点 | 21/30 |
| 棋盘留出区平均绝对误差，像素 | 4.0743 | 3.9677 | −2.62% | 21/30 |
| 各图误差第 95 百分位的均值，像素 | 10.5864 | 10.2488 | −3.19% | 21/30 |

Lampshade1 全图平均绝对误差增加 0.714 像素，超过 4 像素的比例增加 12.23 个百分点。Cloth2 的边界误差增加 0.338 像素。全图改善 8%、边界改善 5%、单图大误差比例恶化不超过 1 个百分点这三项目标均未达到。按场景配对重采样 10,000 次，种子 150，全图误差相对变化的 2.5% 至 97.5% 分位为 −5.83% 至 +0.60%。区间跨过零。场景存在同系列近似布置，重采样仅用于展示结果对样本组成的敏感性。

这项测试仅测单张左图推出的相对逆深度。样本偏室内、近景，无法由此推断富士山远景、背面自动补全的真实性、侧视稳定性或绝对距离精度。未验证预训练数据与评测集完全独立。所有输入在查询真值前按固定规则计算，没有使用右图、真实标定或真实视差参与推理。

### 数据与评估口径

- [Middlebury 2005](https://vision.middlebury.edu/stereo/data/scenes2005/) 有公开真值的 6 组。HalfSize，Illum1/Exp1，view1。作者 Anna Blasiak、Jeff Wehrwein、Daniel Scharstein。
- [Middlebury 2006](https://vision.middlebury.edu/stereo/data/scenes2006/) 全部 21 组。HalfSize，Illum1/Exp2，view1。作者 Brad Hiebert-Treuer、Sarri Al Nashashibi、Daniel Scharstein。
- [Middlebury 2014](https://vision.middlebury.edu/stereo/data/scenes2014/) 的 Backpack、Bicycle1、Cable，perfect 版 im0。D. Scharstein 等，High-Resolution Stereo Datasets with Subpixel-Accurate Ground Truth，GCPR 2014。
- 2005 和 2006 的 disp1 图除以 2，忽略 0。2014 的图像宽高取四分之一并四舍五入，disp0.pfm 按像素中心最近邻取样，按实际宽度比换算像素，忽略无穷等无效值。
- 每图、每方法分别以最小二乘估计正比例系数和常量偏移，对齐预测逆深度和视差。全图拟合与计分用有效像素，边界取有效四邻域中视差差值大于 2 像素的两端。另以 32 × 32 棋盘格交替拟合与计分，检验对齐对结果的影响。预测与真值分辨率不同时按中心双线性重采样。这是项目自定义评估，不属于官方排行榜。
- Node 24.24.0、ONNX Runtime Web 1.23.2、WASM 双线程、已校验的 uint8 基础模型。标准和实验使用生产函数 reconstructDepth，给定 8 GiB 的策略输入，读取缓存量化前的浮点结果。相同区域与图形状复用预测值，避免重复推理造成数值差异。输入缩放使用 sharp 0.35.6，浏览器画布插值可能不同。本次数据不用于比较耗时。

### 复跑

从已安装源码依赖的仓库根目录运行，确保本机已有 public/models/depth-anything-v2-small-uint8.onnx。基准另需 curl、Python 3、NumPy、Pillow、SciPy 和 sharp。以下下载步骤仅供开发者手工执行。原图和视差在忽略目录 tmp/depth-benchmark15 内，校验 [60 个源文件摘要](../scripts/depth-benchmark/sources.sha256)。模型和应用不会下载基准。

```sh
npm install --no-save --package-lock=false sharp@0.35.6
python3 -m pip install numpy Pillow scipy
python3 scripts/depth-benchmark/fetch.py
node scripts/depth-benchmark/run.mjs
python3 scripts/depth-benchmark/measure.py
```

可以向 run.mjs 追加 Art 等场景名进行单图复核。汇总会核对模型、场景、输入、预测和视差摘要，要求收齐 30 组，生成 scores.csv 与 aggregate.json。

## 计算路径与复核

| 请求 | 实际选择 |
|---|---|
| 自动 | 可用时先调用宿主。网页按 CPU 与 WebGPU 校验结果选择 |
| CPU | 直接使用网页 WASM，跳过原生和 GPU 探测 |
| GPU | 优先请求兼容宿主的 GPU 策略，网页 WebGPU 允许较慢但必须通过精度检查 |
| 原生 | 优先请求宿主运行时，失败可转网页 |
| NPU | 优先请求宿主的神经加速策略，可能回退到其他提供程序或网页 |

原生仅处理 518 范围内的兼容形状。动态整图不受支持时，仍可使用原生方形局部。742 在网页端执行。检查每次调用的 mode、有效尺寸和填充尺寸、native、runtime、provider、policy、modelHash、耗时与 reason。一次照片可以混用多个运行时。统计保留成功运行但未通过融合检查的调用，passes 仅列接受的整图，acceptedByPass 记录每路实际采用的局部数。缓存显示历史数据，切换计算方式后要重新建模。

- firstMs 是整图预览准备耗时，elapsedMs 含后续局部及额外整图，均以深度 Worker 开始处理为起点。ms 为单次区域端到端耗时。nativeMs 含跨进程往返，宿主自行报告 initMs 和 inferMs。网页首次 inferMs 可能包含校验及回退，不宜与纯计算时间直接比较。
- [WebGPU 与 CPU 自检](GPU_ACCELERATION.md) 将首次推理、预热后两次和初始化分开记录。只有当前照片发生了对照才附 trial。WebGPU 会话允许 WASM 分担算子。运行时名称或策略不能证明 NPU/GPU 上每个算子的落点。
- 已在 Chromium 138 运行编译后的深度 Worker，使用真实本地 CPU 模型，拦截外站请求。模拟宿主覆盖局部超时回退、后续恢复、动态形状不匹配后方图成功、NPU 请求转 CPU、强制 CPU 实验档和自动模式复用。共 5 次任务，未观察到外站请求。测试的条纹合成图触发方图一致性保护，保留 518 动态与 742。此项仅验证调度与回退。没有用模拟结果论证物理加速或耗电表现。

```sh
TRAVEL_DEPTH_MODEL=public/models/depth-anything-v2-small-uint8.onnx npm test -- tests/accelerator.test.ts tests/accelerator-recovery.test.ts tests/depth-fusion.test.ts
npm run build
node scripts/verify-depth-routing.mjs
```

浏览器检查需要 Playwright 可启动的 Chromium，也可指定 CHROMIUM 和 DIST 路径。实机比较时保持同图同档，分别记录新会话和已加载会话，查看每次回退。物理加速需结合对应系统的性能分析工具复核。
