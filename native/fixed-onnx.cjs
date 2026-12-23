// Offline Windows reference. Fix only public tensor shapes on the approved
// dynamic graph. Do not re-quantize, change weights or assume NPU coverage.
const fs = require('node:fs');
const { createHash } = require('node:crypto');
const { join } = require('node:path');
const { onnx } = require('../node_modules/onnxruntime-web/lib/onnxjs/ort-schema/protobuf/onnx.js');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
function freeze(bytes) {
  if(digest(bytes)!=='fcf51f1b230362b28690bb9d1809bf0431f29cad20534e3f589bd7285547f20d')
    throw Error('Unrecognized DA2 baseline.');
  const model=onnx.ModelProto.decode(bytes),{input,output}=model.graph;
  for(const [node,name,shape] of [[input[0],'pixel_values',[1,3,518,518]],[output[0],'predicted_depth',[1,518,518]]]){
    if(node.name!==name||node.type.tensorType.shape.dim.length!==shape.length)throw Error('Unexpected graph.');
    node.type.tensorType.shape.dim=shape.map(dimValue=>({dimValue}));
  }
  return onnx.ModelProto.encode(model).finish();
}
module.exports = { freeze };
if(require.main===module) {
  const path=process.argv[2];
  if(!path||!path.endsWith('.onnx'))throw Error('Usage: node native/fixed-onnx.cjs target.onnx');
  const bytes=freeze(fs.readFileSync(join(__dirname,'../public/models/depth-anything-v2-small-uint8.onnx')));
  fs.writeFileSync(path,bytes,{flag:'wx'});
  console.log(digest(bytes));
}
