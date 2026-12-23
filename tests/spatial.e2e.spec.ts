import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { DEPTH_FILENAME, DEPTH_URL } from '../src/app/spatial/depthModel';
import { readGaussianPly } from '../src/app/spatial/gaussianPly';
import { GPS_PHOTOS, UNKNOWN_PHOTO, importFromWelcome, observeNetwork } from './helpers/app';

const localModel = '**/models/' + DEPTH_FILENAME;
const gallery = (page: Page) => page.getByRole('dialog', { name: '空间相册' });
const button = (root: Page | Locator, name: string) => root.getByRole('button', { name, exact: true });

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 720 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('https://**/*', route => route.abort('internetdisconnected'));
});

async function exportModel(page: Page) {
  const root = gallery(page);
  await button(root, '导出场景').click();
  const download = page.waitForEvent('download');
  await root.getByRole('button', { name: /高斯模型/ }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.ply$/);
  const bytes = await readFile(await file.path());
  const cloud = await readGaussianPly(new Blob([Uint8Array.from(bytes)]), 4096);
  expect(cloud.sourceCount).toBeGreaterThan(10000);
  const z = cloud.positions.filter((_, i) => i % 3 === 2);
  expect(Math.max(...z) - Math.min(...z)).toBeGreaterThan(.01);
  return cloud;
}

test('preview two islands, change the rendered style and export real Gaussian geometry', async ({ page }) => {
  const network = observeNetwork(page);
  await page.goto('./');
  await button(page,'旅行地图').click();
  await button(page, '预览 3D 浮岛').click();
  const root = gallery(page);
  await expect(root.getByRole('heading', { name: '风过金丘' })).toBeVisible();
  await expect(root.locator('canvas')).toBeVisible();
  // A visible canvas can still be blank if the initial sample predates the stage.
  await expect.poll(() => root.locator('canvas.sg-view').evaluate(canvas => {
    const gl = (canvas as HTMLCanvasElement).getContext('webgl2')!;
    const program = gl.getParameter(gl.CURRENT_PROGRAM);
    return !!program && !!gl.getUniformLocation(program, 'look') && gl.getError() === gl.NO_ERROR;
  }), { timeout: 30000 }).toBe(true);
  await button(root, '下一幕').click();
  await expect(root.getByRole('heading', { name: '鲸湾灯塔' })).toBeVisible();
  await expect(root.locator('canvas')).toBeVisible();
  for (const name of ['油彩', '星尘', '蓝晒']) {
    const style = button(root, name);
    await style.click();
    await expect(style).toHaveAttribute('aria-pressed', 'true');
  }
  // Verify that the selected look reached the WebGL program even with motion disabled.
  await expect.poll(() => root.locator('canvas').evaluate(canvas => {
    const gl = (canvas as HTMLCanvasElement).getContext('webgl2')!;
    const program = gl.getParameter(gl.CURRENT_PROGRAM);
    const location = program && gl.getUniformLocation(program, 'look');
    return location ? gl.getUniform(program, location) : null;
  }), { timeout: 30000 }).toBe(3);
  await button(root, '放大场景').click();
  await button(root, '重置视角').click();
  expect((await exportModel(page)).camera).toBeUndefined();
  await root.locator('canvas').press('ArrowLeft');
  await expect(root.getByRole('heading', { name: '风过金丘' })).toBeVisible();
  await button(root, '返回工作台').click();
  await expect(page.locator('.welcome-card')).toBeVisible();
  expect(network.errors).toEqual([]);
  expect(network.writes).toEqual([]);
});

