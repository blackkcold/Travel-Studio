import { test, expect } from '@playwright/test';
test('contact sheet first-run empty state and valid import hint',async({page},testInfo)=>{
  for(const viewport of [{width:1440,height:900},{width:390,height:844}]){
    await page.setViewportSize(viewport);
    await page.goto('/');
    await expect(page.getByText('索尼 .HIF',{exact:false})).toBeVisible();
    await expect(page.getByTestId('photo-input')).not.toHaveAttribute('accept',/heic|heif/i);
    await page.getByRole('button',{name:'行程印相',exact:true}).click();
    const dialog=page.getByRole('dialog',{name:'行程印相'});
    await expect(dialog.getByText('还没有可印相的到访。',{exact:false})).toBeVisible();
    await page.screenshot({path:testInfo.outputPath('contact-sheet-empty-'+viewport.width+'.png')});
    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();
  }
});

import { readFile } from 'node:fs/promises';
import { importFromWelcome, expectCounts } from './helpers/app';

test('A–B–A arrives in each canvas and exported PNG matches preview pixels', async ({page},testInfo)=>{
  test.setTimeout(90_000);
  await importFromWelcome(page);
  await expectCounts(page,3,2,3);
  for(const cfg of [{width:1440,height:900,wide:true},{width:390,height:844,wide:false}]){
    await page.setViewportSize({width:cfg.width,height:cfg.height});
    await page.getByRole('button',{name:'行程印相',exact:true}).click();
    const dialog=page.getByRole('dialog',{name:'行程印相'}), preview=dialog.locator('canvas');
    if(cfg.wide)await dialog.getByRole('button',{name:'横版',exact:true}).click();
    const button=dialog.getByRole('button',{name:'导出本页 PNG'});
    await expect(button).toBeEnabled();
    await expect(dialog.locator('ol > li')).toHaveCount(3);
    await expect(dialog.locator('ol > li').first()).toContainText('已确认地点');
    await expect(dialog.locator('ol > li').last()).toContainText('已确认地点');
    const url=await preview.evaluate((canvas:HTMLCanvasElement)=>canvas.toDataURL('image/png'));
    const received=page.waitForEvent('download');
    await button.click();
    const download=await received, out=testInfo.outputPath('contact-sheet-'+cfg.width+'.png');
    await download.saveAs(out);
    const bytes=await readFile(out);
    expect(bytes.readUInt32BE(16)).toBe(cfg.wide?2400:1800);
    expect(bytes.readUInt32BE(20)).toBe(cfg.wide?1600:2300);
    expect(bytes.equals(Buffer.from(url.split(',')[1],'base64'))).toBe(true);
    await page.screenshot({path:testInfo.outputPath('contact-sheet-ui-'+cfg.width+'.png')});
    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();
  }
});
