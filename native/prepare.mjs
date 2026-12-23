// Run in a trusted build workspace, before signing the host. No network calls.
import { createHash } from 'node:crypto';
import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here=fileURLToPath(new URL('.',import.meta.url));
const names={android:'depth.tflite',apple:'depth.mlpackage',windows:'depth.onnx'};
const sha=data=>createHash('sha256').update(data).digest('hex');
const baseline='fcf51f1b230362b28690bb9d1809bf0431f29cad20534e3f589bd7285547f20d';
export function digest(path) {
  const stat=lstatSync(path);
  if(stat.isFile())return sha(readFileSync(path));
  if(!stat.isDirectory())throw Error('Only regular files and directories can be packaged.');
  const entries=[];
  for(const name of readdirSync(path,{recursive:true}).sort()) {
    const p=join(path,name),f=lstatSync(p);
    if(f.isDirectory())continue;
    if(!f.isFile()||!/^[a-zA-Z0-9_. /\\-]+$/.test(name))throw Error('Unexpected file or symlink in package.');
    entries.push(name.replaceAll('\\','/')+'\0'+sha(readFileSync(p))+'\n');
  }
  if(!entries.length)throw Error('Empty package.');
  return sha(entries.sort().join(''));
}
export function prepare(target,model,expected,dist=join(here,'../dist'),root=join(here,'out')){
  const webModelOnly=target==='android'&&!model&&!expected;
  if(!Object.hasOwn(names,target)||(!webModelOnly&&(!model||!/^[a-f0-9]{64}$/.test(expected||''))))throw Error('Use: node native/prepare.mjs android|apple|windows PATH EXPECTED_SHA256');
  const name=names[target],out=join(root,target);
  if(existsSync(out))throw Error('Existing build retained. Move native/out/'+target+' aside before staging.');
  if(!webModelOnly&&(!model.endsWith(name.slice(5))||digest(model)!==expected))throw Error('Wrong format or model digest mismatch.');
  if(target==='apple'&&!existsSync(join(model,'Manifest.json')))throw Error('No Core ML manifest.');
  if(target==='android'&&!webModelOnly&&readFileSync(model).toString('ascii',4,8)!=='TFL3')throw Error('Not a LiteRT flatbuffer.');
  if(!existsSync(join(dist,'index.html'))||digest(join(dist,'models/depth-anything-v2-small-uint8.onnx'))!==baseline)
    throw Error('Build dist with the verified WASM fallback model before staging.');
  const stage=out+'.tmp-'+process.pid;
  mkdirSync(stage,{recursive:true});
  cpSync(dist,join(stage,'web'),{recursive:true,filter:p=>!p.endsWith('.map')&&!lstatSync(p).isSymbolicLink()});
  if(!webModelOnly){
    cpSync(model,join(stage,name),{recursive:true});
    if(digest(join(stage,name))!==expected)throw Error('Copy verification failed.');
    writeFileSync(join(stage,'depth.sha256'),expected+'\n');
  }
  renameSync(stage,out);
  return out;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const [target,model,expected]=process.argv.slice(2);
  console.log(target==='digest'?digest(model):prepare(target,model,expected));
}
