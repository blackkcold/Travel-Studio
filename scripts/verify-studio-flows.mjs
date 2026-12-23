// Run against a built offline site. Exercise visible controls and inspect the actual downloads.
// Artifacts stay in ignored tmp/. Only repository-provided synthetic photos are used.
import {chromium} from 'playwright';
import {expect as testExpect} from '@playwright/test';
import {strFromU8,unzipSync} from 'fflate';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import {createTravelServer} from '../server/serve.mjs';

const expect=testExpect.configure({timeout:30000});
const out='tmp/flows16', fixture='tests/fixtures/photos/';
const image=fixture+'synthetic-no-location.png', gps=fixture+'synthetic-gps.jpg';
const styles={theatre:'落日剧场',globe:'初雪水晶球',tide:'镜湖暮色',fan:'金箔折扇',atlas:'地形手记',
  filmstrip:'弧光底片',cathedral:'玫瑰花窗',voxel:'积木山谷',silk:'极光长夜',orbit:'星环旅人'};
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const server=createTravelServer({directory:process.env.DIST||'dist'});
await new Promise(resolve=>server.listen(Number(process.env.FLOW_PORT||0),'127.0.0.1',resolve));
server.unref();
const url='http://127.0.0.1:'+server.address().port+'/';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,
  args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
