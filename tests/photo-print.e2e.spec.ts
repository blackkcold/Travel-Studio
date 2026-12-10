import {expect,test} from '@playwright/test';
import {readFile} from 'node:fs/promises';
import {ALL_FORMATS,BufferSource,EncodedPacketSink,Input} from 'mediabunny';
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
  // Compare pixels well away from the mask gradient and metadata.
  const sample=()=>preview.evaluate(node=>{
    const canvas=node as HTMLCanvasElement, ctx=canvas.getContext('2d')!;
    const at=(y:number)=>Array.from(ctx.getImageData(Math.round(canvas.width*.19),Math.round(canvas.height*y),Math.round(canvas.width*.38),12).data);
    return {mapBand:at((44+1090*.645)/1320),foreground:at((44+1090*.90)/1320)};
  });
  await expect(tool.getByRole('slider',{name:'前景主体占比'})).toHaveValue('54');
  await tool.getByRole('combobox',{name:'叠加范围'}).selectOption('sky');
  const cover=tool.getByRole('slider',{name:'地图覆盖高度'});
  await expect(cover).toHaveValue('56');
  const originalCoverage=await sample();
  await cover.fill('72');
  const expanded=await sample();
  const difference=(a:number[],b:number[])=>a.map((value,i)=>Math.abs(value-b[i]));
  expect(Math.max(...difference(expanded.mapBand,originalCoverage.mapBand))).toBeGreaterThan(10);
  // Compositing changes the browser's sampling path, allowing small 8-bit rounding differences.
  const foregroundDelta=difference(expanded.foreground,originalCoverage.foreground);
  expect(foregroundDelta.reduce((sum,value)=>sum+value,0)/foregroundDelta.length).toBeLessThan(1);
  await cover.fill('72');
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
  const paperFormat=tool.getByRole('combobox',{name:'相纸版式'});
  const videoFormat=tool.getByRole('combobox',{name:'视频方向'});
  await paperFormat.selectOption('landscape');
  await expect(videoFormat).toHaveValue('landscape');
  await videoFormat.selectOption('portrait');
  await expect(paperFormat).toHaveValue('portrait');
  await expect(tool.getByText('真实地图已加载',{exact:true})).toBeVisible({timeout:45000});
  await tool.getByRole('button',{name:'预览出纸动画'}).click();
  await expect(tool.getByLabel('相纸翻面动画')).toBeVisible();
  const verifyFilm=async(width:number,height:number,fps:number)=>{
    const waiting=page.waitForEvent('download',{timeout:process.env.TRAVEL_4K==='1'?540_000:90_000});
    await tool.getByRole('button',{name:'导出相纸视频'}).click();
    const video=await waiting, filename=video.suggestedFilename(), path=info.outputPath(filename);
    expect(filename).toMatch(/\.(mp4|webm)$/);
    expect(filename).not.toContain('-realtime');
    await video.saveAs(path);
    const input=new Input({formats:ALL_FORMATS,source:new BufferSource(await readFile(path))});
    try{
      const track=await input.getPrimaryVideoTrack();
      expect(await track?.getDisplayWidth()).toBe(width);expect(await track?.getDisplayHeight()).toBe(height);
      expect(await input.computeDuration()).toBeCloseTo(5.7,2);
      const times:number[]=[];
      for await(const packet of new EncodedPacketSink(track!).packets(undefined,undefined,{metadataOnly:true}))times.push(packet.timestamp);
      times.sort((a,b)=>a-b);
      expect(times).toHaveLength(Math.round(5.7*fps));
      expect(Math.max(...times.map((time,i)=>Math.abs(time-i/fps)))).toBeLessThan(.002);
    }finally{input.dispose();}
  };
  if(process.env.TRAVEL_4K==='1'){
    test.setTimeout(1_100_000);
    await tool.getByRole('combobox',{name:'视频分辨率'}).selectOption('2160');
    await tool.getByRole('combobox',{name:'视频帧率'}).selectOption('60');
    await videoFormat.selectOption('landscape');
    await expect(paperFormat).toHaveValue('landscape');
    await expect(tool.getByText('真实地图已加载',{exact:true})).toBeVisible({timeout:45000});
    await verifyFilm(3840,2160,60);
    await videoFormat.selectOption('portrait');
    await expect(paperFormat).toHaveValue('portrait');
    await expect(tool.getByText('真实地图已加载',{exact:true})).toBeVisible({timeout:45000});
    await verifyFilm(2160,3840,60);
  }else if(await page.evaluate(()=>typeof VideoEncoder!=='undefined')){
    await verifyFilm(720,1280,30);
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
