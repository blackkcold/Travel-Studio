export interface PhotoMatte {
  mask: HTMLCanvasElement;
  bounds: {left:number;top:number;right:number;bottom:number};
}

export function foregroundBounds(alpha:Uint8Array,width:number,height:number){
  let top=height,left=width,right=-1,bottom=-1,solid=0,sky=0;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const a=alpha[y*width+x];
    if(a>115){solid++;left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);}
    if(a<39)sky++;
  }
  if(solid<width*height*.018||sky<width*height*.018)return undefined;
  return {left:Math.max(0,left-2)/width,top:Math.max(0,top-2)/height,right:Math.min(width,right+3)/width,bottom:Math.min(height,bottom+3)/height};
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
  const visibleWidth=photoWidth*(bounds.right-bounds.left), visibleHeight=photoHeight*(bounds.bottom-bounds.top);
  const unit=Math.min(w/visibleWidth,h*proportion/visibleHeight);
  return {x:(w-visibleWidth*unit)/2-bounds.left*photoWidth*unit,y:h-bounds.bottom*photoHeight*unit,width:photoWidth*unit,height:photoHeight*unit};
}
