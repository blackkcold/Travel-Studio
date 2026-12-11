import { expect,test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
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