test('mouse drags orbit the island through a full turn, reverse, release and reset', async ({ page }) => {
  await page.goto('./');
  await button(page,'旅行地图').click();
  await button(page, '预览 3D 浮岛').click();
  const root = gallery(page), canvas = root.locator('canvas.sg-view');
  await expect(canvas).toBeVisible();

  // Read the matrix consumed by the splat shader, including on software WebGL.
  const rendered = expect.configure({ timeout: 30000 });
  const view = () => canvas.evaluate(element => {
    const gl = (element as HTMLCanvasElement).getContext('webgl2')!;
    const program = gl.getParameter(gl.CURRENT_PROGRAM);
    const uniform = program && gl.getUniformLocation(program, 'view');
    if (!uniform) return { yaw: NaN, pitch: NaN };
    const m: Float32Array = gl.getUniform(program, uniform);
    return { yaw: Math.atan2(m[6], m[0]), pitch: Math.atan2(m[5], m[4]) };
  });
  const home = () => rendered.poll(async () => {
    const { yaw, pitch } = await view();
    return Math.hypot(yaw, pitch);
  }).toBeLessThan(.001);
  await home();
  const box = (await canvas.boundingBox())!;
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  const span = Math.round(Math.min(box.width, box.height) * .32);
  const drag = async (dx: number, dy: number) => {
    await page.mouse.move(cx - dx / 2, cy - dy / 2);
    await page.mouse.down();
    await page.mouse.move(cx + dx / 2, cy + dy / 2);
    await page.mouse.up();
  };
  await button(root, '自动轮播').click();
  await expect(button(root, '暂停轮播')).toBeVisible();
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + span, cy, { steps: 3 });
  await expect(button(root, '自动轮播')).toBeVisible();
  // Dragging should give live feedback even before the button is released.
  await rendered.poll(async () => (await view()).yaw).toBeLessThan(-.1);
  await page.mouse.up();
  await page.mouse.dblclick(cx, cy);
  await home();

  // Unwrap successive rendered angles so the test measures travel past both
  // the back and the front without assuming a particular sensitivity.
  const angle = (d: number) => Math.atan2(Math.sin(d), Math.cos(d));
  let yaw = 0, travel = 0;
  for (let i = 0; i < 14 && travel < 2 * Math.PI + .1; i++) {
    await drag(span, 0);
    await rendered.poll(async () => angle((await view()).yaw - yaw)).toBeLessThan(-.1);
    const next = await view();
    travel -= angle(next.yaw - yaw);
    expect(next.pitch).toBeCloseTo(0, 3);
    yaw = next.yaw;
  }
  expect(travel).toBeGreaterThan(2 * Math.PI);
  await drag(-span, 0);
  await rendered.poll(async () => angle((await view()).yaw - yaw)).toBeGreaterThan(.1);
  const released = await view();
  await page.mouse.move(cx + span, cy + span / 2);
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  expect(await view()).toEqual(released);

  await drag(0, span);
  await rendered.poll(async () => (await view()).pitch).toBeGreaterThan(.4);
  await drag(0, -span);
  await drag(0, -span);
  await rendered.poll(async () => (await view()).pitch).toBeLessThan(-.4);
  await button(root, '重置视角').click();
  await home();
});

test('a failed offline download leaves the original usable and can be retried', async ({ page }) => {
  let attempts = 0;
  await page.route(localModel, route => route.fulfill({ status: 404 }));
  await page.route(DEPTH_URL, route => { attempts++; return route.abort('internetdisconnected'); });
  await importFromWelcome(page, [UNKNOWN_PHOTO]);
  await button(page, '空间相册').click();
  const root = gallery(page);
  await expect(button(root, '查看与重试')).toBeVisible({ timeout: 30000 });
  expect(attempts).toBe(1);
  await expect(root.getByRole('img', { name: '原始照片' })).toBeVisible();
  await expect(button(root, '导出场景')).toBeDisabled();
  await button(root, '查看与重试').click();
  await button(root, '重试失败项').click();
  await expect.poll(() => attempts, { timeout: 30000 }).toBe(2);
  await expect(button(root, '重试失败项')).toBeVisible();
  await expect(button(root, '载入离线模型')).toBeEnabled();
});

