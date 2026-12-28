# Travel Studio

[![Quality](https://github.com/blackkcold/Travel-Studio/actions/workflows/quality.yml/badge.svg)](https://github.com/blackkcold/Travel-Studio/actions/workflows/quality.yml) [![Release](https://img.shields.io/github/v/release/blackkcold/Travel-Studio)](https://github.com/blackkcold/Travel-Studio/releases/latest) [![Pages](https://github.com/blackkcold/Travel-Studio/actions/workflows/pages.yml/badge.svg)](https://blackkcold.github.io/Travel-Studio/) [![MITNC-1.0](https://img.shields.io/badge/license-MITNC--1.0-blue.svg)](LICENSE)

**Turn travel photos into spatial albums, map prints and editable trip layouts.** Import a photo and drag to see the foreground shift against the mountains. No GPS required.

[Open in browser](https://blackkcold.github.io/Travel-Studio/) · [Download](https://github.com/blackkcold/Travel-Studio/releases/latest) · [Guide in Chinese](docs/USER_GUIDE.md) · [简体中文](README.md)

## What you can make

- A single-photo 3D album you can orbit locally in a browser, with visible depth estimates and limits on inferred surfaces.
- A travel photo map and artistic map print. GPS metadata is optional when you import a photo.
- Image and short-video keepsakes, with a point-cloud export in supported workflows. Read the [user guide](docs/USER_GUIDE.md) and [single-photo reconstruction limits](docs/SINGLE_PHOTO.md) before choosing a workflow.

## 1.6.0 · 3D Studio

Choose **导入照片** to start with one photo, or pick a style before importing. **体验示例** opens an isolated sample project. **设置** groups appearance, 3D options, privacy and extensions. Travel maps and prints have separate entrances. The interface uses bundled Noto Sans SC fonts.

The spatial view, the island and all ten styles share [3D Core](docs/CORE3D.md). Occluded surfaces are estimates and artistic scenes may compress depth. [Workflow checks](docs/STUDIO_FLOWS.md) cover twenty tasks.

## Turn the photograph around

![Three views of the same barn diorama at 35, 90 and 135 degrees](public/scenes/miniature.webp)

Open **空间相册 → 背面与多帧**. Since version 1.5.0, 单图重建 estimates depth globally and refines selected regions. Check the approximate backs at seven angles, isolate original samples, adjust the 35 mm equivalent focal length and export inference diagnostics. Fine reconstruction is experimental and can regress. The full package includes CPU and WebGPU graphs. [Native hosts](native/README.md) require separate builds and hardware verification. The four previous modes remain available. See [single-photo reconstruction](docs/SINGLE_PHOTO.md). Choose **微缩舞台** for a framed relief with wooden sides and a decorative landscape on the reverse.

Try the 18-view synthetic lighthouse under **体验示例 → 立体建模 → 多帧**. A [calibrated RGB-D capture](docs/MULTIVIEW.md) in .tsmv format supports local fusion, optional colour refinement and PLY export. The diorama is an artistic interpretation. Save your capture separately from the project.

## One photograph, ten scenes

| Paper theatre | Snow globe | Mirror lake | Gilded fan | Relief map |
| :---: | :---: | :---: | :---: | :---: |
| ![Paper theatre](public/scenes/theatre.webp) | ![Snow globe](public/scenes/globe.webp) | ![Mirror lake](public/scenes/tide.webp) | ![Gilded fan](public/scenes/fan.webp) | ![Relief map](public/scenes/atlas.webp) |

| Film strip | Rose window | Block valley | Aurora | Ringed planet |
| :---: | :---: | :---: | :---: | :---: |
| ![Film strip](public/scenes/filmstrip.webp) | ![Rose window](public/scenes/cathedral.webp) | ![Block valley](public/scenes/voxel.webp) | ![Aurora](public/scenes/silk.webp) | ![Ringed planet](public/scenes/orbit.webp) |

[Source and rendering notes](docs/DEPTH_MODEL.md#样片) · The ten barn studies are from the earlier renderer. The new studio uses a generated cabin as its input.

1. Select **导入照片** to import your photos. The browser builds a separate 3D Gaussian scene for each image locally.
2. In **空间相册**, choose the photo, floating island or one of ten scenes under **选择造型**. Select **调整** to reframe or tune the material. The camera starts still. Drag with the left mouse button or one finger for a continuous 360° orbit. Drag vertically for top and bottom views. Release to stop or double-click to reset.
3. Export a PNG, a six-second camera move or Gaussian PLY. Single-view depth works best at small angles. Occluded surfaces are incomplete. PLY retains Gaussian attributes but omits the high-resolution texture and display filters.

## Plan, compose and save

| Feature | What you can do |
| --- | --- |
| Travel map | Read EXIF, confirm places, retain repeat visits, filter by date or distance and explore vector maps, buildings and terrain |
| Map prints | Blend roads and terrain with photos, trace a skyline and export landscape or portrait prints and animated flips |
| Layouts | Start with six families and twelve layouts. Edit, lock, undo and export images or flat print files |
| Portability | Autosave locally and back up the whole project or one artwork as a `.travelstudio` file. Browser storage is separate for each origin |

## Start

**Web**　[Open the web app](https://blackkcold.github.io/Travel-Studio/). No account or paid key is needed. The viewer requires WebGL 2 and loads a roughly 27 MB model on first use. Live maps and search need internet access.

**Local**　Extract the [latest package](https://github.com/blackkcold/Travel-Studio/releases/latest), install Node.js 24 and run `start.bat` on Windows, `start.command` on macOS or `sh start.sh` on Linux. Visit <http://127.0.0.1:4173>. The package includes the verified depth model for offline use.

**Privacy**　Spatial reconstruction runs on your device. Project archives contain originals and location data. Review optional visit lines and adjacent images before sharing. The optional AI gateway requires [local configuration and explicit permission](docs/DEPLOYMENT.md). GitHub Pages has no gateway.

## Run from source

```sh
npm ci
bash scripts/prepare-depth.sh
npm run build
npm start
```

### Development and checks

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

[Depth](docs/DEPTH_MODEL.md) · [Architecture](docs/ARCHITECTURE.md) · [Project format](docs/FORMAT.md) · [Extensions](examples/extensions) · [Acceptance](docs/ACCEPTANCE.md) · [Changelog](CHANGELOG.md)

The repository's original project material is available under [MITNC-1.0](LICENSE) (`LicenseRef-MITNC-1.0`), a source-available license, not OSI-approved open source. Earlier releases retain their original licenses; third-party components and independently licensed material retain their own terms.

[Project license](LICENSE) · [Third-party notices](docs/THIRD_PARTY_NOTICES.md) · [Map services](docs/PROVIDERS.md) · [Depth model](public/models/NOTICE.txt)
