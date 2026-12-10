import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
const key='travel-studio.guide';

test('a new visitor can create, restyle and export from the temporary demo without uploading',async({page,context},info)=>{
  await page.goto('./');
  await page.getByRole('button',{name:'体验示例',exact:true}).click();
  await expect(page.getByRole('region',{name:'示例工作区'}).or(page.getByRole('complementary',{name:'示例工作区'}))).toBeVisible();
  await expect(page.getByText('从地图到纪念卡',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'创作纪念卡',exact:true}).click();
  await expect(page.getByText('让作品换一种风格',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'试用复古海报'}).click();
  await page.getByRole('button',{name:'打开导出',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'把这段旅程带走'});
  await dialog.getByRole('button',{name:'生成图片'}).click();
  const verified=dialog.getByRole('img',{name:'刚刚生成的实际导出文件'});
  const withoutMap=dialog.getByRole('button',{name:'不带地图，继续导出'});
  await expect(verified.or(withoutMap)).toBeVisible({timeout:100_000});
  if(await withoutMap.isVisible()){
    await withoutMap.click();
    await dialog.getByRole('button',{name:'生成图片'}).click();
  }
  await expect(verified).toBeVisible({timeout:60_000});
  const dl=page.waitForEvent('download');
  await dialog.getByRole('button',{name:'下载图片',exact:true}).click();
  const downloaded=await dl;
  const bytes=await readFile((await downloaded.path())!);
  expect(bytes.subarray(0,8).toString('hex')).toBe('89504e470d0a1a0a');
  expect(Math.max(bytes.readUInt32BE(16),bytes.readUInt32BE(20))).toBe(2048);
  await info.attach('demo-card.png',{body:bytes,contentType:'image/png'});
  await expect(page.getByText('第一张纪念卡已下载')).toBeVisible();
  await page.getByRole('button',{name:'清空示例',exact:true}).click();
  await expect(page.getByRole('button',{name:'体验示例',exact:true})).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button',{name:'体验示例',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'跳过引导',exact:true})).toHaveCount(0);
  expect(await page.evaluate(key=>localStorage.getItem(key),key)).toBe('completed');
  expect((await context.cookies()).filter(c=>c.domain==='127.0.0.1')).toEqual([]);
});

test('mobile: skipping survives reload and reopening demo preserves the preference',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto('./');
  await page.getByRole('button',{name:'跳过引导',exact:true}).click();
  await page.reload();
  await expect(page.getByRole('button',{name:'体验示例',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'跳过引导',exact:true})).toHaveCount(0);
  await page.getByRole('button',{name:'体验示例',exact:true}).click();
  await expect(page.getByRole('button',{name:'清空示例',exact:true})).toBeVisible();
  await expect(page.getByRole('complementary',{name:'新手引导'})).toHaveCount(0);
  await page.getByRole('button',{name:'新手引导',exact:true}).click();
  await expect(page.getByText('从地图到纪念卡',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'清空示例',exact:true}).click();
  await expect(page.getByRole('button',{name:'体验示例',exact:true})).toBeVisible();
  expect(await page.evaluate(key=>localStorage.getItem(key),key)).toBe('skipped');
});

test('one-click empty workspace preserves the prior project through a demo and reload',async({page})=>{
  await page.goto('./');
  await page.locator('.studio-welcome').getByRole('button',{name:'添加地点',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'添加一站'});
  await dialog.getByLabel('地点名称').fill('我的私人测试地点');
  await dialog.getByLabel('经度（WGS84）').fill('121.48');
  await dialog.getByLabel('纬度（WGS84）').fill('31.23');
  await dialog.getByRole('button',{name:'确认地点与到访'}).click();
  await expect(page.getByText('已保存在本机',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'新手引导',exact:true}).click();
  await page.getByRole('complementary',{name:'新手引导'}).getByRole('button',{name:'体验示例'}).click();
  await page.getByRole('button',{name:'清空示例',exact:true}).click();
  await expect(page.locator('.journey-panel').getByText('我的私人测试地点',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'项目与作品',exact:true}).click();
  const projects=page.getByRole('dialog',{name:'旅行项目'});
  const originalId=await projects.getByTestId(/^project-/).getAttribute('data-testid');
  await projects.getByRole('button',{name:'清空工作台'}).click();
  await expect(page.getByRole('button',{name:'体验示例',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'项目与作品',exact:true}).click();
  const old=projects.getByTestId(originalId!);
  await old.click();
  await expect(page.locator('.journey-panel').getByText('我的私人测试地点',{exact:true})).toBeVisible();
});