test('automatic photo reconstruction, original comparison, PLY and offline cache recovery', async ({ page }) => {
  const weights = process.env.TRAVEL_DEPTH_MODEL;
  test.skip(!weights, 'Set TRAVEL_DEPTH_MODEL to the pinned local quantized ONNX file.');
  const network = observeNetwork(page);
  let requests = 0;
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route(localModel, async route => {
    requests++;
    await gate;
    await route.fulfill({ path: weights!, contentType: 'application/octet-stream' });
  });
  await importFromWelcome(page, [UNKNOWN_PHOTO, GPS_PHOTOS[0]]);
  // Inference starts at import time, without first opening the gallery.
  await expect.poll(() => requests, { timeout: 30000 }).toBe(1);
  await button(page, '空间相册').click();
  const root = gallery(page);
  await expect(root.getByTitle('查看建模队列')).toHaveText('0 / 2');
  release();
  await expect(root.getByTitle('查看建模队列')).toHaveText('2 / 2', { timeout: 120000 });
  await expect(root.getByRole('heading', { name: 'synthetic-no-location' })).toBeVisible();
  await expect(button(root, '回到拍摄地点')).toHaveCount(0);
  await expect(root.locator('canvas')).toBeVisible();
  await button(root, '对比原图').click();
  await expect(root.getByRole('img', { name: '原始照片' })).toBeVisible();
  await button(root, '原图 · 返回三维场景').click();
  await expect(root.locator('canvas')).toBeVisible();
  expect((await exportModel(page)).camera).toBeDefined();
  await button(root,'背面与多帧').click();
  await button(root,'微缩舞台').click();
  await expect(root.locator('.sg-caption')).toContainText('微缩舞台');
  await expect(button(root,'导出场景')).toBeEnabled();
  expect((await exportModel(page)).sourceCount).toBeGreaterThan(100000);
  await button(root, '浮岛').click();
  await expect(root.locator('.sg-caption')).toContainText('浮岛');
  expect((await exportModel(page)).camera).toBeUndefined();
  await button(root,'选择造型').click();
  await button(root,'弧光底片').click();
  await expect(button(root,'导出场景')).toBeEnabled();
  await button(root,'调整造型').click();
  await root.getByLabel('使用相邻照片').check();
  await button(root,'应用调整').click();
  await expect(root.locator('.sg-caption')).toContainText('相邻照片');
  await expect(button(root,'导出场景')).toBeEnabled();
  await button(root, '下一幕').click();
  await expect(button(root, '回到拍摄地点')).toBeVisible();
  await expect(root.locator('canvas')).toBeVisible();
  // Remove only model weights. Restoring two depth fields should not need inference.
  await page.evaluate(async () => { await caches.delete('travel-studio-depth-v1'); });
  await page.reload();
  await button(page, '空间相册').click();
  await expect(root.getByTitle('查看建模队列')).toHaveText('2 / 2', { timeout: 30000 });
  await expect(root.locator('canvas')).toBeVisible();
  expect(requests).toBe(1);
  expect(network.errors).toEqual([]);
  expect(network.writes).toEqual([]);
});

