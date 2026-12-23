import {chromium} from 'playwright';
import {createTravelServer} from '../server/serve.mjs';
import fs from 'node:fs';
import {basename} from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
// Test a locally built app with a user-supplied test image. No image is
// committed. All derivatives and the result JSON remain under ignored tmp/.
const image=process.argv[2];
if(!image||!fs.existsSync(image))throw Error('Pass an existing local JPEG, WebP or PNG path.');
const mobile=process.env.PHONE==='1',name=mobile?'verify-mobile':'verify-desktop';
fs.mkdirSync('tmp',{recursive:true});
let server=createTravelServer({directory:process.env.DIST??'dist'});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
server.unref();
const url='http://127.0.0.1:'+server.address().port+'/';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
const page=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1280,height:820},isMobile:mobile,hasTouch:mobile,reducedMotion:'reduce'});
if(mobile)await page.addInitScript(()=>{Object.defineProperty(navigator,'deviceMemory',{get:()=>2});});
let external=[],err=[],models=[],log={version:browser.version(),external,models,err};
page.on('pageerror',e=>{err.push(e.message);console.log('pageerror',e.message)});
page.on('console',e=>{if(e.type()==='error')console.log('log',e.text().slice(0,160))});
await page.route('**/*',r=>{
 const u=r.request().url();
 if(u.startsWith(url)){if(u.includes('.onnx'))models.push(u.split('/').pop());return r.continue()}
 if(/^https?:/.test(u)){external.push(new URL(u).origin);return r.abort()}
 return r.continue()
});
const button=(s)=>page.getByRole('button',{name:s,exact:typeof s==='string'}).first();
const click=async s=>button(s).click({timeout:90000});
const wait=async ()=>{
 // A finished depth job can still be composing its first view. Wait for
 // the actual scene before inspecting, exporting or changing calibration.
 await root.getByTitle('查看建模队列').filter({hasText:'1 / 1'}).waitFor({timeout:180000});
 await root.getByRole('button',{name:'查看重建明细'}).waitFor({timeout:90000});
};
const stat=async()=>{await page.locator('.sg-compute').waitFor({timeout:90000});return page.locator('.sg-compute').innerText()};
const shot=async label=>{if(label==="failure")await page.screenshot({path:"tmp/"+name+"-"+label+".png",timeout:90000})};
const root=page.getByRole('dialog',{name:'空间相册'});
const output=async (key,s)=>{
 const exp=button('导出场景');if(await exp.isVisible()&&!await button(s).isVisible())await exp.click();
 const get=page.waitForEvent('download',{timeout:480000});await click(s);
 const file=await get;
 const bytes=fs.readFileSync(await file.path());
 if(key==='model'||key==='cached'){
   const header=bytes.subarray(0,512).toString('ascii');
   const info=header.match(/comment TravelStudioCore (\d+) space (\w+) (\d+) (\d+) (\d+)/);
   assert.ok(info,'Export is missing the 3D Core space header');
   const [,version,quality,observed,inferred,sourceCount]=info;
   assert.equal(version,'1');
   assert.equal(quality,mobile?'lite':'fine');
   assert.equal(Number(observed)+Number(inferred),Number(sourceCount));
   assert.ok(Number(observed)>0);
   assert.equal(Number(header.match(/element vertex (\d+)/)?.[1]),Number(sourceCount));
   log.geometry={version:Number(version),quality,observed:Number(observed),inferred:Number(inferred),sourceCount:Number(sourceCount)};
 }
 const path='tmp/'+name+'-'+key+'.'+file.suggestedFilename().split('.').pop();
 fs.writeFileSync(path,bytes);
 const hash=createHash('sha256').update(bytes).digest('hex');console.log('export',path,bytes.length,hash);
 log[key]={path,bytes:bytes.length,hash};
 if(await button('关闭面板').isVisible())await click('关闭面板');
 return hash;
};
const verifyRecord=async cached=>{
 const dl=page.waitForEvent('download',{timeout:20000});
 await click(cached?'导出历史推理记录':'导出本次推理记录');
 const data=JSON.parse(fs.readFileSync(await (await dl).path(),'utf8'));
 assert.equal(data.cacheHit,cached);
 assert.equal(data.evidence,'runtime-only');
 assert.ok(data.depth.calls.length>=1&&data.depth.calls.every(c=>c.native==='absent'&&c.runtime.includes('WASM')));
 assert.ok(!JSON.stringify(data).includes(basename(image)));
 log[cached?'history':'fresh']=data;
};
try{
 await page.goto(url);
 await click('旅行地图');
 let t=Date.now();const c=page.waitForEvent('filechooser');await click('从照片开始');await(await c).setFiles(image);
 await page.locator('.welcome-card').waitFor({state:'detached'});
 await page.locator('.global-task').waitFor({state:'detached'});
 await click('空间相册');await wait();
 log.initialMs=Date.now()-t;console.log('ready',log.initialMs);
 await root.locator('canvas.sg-view').waitFor();
 await click('立体建模');log.normal=await stat();console.log('default',log.normal);

 if(!mobile){
  await root.getByLabel('本次重建引擎').selectOption('cpu');
  await click('精细重建');
  await page.locator('.sg-compute').waitFor({state:'hidden'});
  await wait();
  await click('查看重建明细');
  log.fine=await stat();console.log('fine',log.fine);

 }
 await verifyRecord(false);
 if(!mobile)assert.equal(log.fresh.depth.compute,'cpu');
 const reopen=async()=>{await wait();await click('立体建模');await click('视角');await button('完整场景').waitFor();};
 await click('45°');await reopen();
 await click('仅原片采样');await reopen();
 assert.equal(await button('仅原片采样').getAttribute('aria-pressed'),'true');
 await click('隐藏天空');await reopen();
 assert.equal(await button('隐藏天空').getAttribute('aria-pressed'),'true');
 await click('完整场景');await reopen();
 await root.locator('.sg-calibration summary').click();
 await root.getByLabel('35 mm 等效焦距').fill('8');
 assert.equal(await button('应用焦距').isDisabled(),true);
 await root.getByLabel('35 mm 等效焦距').fill('50');
 await click('应用焦距');await reopen();
 assert.match(await stat(),/已校正 50 mm/);
 await root.locator('.sg-calibration summary').click();await click('恢复自动');await reopen();
 assert.doesNotMatch(await stat(),/已校正/);
 await click('0°');
 log.inspection=true;
 if(await button('关闭面板').isVisible())await click('关闭面板');
 await root.locator('canvas.sg-view').waitFor();
 await output('model',/高斯模型/);
 if(!mobile)await output('still',/保存画面/);
 const before=models.length;
 await page.reload();
 await click('空间相册');await wait();
 await root.locator('canvas.sg-view').waitFor();
 await click('查看重建明细');
 assert.match(await stat(),/复用深度缓存/);
 await verifyRecord(true);
 assert.deepEqual(log.history.depth,log.fresh.depth);
 await click('关闭面板');
 await output('cached',/高斯模型/);
 assert.equal(log.model.hash,log.cached.hash);
 assert.equal(models.length,before); assert.equal(err.length,0);log.zeroRemoteAttempts=external.length===0;assert.equal(external.length,0);
 if(process.env.VIDEO==='1')await output('video',/运镜视频/);
 log.passed=true;
}catch(e){console.log('failure',e.message);await shot('failure');process.exitCode=1}
finally{fs.writeFileSync('tmp/'+name+'.json',JSON.stringify(log,null,2));await browser.close();server.close()}
