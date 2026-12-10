import {expect,test} from '@playwright/test';
import {readFile} from 'node:fs/promises';
import {GPS_PHOTOS,UNKNOWN_PHOTO} from './helpers/app';

test('photo print from original GPS photo: skyline, real map, PNG and animated video',async({page},info)=>{
  const faults:string[]=[];page.on('pageerror',error=>faults.push(error.message));
  await page.goto('./');
  await page.getByTestId('photo-input').setInputFiles(GPS_PHOTOS[0]);
  await expect(page.getByText('已导入 1 张',{exact:false})).toBeVisible();
  await page.getByRole('button',{name:'地图相纸',exact:true}).click();
  const tool=page.getByRole('dialog',{name:'地图相纸'});
  await expect(tool.getByLabel('经度',{exact:true})).toHaveValue(/^135\.7844/);
  await tool.getByLabel('地名',{exact:true}).fill('Kyoto');
  await tool.getByLabel('地点副标题',{exact:true}).fill('Japan · Higashiyama');
  await expect.poll(async()=> (await tool.innerText()).match(/真实地图已加载|地图、字体或地形资源等待超时|加载真实|TypeError/)?.[0]??'',{timeout:45000}).toBe('真实地图已加载');
  const preview=tool.getByLabel('地图相纸预览');await expect(preview).toBeVisible();
  const skyline=await preview.evaluate(node=>{
    const c=node as HTMLCanvasElement;return c.toDataURL();
  });
  await tool.getByRole('button',{name:'描出天际线'}).click();
  await preview.click({position:{x:95,y:120}});
  await tool.getByRole('button',{name:'完成描边'}).click();
  const changed=await preview.evaluate(node=>(node as HTMLCanvasElement).toDataURL());
  expect(changed).not.toEqual(skyline);
  const pngWait=page.waitForEvent('download');
  await tool.getByRole('button',{name:'导出 PNG',exact:true}).click();
  const png=await pngWait;
  await png.saveAs(info.outputPath('kyoto-print.png'));
  const data=await readFile(info.outputPath('kyoto-print.png'));
  expect(data.readUInt32BE(16)).toBe(1800);expect(data.readUInt32BE(20)).toBe(2640);
  await tool.getByRole('button',{name:'预览出纸动画'}).click();
  await expect(tool.getByLabel('相纸翻面动画')).toBeVisible();
  if(await tool.getByRole('button',{name:'导出相纸视频'}).isEnabled()){
    const videoWait=page.waitForEvent('download',{timeout:25000});
    await tool.getByRole('button',{name:'导出相纸视频'}).click();
    const video=await videoWait;
    expect(video.suggestedFilename()).toMatch(/\.(mp4|webm)$/);
    await video.saveAs(info.outputPath(video.suggestedFilename()));
    expect((await readFile(info.outputPath(video.suggestedFilename()))).length).toBeGreaterThan(10_000);
  }
  expect(faults).toEqual([]);
});

test('no GPS never fabricates a map or enables export',async({page})=>{
  await page.goto('./');await page.getByTestId('photo-input').setInputFiles(UNKNOWN_PHOTO);
  await expect(page.getByText('已导入 1 张',{exact:false})).toBeVisible();
  await page.getByRole('button',{name:'地图相纸',exact:true}).click();
  const tool=page.getByRole('dialog',{name:'地图相纸'});
  await expect(tool.getByText('没有有效定位。',{exact:false})).toBeVisible();
  await expect(tool.getByRole('button',{name:'导出 PNG',exact:true})).toBeDisabled();
});