test('ten selectable photo scenes start still, reuse depth and stop motion when touched',async ({page})=>{
  const weights=process.env.TRAVEL_DEPTH_MODEL;
  test.skip(!weights,'Provide the pinned depth model to exercise local photo scenes');
  await page.setViewportSize({width:390,height:844});
  await page.emulateMedia({reducedMotion:'no-preference'});
  let downloads=0;
  await page.route(localModel,route=>{downloads++;return route.fulfill({path:weights!});});
  await importFromWelcome(page,[UNKNOWN_PHOTO]);
  await button(page,'空间相册').click();
  const root=gallery(page);
  await expect(root.getByTitle('查看建模队列')).toHaveText('1 / 1',{timeout:120000});
  const motion=root.getByLabel('运镜幅度',{exact:true});
  await expect(motion).toHaveValue('still');
  await button(root,'选择造型').click();
  await expect(root.locator('.sg-collection button')).toHaveCount(10);
  await button(root,'落日剧场').click();
  const counts=new Set<string>();
  for(const name of ['落日剧场','初雪水晶球','镜湖暮色','金箔折扇','地形手记','弧光底片','玫瑰花窗','积木山谷','极光长夜','星环旅人']){
    if(counts.size)await button(root,'下个造型').click();
    await expect(root.locator('.sg-caption')).toContainText(name);
    await expect(button(root,'导出场景')).toBeEnabled();
    await expect(root.locator('.sg-caption p')).toContainText('个高斯');
    const caption=await root.locator('.sg-caption p').innerText();
    expect(caption,name).toMatch(/[0-9,]+ 个高斯/);
    counts.add(caption);
    await expect(motion).toHaveValue('still');
  }
  expect(counts.size).toBe(10);
  await button(root,'调整造型').click();
  const angle=root.getByLabel('星环倾角',{exact:true});
  await expect(angle).toHaveValue('50');
  await angle.fill('88');
  await root.getByLabel('裁去比例',{exact:true}).fill('22');
  await root.getByLabel('左右取景',{exact:true}).fill('36');
  await button(root,'应用调整').click();
  await expect(button(root,'导出场景')).toBeEnabled();
  await button(root,'调整造型').click();
  await expect(angle).toHaveValue('88');
  await expect(root.getByLabel('左右取景',{exact:true})).toHaveValue('36');
  await button(root,'恢复默认').click();
  await expect(angle).toHaveValue('50');
  await button(root,'应用调整').click();
  await expect(button(root,'导出场景')).toBeEnabled();
  expect(downloads).toBe(1);
  await motion.selectOption('gentle');
  await page.mouse.click(180,410);
  await expect(motion).toHaveValue('still');
  expect((await exportModel(page)).camera).toBeUndefined();
  await button(root,'下个造型').click();
  await expect(root.locator('.sg-caption')).toContainText('落日剧场');
  await button(root,'空间').click();
  await expect(root.locator('.sg-caption')).toContainText('空间 · 原色');
});

test('reconstruct a local calibrated orbit offline, export splats and return to the gallery',async({page})=>{
  await page.goto('./');
  await button(page,'旅行地图').click();
  await button(page,'预览 3D 浮岛').click();
  const root=gallery(page);
  await button(root,'立体建模').click();
  await root.getByLabel(/轻量建模/).check();
  await button(root,'灯塔 · 18 帧').click();
  await expect(root.getByRole('heading',{name:/海岬灯塔/})).toBeVisible({timeout:90000});
  await expect(root.locator('.sg-caption')).toContainText('观测融合');
  const cloud=await exportModel(page);
  expect(cloud.sourceCount).toBeLessThanOrEqual(180000);
  await button(root,'返回单图').click();
  await expect(root.getByRole('heading',{name:'风过金丘'})).toBeVisible();
});

test('studio entry keeps the chosen style, local type and preferences before the first visit',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  const network=observeNetwork(page);
  await page.goto('./');
  const home=page.locator('.studio-home');
  await expect(button(home,'导入照片')).toBeInViewport();
  await expect(button(home,'体验示例')).toBeInViewport();
  await expect(button(home,'播放轮播')).toBeVisible();
  await expect(home.locator('[data-style]')).toHaveCount(12);
  await expect(home.getByRole('heading',{level:1})).toHaveCSS('font-family',/^"Noto Sans SC"/);
  await button(home,'设置').click();
  const settings=page.getByRole('dialog',{name:'偏好与扩展'});
  await settings.getByLabel('界面材质',{exact:true}).selectOption('opaque');
  await page.keyboard.press('Escape');
  await page.reload();
  await expect(page.locator('main.workspace')).toHaveClass(/effects-opaque/);
  await button(home,'手作').click();
  await button(home,'预览金箔折扇').click();
  await expect(home.locator('img[fetchpriority=high]')).toHaveAttribute('src',/showcase\/fan\.webp$/);
  const picker=page.waitForEvent('filechooser');
  await button(home,'导入照片').click();
  await (await picker).setFiles(UNKNOWN_PHOTO);
  const view=gallery(page);
  await expect(view.locator('.sg-caption')).toContainText('金箔折扇',{timeout:30000});
  await expect(button(view,'回到拍摄地点')).toHaveCount(0);
  await button(view,'返回工作台').click();
  await expect(button(home,'空间相册')).toBeVisible();
  await expect(page.locator('.welcome-card')).toHaveCount(0);
  expect(network.writes).toEqual([]);
  expect(network.errors).toEqual([]);
});
