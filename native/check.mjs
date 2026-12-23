import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtempSync,mkdirSync,writeFileSync,symlinkSync,rmSync,readFileSync,copyFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {digest,prepare} from './prepare.mjs';
import {freeze} from './fixed-onnx.cjs';
import {env,InferenceSession,Tensor} from '../node_modules/onnxruntime-web/dist/ort.node.min.mjs';
const modelPath=new URL('../public/models/depth-anything-v2-small-uint8.onnx',import.meta.url);
test('offline staging refuses corrupt, changed and linked inputs, retains existing output',()=>{
  const dir=mkdtempSync(join(tmpdir(),'travel-depth-test-'));
  try{
    const src=join(dir,'src'),out=join(dir,'out'),path=join(dir,'qa.onnx');
    mkdirSync(join(src,'models'),{recursive:true});
    const copy=join(src,'models/depth-anything-v2-small-uint8.onnx');
    writeFileSync(join(src,'index.html'),'test');
    writeFileSync(copy,'incorrect fallback');
    writeFileSync(path,freeze(readFileSync(modelPath)));
    const expected=digest(path);
    assert.throws(()=>prepare('windows',path,expected,src,out),/fallback/);
    copyFileSync(modelPath,copy);
    const android=prepare('android',undefined,undefined,src,out);
    assert.equal(digest(join(android,'web/models/depth-anything-v2-small-uint8.onnx')),digest(modelPath));
    assert.throws(()=>prepare('windows',path,'0'.repeat(64),src,out),/mismatch/);
    const target=prepare('windows',path,expected,src,out);
    assert.equal(digest(join(target,'depth.onnx')),expected);
    assert.throws(()=>prepare('windows',path,expected,src,out),/retained/);
    const pkg=join(dir,'fixture.mlpackage');mkdirSync(pkg);
    writeFileSync(join(pkg,'Manifest.json'),'{}');
    const before=digest(pkg);
    writeFileSync(join(pkg,'Manifest.json'),'{ }');
    assert.notEqual(digest(pkg),before);
    if(process.platform!=='win32'){
      symlinkSync(path,join(pkg,'link'));
      assert.throws(()=>digest(pkg),/symlink/);
    }
  }finally{rmSync(dir,{recursive:true,force:true});}
});
test('fixed 518² Windows graph matches the baseline in WASM',async()=>{
  env.wasm.numThreads=1;
  const original=readFileSync(modelPath), frozen=freeze(original);
  const n=518*518,input=new Float32Array(n*3);
  for(let c=0;c<3;c++)for(let i=0;i<n;i++)
    input[i+c*n]=((((i%518)*(c+1)+Math.floor(i/518)*7)%256)/255-[.485,.456,.406][c])/[.229,.224,.225][c];
  async function run(bytes){
    const model=await InferenceSession.create(Uint8Array.from(bytes),{executionProviders:['wasm']});
    const image=new Tensor('float32',input,[1,3,518,518]);
    try{
      const {predicted_depth:out}=await model.run({pixel_values:image});
      try {assert.deepEqual(out.dims,[1,518,518]);return out.data.slice();}
      finally{out.dispose();}
    }finally{image.dispose();await model.release();}
  }
  const a=await run(original),b=await run(frozen);
  let max=0;
  for(let i=0;i<n;i++)max=Math.max(max,Math.abs(a[i]-b[i]));
  assert.ok(max<=1e-4,'Max absolute deviation '+max);
  console.log('DA2 fixed graph max abs difference',max);
});
