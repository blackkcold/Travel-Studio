import {expect,test} from '@playwright/test';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {UNKNOWN_PHOTO} from './helpers/app';

test('local color specimen from actual home entry: edit, sample, export native sizes and recover',async({page},info)=>{
  const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto('./');
  await page.getByRole('button',{name:'色彩标本',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'色彩标本'});
  await expect(dialog.getByText('先选择一张照片')).toBeVisible();
  const chooser=page.waitForEvent('filechooser');
  await dialog.getByRole('button',{name:'导入照片'}).click();
  await (await chooser).setFiles(UNKNOWN_PHOTO);
  const preview=dialog.getByLabel('色彩标本预览');
  await expect(preview).toBeVisible({timeout:90000});
  await expect.poll(()=>preview.evaluate(c=>(c as HTMLCanvasElement).width)).toBe(1800);
  await dialog.getByLabel('标本标题').fill('旅途的色彩');
  await dialog.getByLabel('标本日期（可选）').fill('2026.12.25');
  const bounds=await preview.boundingBox();expect(bounds).not.toBeNull();
  await preview.click({position:{x:bounds!.width*.6,y:bounds!.height*.45}});
  await expect(dialog.getByRole('slider',{name:'横向位置'})).not.toHaveValue('50');
  await dialog.getByRole('slider',{name:'横向位置'}).fill('95');
  await dialog.getByRole('slider',{name:'纵向位置'}).fill('80');
  await dialog.getByRole('button',{name:'取当前点'}).click();
  const selected=await dialog.locator('.specimen-swatches button[aria-pressed=true]').getAttribute('aria-label');
  await dialog.getByRole('button',{name:'在本机保存草稿'}).click();
  await expect(dialog.locator('.specimen-status')).toContainText('草稿已保存');
  for(const [label,width,height] of [['竖幅 4:5',1800,2250],['横幅 8:5',2400,1500]] as const){
    await dialog.getByRole('button',{name:label}).click();
    await expect.poll(()=>preview.evaluate(c=>(c as HTMLCanvasElement).width)).toBe(width);
    const waiting=page.waitForEvent('download');
    await dialog.getByRole('button',{name:'导出 PNG'}).click();
    const download=await waiting,path=info.outputPath(width+'.png');await download.saveAs(path);
    const png=await readFile(path);
    expect(png.readUInt32BE(16)).toBe(width);expect(png.readUInt32BE(20)).toBe(height);
    expect(png.includes(Buffer.from('eXIf'))).toBe(false);
    await dialog.screenshot({path:info.outputPath(width+'-desktop.png')});
  }
  await dialog.getByRole('button',{name:'关闭'}).click();
  await page.reload();
  await page.getByRole('button',{name:'色彩标本',exact:true}).click();
  await expect(dialog.getByLabel('标本标题')).toHaveValue('旅途的色彩');
  await expect(dialog.getByLabel('标本日期（可选）')).toHaveValue('2026.12.25');
  await expect(dialog.locator('.specimen-swatches button[aria-pressed=true]')).toHaveAttribute('aria-label',selected!);
  await page.setViewportSize({width:390,height:844});
  await expect(dialog).toBeVisible();
  await expect.poll(()=>dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  await dialog.evaluate(el=>el.scrollTop=0);
  await dialog.screenshot({path:info.outputPath('mobile.png')});
  await dialog.getByRole('button',{name:'关闭'}).click();
  await expect(page.getByRole('button',{name:'色彩标本',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'色彩标本',exact:true}).click();
  await expect(dialog.getByLabel('标本标题')).toHaveValue('旅途的色彩');
  await dialog.getByRole('button',{name:'清除已保存草稿'}).click();
  await expect(dialog.locator('.specimen-status')).toContainText('已清除');
  await dialog.getByRole('button',{name:'关闭'}).click();
  expect(errors).toEqual([]);
});


// Self-authored procedural 16 x 24 AVIF (Pillow 13.0.0, RGB gradient, no metadata).
// A complete ISO BMFF image exercises the content-sniffing path rather than just a fake extension.
const avif=Buffer.from('AAAAIGZ0eXBhdmlmAAAAAGF2aWZtaWYxbWlhZk1BMUIAAADrbWV0YQAAAAAAAAAhaGRscgAAAAAAAAAAcGljdAAAAAAAAAAAAAAAAAAAAAAOcGl0bQAAAAAAAQAAAB5pbG9jAAAAAEQAAAEAAQAAAAEAAAETAAAARgAAAChpaW5mAAAAAAABAAAAGmluZmUCAAAAAAEAAGF2MDFDb2xvcgAAAABqaXBycAAAAEtpcGNvAAAAFGlzcGUAAAAAAAAAEAAAABgAAAAQcGl4aQAAAAADCAgIAAAADGF2MUOBAAwAAAAAE2NvbHJuY2x4AAEADQAGgAAAABdpcG1hAAAAAAAAAAEAAQQBAoMEAAAATm1kYXQSAAoJGA0+7RAQ0GhAMjcUx4eGZQIIIJ5VAAAAVX4vxUlQXkU67J0dqIYEBwSqIAJaBfKF2uym8SHzdkVB+1SoEv2Dky3A','base64');
const portrait=resolve('tests/fixtures/photos/synthetic-orientation6.jpg');
const expectedAccept='image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp';

async function projectCounts(page:import('@playwright/test').Page){
  return page.evaluate(async()=>{
    const db=await new Promise<IDBDatabase>((resolve,reject)=>{const r=indexedDB.open('travel-studio-v1');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
    try{
      const tx=db.transaction(['assets','projects'],'readonly');
      const assets=tx.objectStore('assets').getAllKeys(),projects=tx.objectStore('projects').getAll();
      await new Promise<void>((resolve,reject)=>{tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);});
      return {assets:assets.result as string[],photos:projects.result.flatMap(p=>p.library.photos).map(p=>p.assetId as string)};
    }finally{db.close();}
  });
}
for(const {width,height} of [{width:1440,height:900},{width:390,height:844}]){
  test('actual picker and drop preserve unsupported source, then import portrait ('+width+'px)',async({page},info)=>{
    await page.setViewportSize({width,height});
    const avifPath=info.outputPath('unsupported-procedural.avif');
    await writeFile(avifPath,avif);
    expect(avif.toString('ascii',4,12)).toBe('ftypavif');
    const portraitBytes=await readFile(portrait);
    const portraitHash=createHash('sha256').update(portraitBytes).digest('hex');
    await page.goto('./');
    await expect(page.getByRole('button',{name:'色彩标本',exact:true})).toBeVisible();
    await expect(page.getByTestId('photo-input')).toHaveAttribute('accept',expectedAccept);
    // Drag and drop bypasses the native chooser's accept list.
    const data=await page.evaluateHandle(bytes=>{const dt=new DataTransfer();dt.items.add(new File([new Uint8Array(bytes)],'dropped-procedural.avif',{type:'image/avif'}));return dt;},Array.from(avif));
    await page.locator('.workspace-dropzone').dispatchEvent('drop',{dataTransfer:data});
    await data.dispose();
    await expect(page.locator('.toast')).toContainText('已导入 0 张');
    await expect(page.locator('.toast')).toContainText('dropped-procedural.avif');
    await expect(page.locator('.toast')).toContainText('此版本不解码 HEIC/HEIF/AVIF');
    await expect(page.locator('.toast')).toContainText('原文件未修改');
    expect(await projectCounts(page)).toEqual({assets:[],photos:[]});
    await page.locator('.toast').getByRole('button',{name:'关闭提示'}).click();
    // The same valid unsupported original forced into the real specimen picker must be
    // rejected in the active dialog (not a toast hidden behind it).
    await page.getByRole('button',{name:'色彩标本',exact:true}).click();
    const dialog=page.getByRole('dialog',{name:'色彩标本'});
    await expect(dialog.getByText('支持静态 JPEG、PNG、WebP。',{exact:false})).toBeVisible();
    let chooser=page.waitForEvent('filechooser');
    await dialog.getByRole('button',{name:'导入照片',exact:true}).click();
    await (await chooser).setFiles(avifPath);
    const notice=dialog.locator('.specimen-import-notice');
    await expect(notice).toContainText('unsupported-procedural.avif');
    await expect(notice).toContainText('此版本不解码 HEIC/HEIF/AVIF');
    await expect(notice).toContainText('原文件未修改');
    await expect(dialog.getByText('先选择一张照片')).toBeVisible();
    await expect(dialog.getByLabel('色彩标本预览')).toHaveCount(0);
    expect(await projectCounts(page)).toEqual({assets:[],photos:[]});
    expect(await readFile(avifPath)).toEqual(avif);
    await dialog.screenshot({path:info.outputPath('unsupported-'+width+'.png')});
    // Recover by choosing an actual JPEG encoded with EXIF orientation 6 (portrait
    // after decoding). This exercises the existing import, not a new decoder.
    chooser=page.waitForEvent('filechooser');
    await dialog.getByRole('button',{name:'导入照片',exact:true}).click();
    await (await chooser).setFiles(portrait);
    const preview=dialog.getByLabel('色彩标本预览');
    await expect(preview).toBeVisible({timeout:90000});
    await expect.poll(()=>preview.evaluate(c=>[(c as HTMLCanvasElement).width,(c as HTMLCanvasElement).height])).toEqual([1800,2250]);
    await expect(dialog.getByLabel('标本照片').locator('option')).toHaveText(['synthetic-orientation6.jpg']);
    await expect.poll(async()=>(await projectCounts(page)).photos).toEqual([portraitHash]);
    expect((await projectCounts(page)).assets).toContain(portraitHash);
    expect(await readFile(portrait)).toEqual(portraitBytes);
    await expect.poll(()=>dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
    await dialog.evaluate(el=>el.scrollTop=0);
    await dialog.screenshot({path:info.outputPath('portrait-'+width+'.png')});
  });
}
