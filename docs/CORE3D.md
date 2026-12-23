# 3D Core · 接口版本 1

`src/core3d/index.ts` 是调用入口。模块 M13 负责深度预处理和多次估计融合、相机与几何、场景造型、渲染和 PLY 读写。它不依赖 React、存储、网络或指定推理框架。浏览器宿主管理照片解码、模型许可与校验、硬件选择、线程、缓存和 UI。`src/app/spatial` 下的同名旧入口仅为已有调用、离线工具和测试保留。

## 同一张照片，多次构图

```ts
import {
  reconstruct, compose, defaults, writeGaussianPly,
  type Pixels, type DepthField,
} from '../src/core3d';

function createStudy(image: Pixels, field: DepthField, guide?: Pixels) {
  const source = reconstruct(image, field, 'normal', guide);
  const solid = compose(source, 'space');
  const island = compose(source, 'island');
  const paper = compose(source, 'theatre', {...defaults, intensity: .72});
  return {solid, island, paper, exportPaper: () => writeGaussianPly(paper)};
}
```

- `Pixels` 接受方向已校正的 RGBA 字节，主图上限 500,000 像素。详细颜色参考图可大于主图。两者与深度图需要覆盖同一取景范围。
- `DepthField` 输入有限的相对逆深度，近处趋近 1。相机输入为焦距像素值与图像长边像素数之比。缺少标定时使用 1.08。
- 宿主可调用 `reconstructDepth(operation)` 取得深度。它通过 `DepthOperation.infer(region, pass, part)` 请求一次推理，调用方返回对应深度与 RGBA。已有等价深度可跳过这一步。硬件可用性由具体执行器决定。
- `buildScene(scene, image, field, options, sides, detail)` 适合一次性调用。它会应用焦距、取景中心与裁切。连续切换时，先对图像和参考图应用相同的 `frame(options)`，对深度应用 `frameDepth(field, options.focalMM, frame(options))`，再执行一次 `reconstruct`。切换造型、材质或强度只需 `compose`。
- 调用方按只读方式持有 `Reconstruction`，包括它借用的像素和类型数组。完整空间视图可共享源缓冲区，检查图层返回子视图。需要写入或转移所有权时，先复制。通过 `indexReconstruction(image, cloud)` 恢复同一照片、取景和质量下的完整空间模型，不能用导出的 PLY、裁掉补全层的模型或其他照片代替。

## 造型如何使用几何

先生成 v1.5 的可见表面、亚像素边缘、主体侧壁、遮挡补全、地形、背面支撑和独立天空。相机坐标为右、下、前，旋转四元数为 wxyz，尺度为一个标准差。`indexReconstruction` 用内参把拟合后的中央观测点映回像素。透明区与天空没有可绑定的前景点。

| 造型 | 几何映射区域 | 保留的材质与装饰 |
| --- | --- | --- |
| 空间 | 完整源模型 | 独立天空、照片细节 |
| 浮岛 | 原图轮廓和立体表面，靠近基座渐收 | 岩层、基座、照片纹理 |
| 落日剧场、初雪水晶球、金箔折扇 | 纸景、玻璃球内景、扇面 | 舞台框、雪花、扇骨 |
| 地形手记、积木山谷、镜湖暮色 | 地貌、实景砖块、岸上景物 | 路线、地台、水面波光 |
| 玫瑰花窗、极光长夜、星环旅人 | 玻璃、山体与倒影、星球表面 | 窗框、极光、星环 |
| 弧光底片 | 中间主画幅 | 齿孔、卷边、相邻画幅 |

各造型在采样时记录照片像素与造型点的对应关系。`adapt` 根据已拟合表面调整造型样本的三维位置、尺度和方向，保持正面构图。它把亚像素边缘和补全点通过同一相机投影到造型局部，使用该处的笔触、色调和遮罩。细节先于补全，额外样本上限分别为轻量 42,000、标准 82,000、精细 156,000。补全层随视角渐入。独立天空不投到实体造型上。用户手动选择的原始空间、侧面补全、背景延伸和微缩舞台保留为对照路径。

队列只保留最近一次完整几何，匹配照片、标准化裁切、焦距与质量。切换造型时向工作线程复制几何，跳过高分辨率表面纹理。切换照片、重新建模或变更取景会产生新的几何，用户更改强度时可复用。临时预览不会写入完整模型缓存。

## 诊断与导出

`cloud.core` 包含接口版本、造型、质量、观测映射点数、推断映射点数及源模型几何点数。计数单位是输出高斯点。一个原图像素可以对应多块玻璃或多个积木面，造型也会裁去部分样本。装饰点单独计算，不能用造型总点数代表重建精度。

标准二进制 PLY 顶点包含三维位置、颜色、透明度、尺度和旋转。仅空间模型保留原相机内参，艺术造型使用各自局部坐标。文件头另有可忽略的诊断注释。

```text
comment TravelStudioCore 1 <scene> <quality> <observed> <inferred> <sourceCount>
```

`sourceCount` 排除独立天空。仅观测层导出时 `inferred` 为 0。诊断注释不含照片、GPS、文件名、设备标识或照片摘要。导出的几何和颜色仍可能识别拍摄内容。PLY 阅读器按通用高斯格式导入，无法借此重新构造源图像关联关系。

单图估计不提供米制真值。侧后方来自几何推断与有限的材质采样，大角度仍可能出现镜像、薄片、断层或纹理重复。艺术造型会主动压缩纵深，不能拿装饰效果评估真实尺寸。

## 复核

```sh
npm run check
npx vitest run tests/core3d.test.ts tests/spatial-queue.test.ts tests/geometry15.test.ts tests/landscape-fixtures.test.ts
```

核心测试固定照片和材质输入，只改变源模型的三维坐标，再检查各造型主体与补全是否随之变化。同时检查焦距、裁切、高分辨率细节、旋转归一化、尺度、PLY 实际顶点与缓存隔离。边界检查禁止 M13 反向依赖应用或外部包。
