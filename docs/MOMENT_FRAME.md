# 同址双时刻 · 首周功能候选

## 场景和差异

同一街角的清晨与入夜，或隔几年重回同一地点。地图相纸是把一张照片的前景和地图合成；本工具则把两张独立照片叠在同一画框，分别校正裁切，以横向分界揭开早晚，地图索引永远不跟着擦拭。没有自动识别、自动对齐或确认为同一地点的承诺。

- [Pinterest 的编辑式页面网格](https://guide.pinterest.com/design/newspaper-format-in-word-processor/)：把图做成主要叙事区，地点索引承担第二层信息；不照搬报纸外观、素材或品牌。
- [Knight Lab JuxtaposeJS 的 GitHub](https://github.com/NUKnightLab/juxtapose)：借鉴水平揭露，独立实现，不引入 MPL 代码。不同点是两张照片的独立满幅裁切、固定地图、原生横版与竖版成片。
- [Polarsteps Travel Book](https://support.polarsteps.com/hc/en-us/articles/24005113311634-What-is-a-Travel-Book)：参考地点索引与成品联动，不照搬相册交互。

## 使用与边界

点工具栏「同址双时刻」。可从项目选两张照片，或临时选择 JPEG／PNG／WebP 本地文件。将滑块置于中间，分别调整照片缩放与偏移，让地标或天际线在接缝处对齐。录入两个时刻与地点标签，或明确加入真实地图。两张项目照片同属一个已确认地点时取该地点，否则取旅行地图当前中心。切换横竖或更换任意一张照片时会取消未完成的地图请求、清除旧地图与自动地点，不会改动手写地点；请按需重新加入。导出的 PNG 固定在点击时的擦拭位置；不是含交互的文件。

相框设置和项目照片引用只在此浏览器保存；临时文件不写入项目，重开需重新选择。没有更改项目数据格式、扩展 API、安装包版本或已有相纸。地图请求会使用取景但不发送原图；加载失败不画假地图。渲染几何和 Canvas 装帧共享 M08，地图及照片仍由既有服务和资产端口提供。

## 验收证据

CI 的 moments 浏览器组从真实工具入口操作，并为桌面、移动以及两种尺寸输出附图。测试样片为原创几何城市示意图，用于准确核验擦拭和两张照片不同像素，不代表真实地点、不使用私人照片。检查坏文件、空态、键盘、裁切隔离、移动端拖动、恢复、清空和地图失败下的真实 PNG。实地图像及真实照片的视觉核验，以另行确认的浏览器样片为准。

真实照片视觉核验使用上一项示例工作的固定归档：Wikimedia Commons 上公布为 CC0 的[日景](https://commons.wikimedia.org/wiki/File:Shanghai_skyline_from_the_bund.jpg)与[Hermann Luyken 夜景](https://commons.wikimedia.org/wiki/File:2014.11.15.190915_View_Night_Pudong_Bund_Shanghai.jpg)，仅用于验收，不打包进本功能。照片都是从外滩看浦东，不能据此宣称来自同一机位。