fs.mkdirSync(out,{recursive:true});
const report={chromium:browser.version(),inputSha256:sha(fs.readFileSync(image)),flows:[],models:[],external:[],writes:[],errors:[],clouds:{},fonts:{}};
let page,home,gallery,canvas,step,blockWeights=false;
const button=(root,name)=>root.getByRole('button',{name,exact:typeof name==='string'});
const sceneButton=name=>button(gallery,name);
const click=name=>sceneButton(name).click();
const dialog=name=>page.getByRole('dialog',{name,exact:true});
async function shot(file){
  await page.screenshot({path:out+'/'+file+'.png',timeout:90000});
  if(file==='failure')return;
  // The studio UI owns live DOM text. Canvas content and vector icons are intentionally excluded.
  const fonts=await page.evaluate(async()=>{
    await document.fonts.ready;
    const families={};
    for(const node of document.body.querySelectorAll('*')){
      if(!(node instanceof HTMLElement)||!node.checkVisibility()||!node.getClientRects().length)continue;
      if(!node.matches('input,select,textarea')&&![...node.childNodes].some(n=>n.nodeType===3&&n.textContent.trim()))continue;
      const name=getComputedStyle(node).fontFamily.split(',')[0].trim().replace(/["']/g,'');
      families[name]=(families[name]||0)+1;
    }
    return {families,loaded:[...document.fonts].some(face=>face.status==='loaded'&&/Noto Sans/.test(face.family))};
  });
  report.fonts[file]=fonts;
}
const save=()=>fs.writeFileSync(out+'/results.json',JSON.stringify(report,null,2));
async function launch(mobile=false,motion='reduce'){
  await page?.close();
  page=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1440,height:900},
    isMobile:mobile,hasTouch:mobile,reducedMotion:motion,serviceWorkers:'block'});
  page.setDefaultTimeout(90000);
  page.on('pageerror',err=>report.errors.push({step,message:err.message}));
  await page.route('**/*',route=>{
    const request=route.request(),address=new URL(request.url());
    if(!/^https?:$/.test(address.protocol))return route.continue();
    if(!['GET','HEAD','OPTIONS'].includes(request.method())||/\/api\/ai\/(locate|stylize)/.test(address.pathname))
      report.writes.push({step,method:request.method(),origin:address.origin});
    if(address.origin!==new URL(url).origin){
      report.external.push({step,origin:address.origin});
      return route.abort('internetdisconnected');
    }
    if(address.pathname.endsWith('.onnx')){
      report.models.push({step,file:address.pathname.split('/').pop(),blocked:blockWeights});
      if(blockWeights)return route.fulfill({status:404});
    }
    return route.continue();
  });
  home=page.locator('.studio-home');gallery=dialog('空间相册');canvas=gallery.locator('canvas.sg-view');
  await page.goto(url);await expect(home).toBeVisible({timeout:30000});
}
async function task(name,run){
  step=report.flows.length+1;
  const result={id:step,name,status:'running'},start=Date.now();
  report.flows.push(result);console.log('START',step,name);save();
  try{
    await run(result);
    expect(report.errors).toEqual([]);expect(report.writes).toEqual([]);
    await shot(String(step).padStart(2,'0'));
    result.status='pass';result.ms=Date.now()-start;
    console.log('PASS',step,result.ms+'ms');save();
  }catch(error){
    result.status='fail';result.reason=error.message;save();
    await shot('failure').catch(()=>{});
    fs.writeFileSync(out+'/failure.txt',await page.locator('body').ariaSnapshot({timeout:3000}).catch(()=>''));
    throw error;
  }
}
async function choose(root,name,files,tap=false){
  const [picker]=await Promise.all([page.waitForEvent('filechooser'),
    tap?button(root,name).tap():button(root,name).click()]);
  await picker.setFiles(files);
}
async function download(root,name,extension){
  const [file]=await Promise.all([page.waitForEvent('download',{timeout:120000}),button(root,name).click()]);
  expect(file.suggestedFilename().endsWith(extension)).toBe(true);
  return fs.readFileSync(await file.path());
}
async function ready(total=1){
  await expect(gallery.getByTitle('查看建模队列')).toHaveText(total+' / '+total,{timeout:180000});
  await expect(canvas).toBeVisible({timeout:30000});
  await expect(sceneButton('导出场景')).toBeEnabled({timeout:60000});
}
async function dismiss(){
  if(await sceneButton('关闭面板').isVisible())await click('关闭面板');
}
async function fit(locator){
  await expect(locator).toBeInViewport({ratio:.99});
  const box=await locator.boundingBox();
  expect(box.height).toBeGreaterThanOrEqual(40);
  await locator.click({trial:true});
}
async function ply(key){
  await click('导出场景');
  const bytes=await download(gallery,/高斯模型/,'.ply');
  await dismiss();
  const start=bytes.indexOf('end_header\n')+'end_header\n'.length;
  const header=bytes.toString('utf8',0,start);
  expect(header).toMatch(/^ply\nformat binary_little_endian 1\.0\n/);
  expect(header).not.toContain('synthetic-');
  const count=Number(header.match(/element vertex (\d+)/)[1]);
  const end=start+count*56, camera=header.includes('element intrinsic 9');
  expect(bytes.length).toBe(end+(camera?44:0)+1);
  expect(count).toBeGreaterThan(10000);
  let min=Infinity,max=-Infinity;
  for(let offset=start;offset<end;offset+=56){
    const z=bytes.readFloatLE(offset+8);
    min=Math.min(z,min);max=Math.max(z,max);
    for(let k=0;k<56;k+=4)if(!Number.isFinite(bytes.readFloatLE(offset+k)))throw Error('Nonfinite Gaussian');
  }
  expect(max-min).toBeGreaterThan(.01);
  const fields=header.match(/^comment TravelStudioCore 1 (\w+) (\w+) (\d+) (\d+) (\d+)$/m);
  expect(fields).toBeTruthy();
  const cloud={count,hash:sha(bytes.subarray(start,end)),fx:camera?bytes.readFloatLE(end):null,
    scene:fields[1],quality:fields[2],observed:+fields[3],inferred:+fields[4],sourceCount:+fields[5]};
  report.clouds[key]=cloud;
  return cloud;
}
async function style(id,name){
  await expect(gallery.locator('.sg-caption')).toContainText(name);
  await ready();
  await expect(gallery.getByLabel('运镜幅度',{exact:true})).toHaveValue('still');
  const result=await ply(id);
  expect(result.scene).toBe(id);expect(result.quality).toBe('normal');
  expect(result.observed).toBeGreaterThan(0);expect(result.inferred).toBeGreaterThan(0);
  expect(result.observed+result.inferred).toBeLessThanOrEqual(result.count);
  expect(result.sourceCount).toBe(report.clouds.space.sourceCount);
  // Compare the center of the stage, excluding controls, titles and thumbnails.
  const b=await canvas.boundingBox();
  const clip={x:b.x+b.width*.28,y:b.y+b.height*.25,width:b.width*.44,height:b.height*.50};
  result.frame=sha(await page.screenshot({clip}));
  await shot('style-'+id);
}
try{
  await task('桌面首访、轮播与暂停',async result=>{
    await launch(false,'no-preference');
    await expect(home.getByRole('heading',{level:1})).toContainText(/3D|三维/);
    await expect(home.getByRole('paragraph').first()).toContainText('十种');
    await expect(home.locator('[data-style]')).toHaveCount(12);
    const banner=home.locator('.studio-render img');
    const rendered=()=>banner.evaluate(img=>img.complete&&img.naturalWidth>0?img.currentSrc.split('/').pop():'');
    for(const name of ['导入照片','体验示例'])await fit(button(home,name));
    const active=home.locator('[data-style][aria-pressed="true"]');
    result.from=await active.getAttribute('data-style');
    await expect.poll(rendered).toBe(result.from+'.webp');
    await shot('desktop-home');
    await expect(active).not.toHaveAttribute('data-style',result.from,{timeout:45000});
    await button(home,'暂停轮播').click();
    result.paused=await active.getAttribute('data-style');
    await expect.poll(rendered).toBe(result.paused+'.webp');
    await page.waitForTimeout(7500);
    await expect(active).toHaveAttribute('data-style',result.paused);
    await button(home,'播放轮播').click();
    await expect(active).not.toHaveAttribute('data-style',result.paused,{timeout:45000});
  });
  await task('体验示例、变换视角、退出',async()=>{
    await button(home,'手作').click();
    await expect(home.locator('[data-style]')).toHaveCount(6);
    await button(home,'预览落日剧场').click();
    await button(home,'体验示例').click();
    await expect(canvas).toBeVisible({timeout:120000});
    await expect(gallery.locator('.sg-caption')).toContainText('落日剧场',{timeout:60000});
    await click('放大场景');await click('重置视角');
    await shot('demo');await click('返回工作台');
    await expect(home).toBeVisible();await expect(button(home,'空间相册')).toHaveCount(0);
  });
  await task('减少动态、触屏选浮岛、导入',async()=>{
    await launch(true);
    await fit(button(home,'导入照片'));await fit(button(home,'体验示例'));
    await expect(button(home,'播放轮播')).toBeVisible();
    await page.waitForTimeout(7500);
    await expect(home.locator('[data-style="orbit"]')).toHaveAttribute('aria-pressed','true');
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await shot('mobile-home');
    await button(home,'重建').tap();
    await expect(home.locator('[data-style]')).toHaveCount(2);
    await button(home,'预览3D 浮岛').tap();
    await choose(home,'导入照片',image,true);await ready();
    await expect(gallery.locator('.sg-caption')).toContainText('浮岛');
    expect((await ply('mobile')).scene).toBe('island');
  });
  await task('手机切换造型、触摸停止运镜',async()=>{
    await sceneButton('选择造型').tap();await shot('mobile-styles');
    await sceneButton('星环旅人').tap();await ready();
    await expect(gallery.locator('.sg-caption')).toContainText('星环旅人');
    const motion=gallery.getByLabel('运镜幅度',{exact:true});
    await motion.selectOption('gentle');await canvas.tap();await expect(motion).toHaveValue('still');
    await sceneButton('立体建模').tap();await shot('mobile-build');
    await sceneButton('多帧').tap();
    await expect(sceneButton('灯塔 · 18 帧')).toBeInViewport();
    await sceneButton('精度').tap();await expect(sceneButton('标准重建')).toBeInViewport();
    await sceneButton('关闭面板').tap();await expect(canvas).toBeVisible();
  });
  await task('修改界面偏好、键盘返回、刷新复查',async()=>{
    await launch();
    const material=page.getByLabel('界面材质',{exact:true});
    await button(home,'设置').click();
    const settings=dialog('偏好与扩展'),autoplay=settings.getByRole('switch',{name:'首页自动轮播'});
    await material.selectOption('opaque');await autoplay.locator('..').click();
    await expect(autoplay).not.toBeChecked();await page.keyboard.press('Escape');
    await expect(material).toBeHidden();await page.reload();
    await button(home,'设置').click();await expect(material).toHaveValue('opaque');
    await expect(autoplay).not.toBeChecked();
    await shot('settings');
    await button(settings,'扩展与 AI').click();await expect(button(settings,'导入扩展 JSON')).toBeVisible();
    await button(settings,'服务与隐私').click();await expect(settings).toContainText('照片不会自动上传');
    await button(settings,'3D 重建').click();await expect(button(settings,'用示例打开建模设置')).toBeVisible();
    await button(settings,'关闭').click();
  });
  await task('导入损坏文件、查看失败反馈',async()=>{
    await choose(home,'导入照片',{name:'broken.png',mimeType:'image/png',buffer:Buffer.from('broken')});
    await expect(page.getByText(/broken\.png/)).toBeVisible();
    await expect(gallery).toBeHidden();await expect(button(home,'导入照片')).toBeEnabled();
  });
  await task('重新选择无定位照片、自动完成三维重建',async()=>{
    await choose(home,'导入照片',image);await ready();
    await expect(gallery.locator('.sg-caption')).toContainText('空间');
    await expect(gallery.getByRole('heading',{name:'synthetic-no-location'})).toBeVisible();
    await expect(sceneButton('回到拍摄地点')).toHaveCount(0);
    expect(report.external).toEqual([]);
  });
  await task('对比原片、拖动和复位',async()=>{
    await click('对比原图');await expect(gallery.getByRole('img',{name:'原始照片'})).toBeVisible();
    await click('原图 · 返回三维场景');await expect(canvas).toBeVisible();
    const yaw=()=>canvas.evaluate(node=>{
      const gl=node.getContext('webgl2'),program=gl.getParameter(gl.CURRENT_PROGRAM);
      const m=gl.getUniform(program,gl.getUniformLocation(program,'view'));
      return Math.abs(Math.atan2(m[6],m[0]));
    });
    const box=await canvas.boundingBox(),x=box.x+box.width/2,y=box.y+box.height/2;
    await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+120,y,{steps:3});await page.mouse.up();
    await expect.poll(yaw,{timeout:30000}).toBeGreaterThan(.1);await shot('drag');
    await click('重置视角');await expect.poll(yaw,{timeout:30000}).toBeLessThan(.001);
  });
  await task('指定 CPU 标准重建、核对推理记录',async result=>{
    await click('立体建模');await gallery.getByLabel('本次重建引擎').selectOption('cpu');
    await click('标准重建');await expect(gallery.locator('.sg-compute')).toBeHidden();await ready();
    await click('立体建模');
    const stats=JSON.parse(await download(gallery,'导出本次推理记录','.json'));
    expect(stats.cacheHit).toBe(false);expect(stats.evidence).toBe('runtime-only');
    expect(stats.depth.compute).toBe('cpu');expect(stats.depth.calls.length).toBeGreaterThan(0);
    expect(JSON.stringify(stats)).not.toContain('synthetic-no-location');
    result.runtimes=stats.depth.calls.map(c=>c.runtime);
    for(const runtime of result.runtimes)expect(runtime).toContain('WASM');
    await shot('rebuild');await dismiss();await style('space','空间');
  });
  await task('焦距越界、应用有效焦距、恢复自动',async()=>{
    const calibration=gallery.locator('.sg-calibration summary');
    await click('立体建模');await click('视角');await calibration.click();
    const focal=gallery.getByLabel('35 mm 等效焦距');
    await focal.fill('8');await expect(sceneButton('应用焦距')).toBeDisabled();
    await focal.fill('50');await click('应用焦距');await ready();
    const calibrated=await ply('calibrated');
    expect(calibrated.fx).not.toBe(report.clouds.space.fx);
    expect(calibrated.hash).not.toBe(report.clouds.space.hash);
    await click('立体建模');await click('视角');await calibration.click();await click('恢复自动');await ready();
    expect((await ply('automatic')).hash).toBe(report.clouds.space.hash);
  });
  await task('检查背面与推断层、恢复全景',async()=>{
    await click('立体建模');await click('180°');await shot('reverse');
    for(const layer of ['仅原片采样','隐藏天空','完整场景']){
      await click('立体建模');await click(layer);await ready();
      await click('立体建模');await expect(sceneButton(layer)).toHaveAttribute('aria-pressed','true');
      await dismiss();
      const cloud=await ply(layer);
      if(layer==='仅原片采样'){
        expect(cloud.inferred).toBe(0);expect(cloud.count).toBe(report.clouds.space.observed);
      }else expect(cloud.hash).toBe(report.clouds.space.hash);
    }
    await click('立体建模');await click('0°');
  });
  await task('浮岛和十种造型逐一查看、下载并核对高斯模型',async()=>{
    const loads=report.models.length;
    await click('浮岛');await style('island','浮岛');
    await click('选择造型');await expect(gallery.locator('.sg-collection button')).toHaveCount(10);
    await shot('styles');
    for(const [id,name] of Object.entries(styles)){
      await click(id==='theatre'?name:'下个造型');await style(id,name);
    }
    const all=['space','island',...Object.keys(styles)].map(id=>report.clouds[id]);
    expect(new Set(all.map(c=>c.hash)).size).toBe(12);
    expect(new Set(all.map(c=>c.frame)).size).toBe(12);
    for(const id of ['island','orbit']){
      await click(id==='island'?'浮岛':'星环旅人');await ready();
      const calibration=gallery.locator('.sg-calibration summary');
      await click('立体建模');await click('视角');await calibration.click();
      await gallery.getByLabel('35 mm 等效焦距').fill('50');await click('应用焦距');await ready();
      const calibrated=await ply(id+'-50');
      expect(calibrated.scene).toBe(id);
      expect(calibrated.sourceCount).toBe(report.clouds.calibrated.sourceCount);
      expect(calibrated.hash).not.toBe(report.clouds[id].hash);
      await click('立体建模');await click('视角');await calibration.click();await click('恢复自动');await ready();
      expect((await ply(id+'-auto')).hash).toBe(report.clouds[id].hash);
    }
    expect(report.models).toHaveLength(loads);
  });
  await task('调整星环倾角和裁切、恢复默认',async()=>{
    await click('调整造型');
    const angle=gallery.getByLabel('星环倾角',{exact:true});
    await angle.fill('88');await gallery.getByLabel('裁去比例',{exact:true}).fill('22');
    await click('应用调整');await ready();
    expect((await ply('crop')).hash).not.toBe(report.clouds.orbit.hash);
    await click('调整造型');await expect(angle).toHaveValue('88');
    await click('恢复默认');await expect(angle).toHaveValue('50');
    await click('应用调整');await ready();
    expect((await ply('reset')).hash).toBe(report.clouds.orbit.hash);
  });
  await task('竖屏导出、读取 PNG 尺寸',async result=>{
    await click('导出场景');await gallery.getByLabel('空间导出画幅').selectOption(String(9/16));
    await shot('portrait-menu');
    const bytes=await download(gallery,/保存画面/,'.png');
    expect(bytes.subarray(0,8).toString('hex')).toBe('89504e470d0a1a0a');
    result.size=[bytes.readUInt32BE(16),bytes.readUInt32BE(20)];
    expect(result.size).toEqual([1440,2560]);fs.writeFileSync(out+'/portrait.png',bytes);
    await dismiss();
  });
  await task('移除模型权重、刷新复用缓存',async()=>{
    const loads=report.models.length;
    await click('空间');await ready();await click('返回工作台');
    blockWeights=true;await page.evaluate(()=>caches.delete('travel-studio-depth-v1'));await page.reload();
    await button(page,'空间相册').click();await ready();await click('立体建模');
    const record=JSON.parse(await download(gallery,'导出历史推理记录','.json'));
    expect(record.cacheHit).toBe(true);await dismiss();
    expect((await ply('reloaded')).hash).toBe(report.clouds.space.hash);
    expect(report.models).toHaveLength(loads);expect(report.external).toEqual([]);blockWeights=false;
  });
  await task('追加 GPS 照片、重复导入去重、切换照片',async()=>{
    await choose(gallery,'导入照片',[image,gps]);await ready(2);
    await click('全部场景');await expect(gallery.locator('.sg-grid button')).toHaveCount(2);
    await shot('grid');await gallery.locator('.sg-grid button').last().click();
    await expect(sceneButton('回到拍摄地点')).toBeVisible();
  });
  await task('底片引入相邻照片、核对导出提示',async()=>{
    await click('选择造型');await click('弧光底片');await ready(2);await click('调整造型');
    await gallery.getByLabel('使用相邻照片').check();await click('应用调整');await ready(2);
    await expect(gallery.locator('.sg-caption')).toContainText('相邻照片');
    await click('导出场景');await expect(gallery.locator('.sg-panel')).toContainText('相邻照片');
    await shot('adjacent');await dismiss();await click('返回工作台');
  });
  await task('切换旅行地图、保存完整项目、检查原图',async()=>{
    expect(report.external).toEqual([]);
    await button(home,'旅行地图').click();await button(page,'项目与作品').click();
    const modal=dialog('旅行项目');
    const bytes=await download(modal,'保存完整项目包','.travelstudio');
    const entries=unzipSync(bytes);
    expect(JSON.parse(strFromU8(entries['manifest.json'])).mode).toBe('full');
    const {library}=JSON.parse(strFromU8(entries['project.json']));
    expect(library.photos).toHaveLength(2);expect(library.places).toHaveLength(1);
    const hashes=Object.values(entries).map(sha);
    for(const file of [image,gps])expect(hashes).toContain(sha(fs.readFileSync(file)));
    await button(modal,'关闭').click();await shot('atlas');await button(page,'回到首页').click();
  });
  await task('地图相纸选择照片、核对 GPS 与横幅版式',async()=>{
    await button(home,'地图相纸').click();
    const print=dialog('地图相纸');
    await print.getByLabel('旅行照片',{exact:true}).selectOption({label:'synthetic-gps.jpg'});
    await expect(print.getByLabel('经度',{exact:true})).toHaveValue(/^135\.7844/);
    await print.getByLabel('相纸版式').selectOption('landscape');
    await expect(print.getByLabel('视频方向')).toHaveValue('landscape');
    await shot('print');await button(print,'关闭').click();
  });
  await task('模型缺失保留原图、开放本机模型后重试',async()=>{
    blockWeights=true;await launch();await choose(home,'导入照片',image);
    await expect(sceneButton('查看与重试')).toBeVisible({timeout:60000});
    await expect(gallery.getByRole('img',{name:'原始照片'})).toBeVisible();
    await expect(sceneButton('导出场景')).toBeDisabled();
    await click('查看与重试');await shot('retry');blockWeights=false;
    await click('重试失败项');await dismiss();await ready();
    expect(report.models.filter(m=>m.step===step).map(m=>m.blocked)).toEqual([true,false]);
  });
  expect(report.flows).toHaveLength(20);expect(report.errors).toEqual([]);
  const irregular=Object.entries(report.fonts).filter(([,record])=>{
    const names=Object.keys(record.families);
    return !record.loaded||!names.length||names.some(name=>!/^Noto Sans( SC)?$/.test(name));
  });
  expect(irregular,'Screens with inconsistent UI fonts').toEqual([]);
  report.passed=true;
}finally{
  await browser.close();server.closeAllConnections();server.close();save();
}
