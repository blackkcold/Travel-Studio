import { test, expect } from '@playwright/test';
import { downloadProject, expectCounts, importFromWelcome, observeNetwork } from './helpers/app';

test('explicit visit merge, split and time correction preserve source evidence and undo through the UI', async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  const network = observeNetwork(page);
  await importFromWelcome(page); await expectCounts(page, 3, 2, 3);
  const rows = page.locator('.reorder-list > li');
  await expect(rows.locator('.visit-copy > .text-button')).toHaveText(['34.9943, 135.7844', '35.0030, 135.7730', '34.9943, 135.7844']);
  // Saving an existing location without editing its date/time retains EXIF precision and offset.
  await rows.first().getByRole('button', { name: '编辑到访 · 1 张', exact: true }).click();
  await page.getByRole('dialog', { name: '编辑到访与时间', exact: true }).getByRole('button', { name: '确认地点与到访', exact: true }).click();
  await page.getByRole('button', { name: '上移第 2 站', exact: true }).click();
  await expect(rows.first()).toContainText('35.0030, 135.7730');

  await page.getByRole('button', { name: '管理到访记录', exact: true }).click();
  let dialog = page.getByRole('dialog', { name: '管理到访记录', exact: true });
  const anchor = dialog.getByLabel('保留的到访身份与顺序位置', { exact: true });
  await expect(anchor).toBeVisible();
  const targetId = await anchor.locator('option').filter({ hasText: /2026-07-21 09:00:00/ }).getAttribute('value');
  await anchor.selectOption(targetId!);
  await expect(dialog.getByRole('button', { name: '应用合并', exact: true })).toBeDisabled();
  await dialog.locator('input[type=checkbox]:not(:disabled)').check();
  const timeSource = dialog.getByLabel('合并后使用哪次到访的时间', { exact: true });
  await timeSource.selectOption((await timeSource.locator('option').filter({ hasText: /2026-07-21 18:00:00/ }).getAttribute('value'))!);
  await expect(dialog.locator('.visit-manager-preview')).toContainText('2 次到访合并为 1 次');
  await page.screenshot({ path: testInfo.outputPath('visit-merge-review.png'), fullPage: true });
  await dialog.getByRole('button', { name: '应用合并', exact: true }).click();
  await expect(dialog).toHaveCount(0); await expectCounts(page, 2, 2, 3);
  await expect(rows.locator('.visit-copy > .text-button')).toHaveText(['35.0030, 135.7730', '34.9943, 135.7844']);
  await expect(rows.nth(1)).toContainText('18:00');
  await page.getByRole('button', { name: '撤销', exact: true }).click(); await expectCounts(page, 3, 2, 3);
  await expect(rows.first()).toContainText('35.0030, 135.7730'); await expect(rows.nth(1)).toContainText('2026-07-21 09:00');
  await page.getByRole('button', { name: '重做', exact: true }).click(); await expectCounts(page, 2, 2, 3);

  await page.getByRole('button', { name: '管理到访记录', exact: true }).click();
  dialog = page.getByRole('dialog', { name: '管理到访记录', exact: true });
  await dialog.getByRole('group', { name: '到访管理操作', exact: true }).getByRole('button', { name: '拆分照片', exact: true }).click();
  await dialog.getByLabel('要调整的到访', { exact: true }).selectOption(targetId!);
  await dialog.getByRole('checkbox', { name: '拆出照片 synthetic-gps-a2.jpg', exact: true }).check();
  await expect(dialog.getByRole('switch', { name: '为新到访单独填写时间', exact: true })).not.toBeChecked();
  await expect(dialog.locator('.visit-manager-preview')).toContainText('1 张照片移到独立到访');
  await dialog.getByRole('button', { name: '应用拆分', exact: true }).click(); await expectCounts(page, 3, 2, 3);
  await expect(rows.locator('.visit-copy > .text-button')).toHaveText(['35.0030, 135.7730', '34.9943, 135.7844', '34.9943, 135.7844']);
  await expect(rows.nth(1)).toContainText('18:00'); await expect(rows.nth(2)).toContainText('18:00');

  await page.getByRole('button', { name: '管理到访记录', exact: true }).click();
  dialog = page.getByRole('dialog', { name: '管理到访记录', exact: true });
  await dialog.getByRole('group', { name: '到访管理操作', exact: true }).getByRole('button', { name: '修正时间', exact: true }).click();
  const timeTarget = dialog.getByLabel('要调整的到访', { exact: true });
  await timeTarget.selectOption((await timeTarget.locator('option').filter({ hasText: /synthetic-gps-a2.jpg/ }).getAttribute('value'))!);
  await dialog.getByLabel('到访日期', { exact: true }).fill('2026-07-23');
  await dialog.getByLabel('到访时刻（可留空）', { exact: true }).fill('15:20:00');
  await dialog.getByRole('button', { name: '保存时间修正', exact: true }).click();
  await expect(rows.nth(2)).toContainText('15:20');
  await page.getByRole('button', { name: '撤销', exact: true }).click(); await expect(rows.nth(2)).toContainText('18:00');
  await page.getByRole('button', { name: '重做', exact: true }).click(); await expect(rows.nth(2)).toContainText('15:20');
  const saved = await downloadProject(page, testInfo, 'visit-command-source-evidence');
  const originalPhoto = saved.project.library.photos.find(photo => photo.name === 'synthetic-gps-a2.jpg')!;
  expect(originalPhoto.time.value).toContain('18:00'); expect(originalPhoto.exif?.OffsetTimeOriginal).toBe('+09:00');
  const corrected = saved.project.library.visits.find(visit => visit.id === originalPhoto.visitId)!;
  expect(corrected.time).toMatchObject({ value: '2026-07-23T15:20:00', precision: 'local', source: 'user' });
  expect(corrected.history?.map(entry => entry.kind)).toEqual(['merge', 'split', 'time']);
  expect(corrected.history?.[0].sourceVisits.map(visit => visit.time.value)).toEqual(expect.arrayContaining(['2026-07-21T09:00:00.125', '2026-07-21T18:00:00.125']));
  expect(corrected.history?.[0].sourceVisits.every(visit => visit.time.source === 'exif' && visit.time.offset === '+09:00')).toBe(true);
  expect(network.writes).toEqual([]); expect(network.errors).toEqual([]);
});

