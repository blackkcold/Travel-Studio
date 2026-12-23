import {chromium} from 'playwright';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

if (!process.argv[2]) throw Error('Pass a local JPEG, WebP, or PNG picture.');
const phone = process.env.PHONE === '1';
const browser=await chromium.launch({
  executablePath:process.env.CHROMIUM||undefined,
  args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage'],
});
try {
  const page=await browser.newPage({viewport:phone?{width:390,height:844}:{width:1280,height:820},
    offline:true,isMobile:phone,hasTouch:phone});
  const errors=[],requests=[];
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
  page.on('request',r=>{if(/^https?:/.test(r.url()))requests.push(r.url())});
  page.on('console',m=>{if(m.type()==='error')console.error(m.text().slice(0,300))});
  await page.goto(pathToFileURL('tmp/Travel-Studio-1.6-Preview-Portable.html').href);
  const status=()=>page.locator('#status').innerText();
  const pick=()=>page.locator('#file').setInputFiles(process.argv[2]);
  if(process.env.QUALITY)await page.selectOption('#quality',process.env.QUALITY);
  await pick();
  await page.locator('#stop').click();
  await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('已取消'));
  await pick();
  await page.locator('#stop').waitFor({state:'visible'});
  await page.locator('#stop').waitFor({state:'hidden',timeout:210000});
  console.log(browser.version(),await status());
  assert.match(await status(),/个高斯/);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
  const capture=async id=>{
    const downloading=page.waitForEvent('download',{timeout:90000});
    await page.locator('#'+id).click();
    const bytes=readFileSync(await (await downloading).path());
    if(id==='png')assert.equal(bytes.toString('ascii',1,4),'PNG');
    else assert.match(bytes.toString('ascii',0,160),/ply\nformat binary_little_endian 1.0\n.+\nelement vertex [1-9]/);
    console.log(id,bytes.length,digest(bytes));
    return digest(bytes);
  };
  const front=await capture('png');
  await page.locator('#right').click();
  assert.notEqual(front,await capture('png'));
  await page.locator('#home').click();
  assert.equal(front,await capture('png'));
  await capture('ply');
  assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);
  console.log('Offline PNG front, 45°, reset and binary PLY passed, no external requests.');
} finally {await browser.close();}
