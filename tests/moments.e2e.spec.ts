import { expect,test, type Page } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
async function fixture(page:Page,late:boolean){
 const uri=await page.evaluate(late=>{
  const c=document.createElement('canvas');c.width=900;c.height=720;const ctx=c.getContext('2d')!;
  ctx.fillStyle=late?'#354666':'#e9ab7b';ctx.fillRect(0,0,900,720);
  ctx.fillStyle=late?'#141b30':'#b97858';ctx.fillRect(0,440,900,280);
  for(let i=0;i<9;i++){ctx.fillStyle=late?'#777d87':'#668486';ctx.fillRect(40+i*100,390-(i*41)%175,74,200+(i*41)%175);}
  ctx.fillStyle=late?'#f6db93':'#4c3435';ctx.fillRect(392,260,30,330);
  ctx.fillStyle=late?'#f4d39f':'#fbe0b0';ctx.beginPath();ctx.arc(650,235,31,0,Math.PI*2);ctx.fill();
  return c.toDataURL('image/png').split(',')[1];
 },late);
 return {name:late?'dusk-fixture.png':'morning-fixture.png',mimeType:'image/png',buffer:Buffer.from(uri,'base64')};
}
test('desktop: import, compare endpoints, independent crop, PNG and settings restore',async({page},info)=>{
 await page.goto('./');
 await page.getByRole('button',{name:'同址双时刻',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'同址双时刻'});
 const out=dialog.getByRole('button',{name:'导出对照 PNG'});
 await expect(out).toBeDisabled();
 await dialog.getByLabel('选择较早照片文件').setInputFiles({name:'bad.png',mimeType:'image/png',buffer:Buffer.from('broken')});
 await expect(dialog.getByRole('alert')).toBeVisible({timeout:25_000});
 await dialog.getByLabel('选择较早照片文件').setInputFiles(await fixture(page,false));
 await dialog.getByLabel('选择较晚照片文件').setInputFiles(await fixture(page,true));
 await expect(out).toBeEnabled({timeout:30_000});
 await expect(dialog.getByRole('slider',{name:'序列进度'})).toHaveValue('50');
 await dialog.getByRole('button',{name:'擦拭对比'}).click();
 const range=dialog.getByRole('slider',{name:'擦拭两次时刻'});
 const pixel=()=>dialog.locator('canvas').evaluate(c=>Array.from((c as HTMLCanvasElement).getContext('2d')!.getImageData(540,400,1,1).data));
 await range.focus();await range.press('Home');await expect(range).toHaveValue('0');const late=await pixel();
 await range.press('End');await expect(range).toHaveValue('100');expect(await pixel()).not.toEqual(late);
 await range.fill('50');
 await dialog.getByRole('slider',{name:'缩放',exact:true}).fill('1.5');
 await dialog.getByRole('button',{name:'较晚一张',exact:true}).click();
 await expect(dialog.getByRole('slider',{name:'缩放',exact:true})).toHaveValue('1');
 await dialog.getByLabel('作品标题').fill('上海 · 同一个地标');
 await dialog.getByRole('button',{name:'横幅 16:9'}).click();
 const downloading=page.waitForEvent('download'); await out.click();
 const png=await readFile((await (await downloading).path())!);
 expect(png.subarray(0,8).toString('hex')).toBe('89504e470d0a1a0a');
 expect([png.readUInt32BE(16),png.readUInt32BE(20)]).toEqual([1920,1080]);
 await info.attach('landscape-png',{body:png,contentType:'image/png'});
 await info.attach('desktop-ui',{body:await page.screenshot(),contentType:'image/png'});
 await page.keyboard.press('Escape');await page.getByRole('button',{name:'同址双时刻',exact:true}).click();
 await expect(dialog.getByLabel('作品标题')).toHaveValue('上海 · 同一个地标');
 await expect(out).toBeDisabled();
});
test('mobile: native portrait, drag to reveal, clear; no false map on network failure',async({page},info)=>{
 await page.setViewportSize({width:390,height:844});
 await page.route('https://tiles.openfreemap.org/**',r=>r.abort());
 await page.goto('./');
 await page.getByRole('button',{name:'同址双时刻',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'同址双时刻'});
 await dialog.getByLabel('选择较早照片文件').setInputFiles(await fixture(page,false));
 await dialog.getByLabel('选择较晚照片文件').setInputFiles(await fixture(page,true));
 const out=dialog.getByRole('button',{name:'导出对照 PNG'});
 await expect(out).toBeEnabled({timeout:30_000});
 await dialog.getByRole('button',{name:'擦拭对比'}).click();
 const layer=dialog.locator('.moment-drag');await layer.scrollIntoViewIfNeeded();
 const b=(await layer.boundingBox())!;
 await page.mouse.move(b.x+b.width*.45,b.y+b.height*.4);await page.mouse.down();await page.mouse.move(b.x+b.width*.67,b.y+b.height*.4);await page.mouse.up();
 await expect(dialog.getByRole('slider',{name:'擦拭两次时刻'})).toHaveValue('67');
 expect(await dialog.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(3);
 await info.attach('mobile-ui',{body:await page.screenshot(),contentType:'image/png'});
 await dialog.getByRole('button',{name:'加入当前位置地图'}).click();
 await expect(dialog.getByText('地图暂时没有加载成功。照片还在，可以重试或直接导出无地图版本。')).toBeVisible({timeout:45_000});
 const downloading=page.waitForEvent('download');await out.click();const png=await readFile((await (await downloading).path())!);
 expect([png.readUInt32BE(16),png.readUInt32BE(20)]).toEqual([1080,1920]);
 await info.attach('portrait-png',{body:png,contentType:'image/png'});
 await dialog.getByRole('button',{name:'清空此相框'}).click();await expect(out).toBeDisabled();
});

test('live photo check: fixed Shanghai map under a real pair; capture both layouts @live-visual',async({page,request},info)=>{
 test.setTimeout(180_000);
 const assets=await Promise.all(['day','night'].map(async time=>{
  const response=await request.get('https://raw.githubusercontent.com/blackkcold/Travel-Studio/2a55943311dbf9b61376b3205d6ebb584e8f1cf0/public/demo/bund-'+time+'.jpg',{timeout:15_000});
  if(!response.ok())throw new Error('样片未能从固定归档读取。');
  return {name:'bund-'+time+'.jpg',mimeType:'image/jpeg',buffer:await response.body()};
 }));
 await page.goto('./');
 await page.locator('.welcome-card').getByRole('button',{name:'添加地点',exact:true}).click();
 const place=page.getByRole('dialog',{name:'添加一站'});
 await place.getByLabel('地点名称').fill('上海外滩');
 await place.getByLabel('经度（WGS84）').fill('121.4892');
 await place.getByLabel('纬度（WGS84）').fill('31.2401');
 await place.getByRole('button',{name:'确认地点与到访'}).click();
 await page.getByRole('button',{name:'同址双时刻',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'同址双时刻'});
 await dialog.getByLabel('选择较早照片文件').setInputFiles(assets[0]);
 await dialog.getByLabel('选择较晚照片文件').setInputFiles(assets[1]);
 await dialog.getByLabel('作品标题').fill('上海 · 外滩昼夜');
 await dialog.getByLabel('较早时刻').fill('日景');
 await dialog.getByLabel('较晚时刻').fill('夜景');
 await dialog.getByLabel('地点文字（可留空）').fill('中国 · 上海外滩');
 await dialog.getByRole('button',{name:'横幅 16:9'}).click();
 await dialog.getByRole('button',{name:'加入当前位置地图'}).click();
 await expect(dialog.getByText('真实地图已加载',{exact:true})).toBeVisible({timeout:45_000});
 await expect(dialog.getByText(/地图参考：旅行地图当前取景/)).toBeVisible();
 await dialog.getByRole('button',{name:'擦拭对比'}).click();
 const area=()=>dialog.locator('canvas').evaluate(c=>{
  const canvas=c as HTMLCanvasElement;return Array.from(canvas.getContext('2d')!.getImageData(1550,200,120,86).data);
 });
 const before=await area();
 const range=dialog.getByRole('slider',{name:'擦拭两次时刻'});await range.fill('32');
 expect(await area()).toEqual(before);
 const dl=page.waitForEvent('download');await dialog.getByRole('button',{name:'导出对照 PNG'}).click();
 const png=await readFile((await(await dl).path())!);expect([png.readUInt32BE(16),png.readUInt32BE(20)]).toEqual([1920,1080]);
 await writeFile(info.outputPath('Shanghai-landscape-1920x1080.png'),png);
 await dialog.locator('canvas').scrollIntoViewIfNeeded();
 await page.screenshot({path:info.outputPath('Shanghai-desktop.png')});
 await page.setViewportSize({width:390,height:844});
 await dialog.getByRole('button',{name:'竖幅 9:16'}).click();
 await dialog.getByRole('button',{name:'加入当前位置地图'}).click();
 await expect(dialog.getByText('真实地图已加载',{exact:true})).toBeVisible({timeout:45_000});
 const mobile=dialog.locator('canvas');
 const mapPixel=()=>mobile.evaluate(c=>{
  const canvas=c as HTMLCanvasElement,ctx=canvas.getContext('2d')!;
  // The source-credit footer reserves height; locate its upper edge to sample
  // the actual map, not a fixed row inside the new footer.
  const strip=ctx.getImageData(1,0,1,canvas.height).data;
  let boundary=canvas.height;
  while(boundary>0){const i=(boundary-1)*4;if(strip[i]!==21||strip[i+1]!==34||strip[i+2]!==39)break;boundary--;}
  return Array.from(ctx.getImageData(130,boundary-350,90,55).data);
 });
 const portraitMap=await mapPixel();await range.fill('70');expect(await mapPixel()).toEqual(portraitMap);
 const portraitDL=page.waitForEvent('download');await dialog.getByRole('button',{name:'导出对照 PNG'}).click();
 const portrait=await readFile((await(await portraitDL).path())!);
 expect([portrait.readUInt32BE(16),portrait.readUInt32BE(20)]).toEqual([1080,1920]);
 await writeFile(info.outputPath('Shanghai-portrait-1080x1920.png'),portrait);
 await mobile.scrollIntoViewIfNeeded();
 await page.screenshot({path:info.outputPath('Shanghai-mobile-portrait.png')});
 await dialog.getByLabel('选择较晚照片文件').setInputFiles(await fixture(page,true));
 await expect(dialog.getByText('真实地图已加载',{exact:true})).toHaveCount(0);
 await expect(dialog.getByRole('button',{name:'加入当前位置地图'})).toBeEnabled();
 await expect(dialog.getByLabel('地点文字（可留空）')).toHaveValue('中国 · 上海外滩');
});

test('replacing a source invalidates an in-flight map but retains user-written captions',async({page})=>{
 let release!:()=>void;
 const gate=new Promise<void>(resolve=>{release=resolve;});
 await page.route('https://tiles.openfreemap.org/**',async r=>{await gate;await r.abort().catch(()=>{});});
 try{
  await page.goto('./');
  await page.getByRole('button',{name:'同址双时刻',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'同址双时刻'});
  const early=dialog.getByLabel('选择较早照片文件'), late=dialog.getByLabel('选择较晚照片文件');
  const before=await fixture(page,false), after=await fixture(page,true);
  await early.setInputFiles(before);await late.setInputFiles(after);
  await dialog.getByLabel('地点文字（可留空）').fill('保留的手写地点');
  const map=dialog.getByRole('button',{name:'加入当前位置地图'});
  await map.click();await expect(map).toBeDisabled();
  await early.setInputFiles(after);
  await expect(map).toBeEnabled();
  release();await expect(dialog.getByLabel('地点文字（可留空）')).toHaveValue('保留的手写地点');
  await expect(dialog.getByText('真实地图已加载',{exact:true})).toHaveCount(0);
  await expect(dialog.getByRole('alert')).toHaveCount(0);
 }finally{release();}
});


test('sequence: full shots, preview/export parity, playback and mode isolation',async({page})=>{
 // Isolate the animation from unrelated atlas traffic. The separate live test owns actual tiles.
 await page.route('https://tiles.openfreemap.org/**',route=>route.abort());
 await page.clock.install({time:new Date('2026-01-01T00:00:00Z')});
 await page.goto('./');
 await page.getByRole('button',{name:'同址双时刻',exact:true}).click();
 const d=page.getByRole('dialog',{name:'同址双时刻'});
 await d.getByLabel('选择较早照片文件').setInputFiles(await fixture(page,false));
 await d.getByLabel('选择较晚照片文件').setInputFiles(await fixture(page,true));
 const track=d.getByRole('slider',{name:'序列进度'}),canvas=d.locator('canvas');
 await expect(d.getByRole('button',{name:'播放序列'})).toBeEnabled();
 await expect(track).toHaveValue('50');
 await expect(d.locator('.moment-drag')).toHaveCount(0);
 // Wait inside the page: on CPU-backed CI a single canvas readback can outlast an entire Node-side poll.
 const endpoint=async(value:string,expected:number[])=>{
  await track.fill(value);
  await expect(track).toHaveValue(value);
  await page.waitForFunction(rgb=>{
   const el=document.querySelector<HTMLCanvasElement>('.moment-paper canvas')!;
   const actual=el.getContext('2d')!.getImageData(100,10,1,1).data;
   return rgb.every((n,i)=>actual[i]===n);
  },expected);
 };
 await endpoint('0',[233,171,123,255]);
 await endpoint('100',[53,70,102,255]);
 // Advance real app RAF callbacks under a deterministic clock rather than racing the 5.4 s clip.
 await page.clock.pauseAt(new Date('2026-01-01T01:00:00Z'));
 await d.getByRole('button',{name:'播放序列'}).click();
 await page.clock.runFor(80);
 const moving=Number(await track.inputValue());
 expect(moving).toBeGreaterThan(0);expect(moving).toBeLessThan(90);
 await d.getByRole('button',{name:'暂停序列'}).click();
 const stopped=await track.inputValue();
 await page.clock.runFor(160);expect(await track.inputValue()).toBe(stopped);
 await page.clock.resume();
 await d.getByRole('button',{name:'回到双镜'}).click();await expect(track).toHaveValue('50');
 for(const name of ['竖幅 9:16','横幅 16:9']){
  await d.getByRole('button',{name}).click();
  const dl=page.waitForEvent('download');await d.getByRole('button',{name:'导出对照 PNG'}).click();
  const png=await readFile((await(await dl).path())!);
  const mismatch=await canvas.evaluate(async(node,encoded)=>{ const el=node as HTMLCanvasElement;
    const img=new Image();img.src='data:image/png;base64,'+encoded;await img.decode();
    const ref=document.createElement('canvas');ref.width=img.width;ref.height=img.height;
    if(img.width!==el.width||img.height!==el.height)return -1;
    const ctx=ref.getContext('2d')!;ctx.drawImage(img,0,0);
    const a=ctx.getImageData(0,0,img.width,img.height).data,b=el.getContext('2d')!.getImageData(0,0,img.width,img.height).data;
    let different=0;for(let i=0;i<a.length;i++)if(a[i]!==b[i])different++;
    return different;
  },png.toString('base64'));
  expect(mismatch).toBe(0);
 }
 await track.fill('29');
 await d.getByRole('button',{name:'擦拭对比'}).click();
 await d.getByRole('slider',{name:'擦拭两次时刻'}).fill('74');
 await d.getByRole('button',{name:'双镜序列'}).click();await expect(track).toHaveValue('29');
 await d.getByRole('button',{name:'清空此相框'}).click();await expect(track).toHaveValue('50');
});

test('mobile attribution: measured receipt footer, decoded PNG parity, and no-map fallback',async({page},info)=>{
 test.setTimeout(240_000);
 const credits=['OpenFreeMap · https://openfreemap.org/','© OpenMapTiles · https://openmaptiles.org/','© OpenStreetMap contributors · https://www.openstreetmap.org/copyright'];
 await page.setViewportSize({width:390,height:844});
 await page.route('https://tiles.openfreemap.org/**',route=>route.abort());
 // Replace only the map service at its module port, using a self-authored synthetic
 // canvas, not a captured or redistributed map/tiles. The actual tool UI and
 // both preview and export paths remain untouched.
 await page.route('**/src/map/index.ts*',async route=>{
  const response=await route.fetch();
  const body=(await response.text())+`\nexport async function renderMapFrame(spec){
   const canvas=document.createElement('canvas');canvas.width=spec.logicalWidth;canvas.height=spec.logicalHeight;
   const ctx=canvas.getContext('2d');ctx.fillStyle='#c8d8c0';ctx.fillRect(0,0,canvas.width,canvas.height);
   ctx.fillStyle='#8ebdc3';ctx.beginPath();ctx.moveTo(canvas.width*.76,0);ctx.lineTo(canvas.width*.44,canvas.height);ctx.lineTo(canvas.width*.63,canvas.height);ctx.lineTo(canvas.width*.92,0);ctx.fill();
   ctx.strokeStyle='#f8f4e5';ctx.lineWidth=8;for(let i=1;i<10;i++){ctx.beginPath();ctx.moveTo(0,canvas.height*i/10);ctx.lineTo(canvas.width,canvas.height*(i+1)/10);ctx.stroke();}
   ctx.fillStyle='#425d53';ctx.font='20px sans-serif';ctx.fillText('SYNTHETIC MAP FIXTURE',14,32);
   return {canvas,receipt:{printAttribution:${JSON.stringify(credits)}},dispose(){canvas.width=1;canvas.height=1;}};
  }\n`;
  await route.fulfill({response,body});
 });
 await page.addInitScript(()=>{
  const proto=CanvasRenderingContext2D.prototype;
  const oldFill=proto.fillText,oldTransform=proto.setTransform;
  const sample=(()=>{let calls:{text:string;x:number;y:number;font:string;fill:string;width:number}[]=[];return {reset:()=>calls=[],get:()=>calls,add:(v:typeof calls[number])=>calls.push(v)};})();
  (window as unknown as {momentPaint:typeof sample}).momentPaint=sample;
  proto.setTransform=function(...args:[number,number,number,number,number,number]|[DOMMatrix2DInit?]){const c=this.canvas;if(c.getAttribute('aria-label')==='同址双时刻相框预览')sample.reset();return Reflect.apply(oldTransform,this,args);};
  proto.fillText=function(text:string,x:number,y:number,maxWidth?:number){if(this.canvas.getAttribute('aria-label')==='同址双时刻相框预览')sample.add({text,x,y,font:this.font,fill:String(this.fillStyle),width:this.measureText(text).width});return maxWidth===undefined?oldFill.call(this,text,x,y):oldFill.call(this,text,x,y,maxWidth);};
 });
 await page.goto('./');
 await page.getByRole('button',{name:'同址双时刻',exact:true}).click();
 const d=page.getByRole('dialog',{name:'同址双时刻'}),canvas=d.locator('canvas'),out=d.getByRole('button',{name:'导出对照 PNG'});
 await d.getByLabel('选择较早照片文件').setInputFiles(await fixture(page,false));
 await d.getByLabel('选择较晚照片文件').setInputFiles(await fixture(page,true));
 await expect(out).toBeEnabled();
 await d.getByLabel('作品标题').fill('长标题：不同时间的照片对照 · 时间、地标与地点');
 await d.getByLabel('地点文字（可留空）').fill('中国 · 合成场景 / 非真实照片位置；独立地点文字');
 await d.getByLabel('较早时刻').fill('2026-01-01 07:30');
 await d.getByLabel('较晚时刻').fill('2026-12-31 18:20');
 await d.getByRole('button',{name:'擦拭对比'}).click();
 const receipt:unknown[]=[];
 for(const shape of ['竖幅 9:16','横幅 16:9']){
  await d.getByRole('button',{name:shape}).click();
  await d.getByRole('button',{name:'加入当前位置地图'}).click();
  await expect(d.getByText('真实地图已加载',{exact:true})).toBeVisible();
  await canvas.scrollIntoViewIfNeeded();
  for(const mode of ['擦拭对比','双镜序列']){
   await d.getByRole('button',{name:mode}).click();
   const track=d.getByRole('slider',{name:mode==='擦拭对比'?'擦拭两次时刻':'序列进度'});
   for(const position of ['25','50','75']){
   await track.fill(position);
   const dl=page.waitForEvent('download');await out.click();const png=await readFile((await(await dl).path())!);
   const measured=await canvas.evaluate(async(node,encoded)=>{
    const el=node as HTMLCanvasElement;
    const context=el.getContext('2d')!;
    const img=new Image();img.src='data:image/png;base64,'+encoded;await img.decode();
    const copy=document.createElement('canvas');copy.width=img.width;copy.height=img.height;const ctx=copy.getContext('2d')!;ctx.drawImage(img,0,0);
    const a=ctx.getImageData(0,0,img.width,img.height).data,b=context.getImageData(0,0,img.width,img.height).data;
    let differences=0;for(let i=0;i<a.length;i++)if(a[i]!==b[i])differences++;
    const calls=(window as unknown as {momentPaint:{get:()=>{text:string;x:number;y:number;font:string;fill:string;width:number}[]}}).momentPaint.get().filter(c=>c.font.startsWith('600 '));
    const cssWidth=el.getBoundingClientRect().width;
    return {w:img.width,h:img.height,cssWidth,differences,calls,cssFont:Number(/(\d+)px/.exec(calls[0]?.font??'')?.[1])*cssWidth/el.width,
     footer:Array.from(context.getImageData(2,el.height-2,1,1).data)};
   },png.toString('base64'));
   expect([measured.w,measured.h]).toEqual(shape.startsWith('竖')?[1080,1920]:[1920,1080]);
   expect(measured.differences).toBe(0);
   expect(measured.footer).toEqual([21,34,39,255]);
   expect(measured.cssFont).toBeGreaterThanOrEqual(12);
   const joined=measured.calls.map(c=>c.text).join('').replace(/\s/g,'');
   for(const value of ['地图参考','OpenFreeMap','© OpenMapTiles','© OpenStreetMap contributors','openfreemap.org','openmaptiles.org','www.openstreetmap.org/copyright'])expect(joined).toContain(value.replace(/\s/g,''));
   for(const call of measured.calls){expect(call.x+call.width).toBeLessThanOrEqual(measured.w-31);expect(call.fill).toBe('#ffffff');expect(call.y).toBeLessThan(measured.h);}
   const name=(shape.startsWith('竖')?'portrait':'landscape')+'-'+(mode==='擦拭对比'?'wipe':'sequence')+'-'+position;
   receipt.push({name,...measured});
   if(position==='50'){
    await writeFile(info.outputPath(name+'-decoded.png'),png);
    await canvas.scrollIntoViewIfNeeded();await page.screenshot({path:info.outputPath(name+'-app.png')});
    const decoded=await page.context().newPage();
    await decoded.setViewportSize({width:390,height:844});
    await decoded.setContent('<body style="margin:0;background:#eee;display:flex;justify-content:center;align-items:flex-start"><img style="width:'+measured.cssWidth+'px;height:auto" src="data:image/png;base64,'+png.toString('base64')+'"></body>');
    await decoded.locator('img').evaluate(async(img)=>await (img as HTMLImageElement).decode());
    await decoded.screenshot({path:info.outputPath(name+'-decoded-mobile.png')});
    await decoded.close();
   }
   }
   if(mode==='双镜序列'){
    for(const endpoint of ['0','100']){
     await track.fill(endpoint);
     await expect.poll(()=>canvas.evaluate(node=>Array.from((node as HTMLCanvasElement).getContext('2d')!.getImageData(2,(node as HTMLCanvasElement).height-2,1,1).data))).not.toEqual([21,34,39,255]);
     expect(await page.evaluate(()=>JSON.stringify((window as unknown as {momentPaint:{get:()=>unknown}}).momentPaint.get()))).not.toContain('OpenStreetMap');
    }
    await track.fill('50');
   }
  }
  // Same artwork with a removed map must not print any map source credit or
  // leave the attribution footer's background behind.
  await d.getByRole('button',{name:'移除地图'}).click();
  await expect(d.getByText('真实地图已加载',{exact:true})).toHaveCount(0);
  await expect.poll(()=>canvas.evaluate(node=>Array.from((node as HTMLCanvasElement).getContext('2d')!.getImageData(2,(node as HTMLCanvasElement).height-2,1,1).data))).not.toEqual([21,34,39,255]);
  expect(await page.evaluate(()=>JSON.stringify((window as unknown as {momentPaint:{get:()=>unknown}}).momentPaint.get()))).not.toContain('OpenStreetMap');
 }
 await writeFile(info.outputPath('attribution-measurements.json'),JSON.stringify(receipt,null,2));
});