test('revisit palette: distinct confirmed visits, editable swatches and private native PNG', async ({page}, testInfo) => {
  const network=observeNetwork(page);
  // This tool never needs the network; force map-provider failure as a useful privacy/low-performance control.
  await page.route('**/*',route=>route.request().url().startsWith('http://127.0.0.1:4173')?route.continue():route.abort());
  await importFromWelcome(page);
  await expectCounts(page,3,2,3);
  const original=await downloadProject(page,testInfo,'before-revisit');
  await page.getByRole('button',{name:/重游色谱/}).click();
  const dialog=page.getByRole('dialog',{name:'重游色谱'});
  await expect(dialog.getByLabel('重游地点',{exact:true}).locator('option')).toHaveCount(1);
  await expect(dialog.getByLabel('到访 A · 到访',{exact:true}).locator('option')).toHaveCount(2);
  await expect(dialog.getByLabel('到访 B · 到访',{exact:true}).locator('option')).toHaveCount(1);
  const canvas=dialog.getByLabel('重游色谱预览',{exact:true});
  await expect(canvas).toBeVisible({timeout:90_000});
  const data=()=>canvas.evaluate(c=>(c as HTMLCanvasElement).toDataURL());
  const before=await data(),b=dialog.getByLabel('到访 B · 色块 1',{exact:true}),bColor=await b.inputValue();
  await dialog.getByLabel('到访 A · 色块 1',{exact:true}).fill('#0b1020');
  await expect.poll(data).not.toBe(before);await expect(b).toHaveValue(bColor);
  await dialog.getByRole('button',{name:'重新取色',exact:true}).first().click();
  await expect.poll(data).toBe(before);
  await page.screenshot({path:testInfo.outputPath('revisit-desktop.png'),animations:'disabled'});
  await dialog.getByRole('switch',{name:'显示地点名称',exact:true}).locator('..').click();
  await dialog.getByRole('switch',{name:'显示到访时间',exact:true}).locator('..').click();
  await expect.poll(data).not.toBe(before);
  const privatePixels=await canvas.evaluate(c=>{const n=c as HTMLCanvasElement;const ctx=n.getContext('2d')!;return {dateA:Array.from(ctx.getImageData(545,221,595,34).data),dateB:Array.from(ctx.getImageData(545,872,595,34).data)};});
  // Date row contains uniform paper, not a hidden textual overlay.
  for(const pixels of [privatePixels.dateA,privatePixels.dateB])expect(pixels.every((v,i)=>v===[244,240,231,255][i%4])).toBe(true);
  const wait=page.waitForEvent('download');
  await dialog.getByRole('button',{name:'导出 PNG',exact:true}).click();
  const d=await wait;const path=testInfo.outputPath('revisit-private.png');await d.saveAs(path);expect(await d.failure()).toBeNull();
  const {readFile}=await import('node:fs/promises');const bytes=await readFile(path);
  expect(bytes.readUInt32BE(16)).toBe(1800);expect(bytes.readUInt32BE(20)).toBe(2400);
  for(let offset=8;offset+12<=bytes.length;){const size=bytes.readUInt32BE(offset),type=bytes.toString('ascii',offset+4,offset+8);expect(['eXIf','tEXt','zTXt','iTXt']).not.toContain(type);offset+=size+12;}
  const decoded=await page.evaluate(async payload=>{const blob=new Blob([new Uint8Array(payload)],{type:'image/png'});const image=await createImageBitmap(blob);const size=[image.width,image.height];image.close();return size;},Array.from(bytes));
  expect(decoded).toEqual([1800,2400]);
  await page.setViewportSize({width:390,height:844});await dialog.evaluate(e=>e.scrollTop=0);await page.screenshot({path:testInfo.outputPath('revisit-mobile.png'),animations:'disabled'});
  expect(await dialog.evaluate(e=>e.scrollWidth<=e.clientWidth+1)).toBe(true);
  await dialog.getByRole('button',{name:'关闭',exact:true}).click();await page.setViewportSize({width:1440,height:900});
  const after=await downloadProject(page,testInfo,'after-revisit');
  expect(after.project.library).toEqual(original.project.library);
  expect(after.project.assets).toEqual(original.project.assets);
  expect(network.writes).toEqual([]);expect(network.errors).toEqual([]);
});

test('monthly UX regression: first Shift+Tab and repeated Tab remain inside modal at three viewport sizes',async({page},info)=>{
  await page.goto('./');
  for(const [width,height] of [[1440,900],[768,1024],[390,844]]){
    await page.setViewportSize({width,height});
    const opener=page.getByRole('button',{name:'项目与作品',exact:true});await opener.click();
    const modal=page.getByRole('dialog',{name:'旅行项目',exact:true});await expect(modal).toBeVisible();
    await page.keyboard.press('Shift+Tab');
    expect(await modal.evaluate(node=>node.contains(document.activeElement))).toBe(true);
    await page.screenshot({path:info.outputPath('modal-focus-'+width+'.png'),animations:'disabled'});
    for(let i=0;i<12;i++){await page.keyboard.press('Tab');expect(await modal.evaluate(node=>node.contains(document.activeElement))).toBe(true);}
    for(let i=0;i<12;i++){await page.keyboard.press('Shift+Tab');expect(await modal.evaluate(node=>node.contains(document.activeElement))).toBe(true);}
    await page.keyboard.press('Escape');await expect(modal).toHaveCount(0);await expect(opener).toBeFocused();
  }
});
