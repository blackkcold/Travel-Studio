import {parseCapture} from './fusion';
export async function decode(file:Blob){
  if(file.size>160000000)throw Error('采集包过大');
  const stream=file.stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  const chunks:Uint8Array[]=[];let size=0;
  try{
    for(;;){
      const {value,done}=await stream.read();if(done)break;
      size+=value.byteLength;if(size>141000000)throw Error('采集包解压超过上限');
      chunks.push(value);
    }
    const out=new Uint8Array(size);let p=0;
    for(const chunk of chunks){out.set(chunk,p);p+=chunk.length}
    return parseCapture(out.buffer)
  }finally{await stream.cancel().catch(()=>{})}
}
