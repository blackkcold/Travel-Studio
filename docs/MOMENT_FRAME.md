# 同址双时刻 · 双镜序列与擦拭对比

PR #4 开发候选，基线 3327ccc。应用包仍为 1.0.0；无新依赖，无项目格式或扩展 API 变更。此页不代表已发布。

## 两种取景

从工具栏打开「同址双时刻」，选取两张项目照片，或临时加入本地 JPEG、PNG、WebP（每张上限 40 MB）。临时文件不写入项目。先选择取景方式，再分别选择较早、较晚照片，调整缩放与横纵偏移。

- **双镜序列**（默认）：不同机位分别构图。横版左右、竖版上下。点击播放或拖动序列进度：0 和 100 为独幅，42–58 为稳定双镜，点「回到双镜」直接回到 50。播放由用户触发，约 5.4 秒；系统开启减少动态效果时改为三帧切换。不虚构两幅画的连续关系。
- **擦拭对比**：适合固定机位。用鼠标、触摸或方向键移动分界，按 Home / End 查看端点。两张照片全幅覆盖同一取景框，不会自动对齐；请先以不移动的地标手动校准。参考 [JuxtaposeJS](https://github.com/NUKnightLab/juxtapose) 的揭示交互，未采用外部实现。

标题、时刻和地点可不填。下方「导出对照 PNG」保存当前帧，尺寸为 1920×1080 或 1080×1920；不包含编辑手柄，不是视频。设置和项目照片引用保存在浏览器内的 v1 本地偏好；不保存临时原图和地图画面。旧配置若没有模式参数，默认进入双镜序列。

## 地图与隐私

地图默认关闭。主动添加后仅请求底图服务，不发送照片。两张项目照片同属一个已确认地点时，橙点表示地点而非拍摄机位。缺少此关联时使用旅行地图当前取景，成片显示「地图参考」，不画定位点。视图中心不由手写地点文字决定。

双镜取景时，地图在两幅之间展开，独幅端点不显示地图；擦拭时地图固定在右侧或底部。底图出现时保留署名：独立高对比页脚取地图渲染回执的来源名称与网址，按成片可用宽度实测换行，不省略版权信息（网址仅去协议及根路径末尾斜线以便印刷阅读）；此区不覆盖底图，预览与 PNG 共用同一画布，地图撤除或序列独幅端点不显示来源。更换照片或横竖版会撤销旧地图与未完成请求，自动地点同步清除，手写地点保留。加载失败时可重试或导出无地图成片。

## 验证

- npm run check、npm test 和 npm run build。M08 中的 sequenceLayout 负责时间轴几何，momentCover 负责独立裁切，paintMomentCard 同时用于预览和 PNG。手柄为 DOM 元素，PNG 直接从同尺寸画布生成。
- npx playwright test tests/moments.e2e.spec.ts --grep-invert @live-visual：模拟图测试端点、播放/暂停、键盘、两种原生尺寸、预览和导出像素、空态、裁切、坏文件、恢复和地图失败。带 @live-visual 的真实底图检查另跑；不能用离线测试代替。
- 真实取景压力样片：[外滩日景](https://commons.wikimedia.org/wiki/File:Shanghai_skyline_from_the_bund.jpg) 和 [Hermann Luyken 夜景](https://commons.wikimedia.org/wiki/File:2014.11.15.190915_View_Night_Pudong_Bund_Shanghai.jpg)（CC0，不同机位），[USGS Muir Inlet](https://www.usgs.gov/media/before-after/muir-and-riggs-glaciers-retreat-between-1941-2004) 和 [USGS Kīlauea](https://www.usgs.gov/media/before-after/recent-changes-kilauea-volcano)（公有领域）。原片不随本功能打包。这些样片用于编排验证，不等同于自动定位或自动配准。
