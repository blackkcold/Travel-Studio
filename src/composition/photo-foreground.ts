export interface PhotoMatte {
  mask: HTMLCanvasElement;
  bounds: {left:number;top:number;right:number;bottom:number;base?:number};
}

export function foregroundBounds(alpha:Uint8Array,width:number,height:number){
  let top=height,left=width,right=-1,bottom=-1,solid=0,sky=0,streak=0,base:number|undefined;
  for(let y=0;y<height;y++){
    let row=0,opaque=0;
    for(let x=0;x<width;x++){
      const a=alpha[y*width+x];
      if(a>115){row++;solid++;left=Math.min(left,x);right=Math.max(right,x);bottom=Math.max(bottom,y);}
      if(a>192)opaque++;
      if(a<39)sky++;
    }
    if(row>=Math.max(2,Math.ceil(width*.012)))top=Math.min(top,y);
    streak=opaque>=width*.975?streak+1:0;
    if(streak===4&&base===undefined)base=(y-3)/height;
  }
  if(top===height||bottom<=top||solid<width*height*.018||sky<width*height*.018)return undefined;
  return {left:Math.max(0,left-2)/width,top:Math.max(0,top-2)/height,right:Math.min(width,right+3)/width,bottom:Math.min(height,bottom+3)/height,base};
}

export function photoMatte(alpha:Uint8Array,width:number,height:number):PhotoMatte {
  const bounds=foregroundBounds(alpha,width,height);
  if(!bounds)throw new Error('这张照片没有识别出清楚的天空边界，可以切换到手动描边。');
  const mask=document.createElement('canvas');mask.width=width;mask.height=height;
  const ctx=mask.getContext('2d')!,image=ctx.createImageData(width,height);
  for(let i=0;i<alpha.length;i++){image.data[4*i]=image.data[4*i+1]=image.data[4*i+2]=255;image.data[4*i+3]=alpha[i];}
  ctx.putImageData(image,0,0);
  return {mask,bounds};
}

export function foregroundPlacement(photoWidth:number,photoHeight:number,w:number,h:number,proportion:number,bounds:PhotoMatte['bounds']){
  // The reference is one edge-to-edge image, not a floating sticker.
  // Uniform width scaling preserves geometry. Extending the map shifts the image
  // down instead of shrinking it horizontally or putting map strokes on the subject.
  const scale=w/photoWidth, drawnHeight=photoHeight*scale;
  const requestedTop=h*(1-proportion), roof=bounds.top*drawnHeight;
  const naturalBottom=h-drawnHeight;
  const safeBottom=bounds.base===undefined?Infinity:h-h*.035-bounds.base*drawnHeight;
  const y=Math.max(naturalBottom,Math.min(safeBottom,requestedTop-roof,h*.92));
  return {x:0,y,width:w,height:drawnHeight};
}
