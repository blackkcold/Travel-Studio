import type {Capture} from './fusion';
import type {GaussianCloud} from './types';
import {DepthOrder} from './renderer';
const {abs,sqrt,min,max,exp,floor,ceil}=Math;
// Optimize only shared DC radiance. For every measured view compute the
// anisotropic EWA weights and transmittance in front-to-back order. With
// geometry and opacity fixed, d(pixel)/d(rgb_i) is exactly T_i * alpha_i.
// Recompute weights on the backward pass to bound working memory.
export function polish(input:GaussianCloud,data:Capture,passes=2){
  if(!Number.isInteger(passes)||passes<0||passes>4)throw Error('优化轮数不正确');
  const {positions:p,scales:s,rotations:q,count:n,colors:base}=input;
  const color=base.slice(),order=new DepthOrder(p,n),gradient=new Float32Array(n*4);
  const losses:number[]=[];
  for(let iteration=0;iteration<passes;iteration++){
    gradient.fill(0);let loss=0,pixels=0;
    for(const {w,h,k,pose:m,z:depth,rgb} of data.frames){
      const ids=order.sort(m[2],m[6],m[10]);
      const trans=new Float32Array(w*h),image=new Float32Array(w*h*3);
      const [fx,fy,cx,cy]=k,geom=new Float32Array(n*8);
      for(let pass=0;pass<2;pass++){
        trans.fill(1);
        for(let t=n-1;t>=0;t--){
          const i=ids[t],j=3*i,b=4*i,o=i*8;
          if(pass===0){
            const x=p[j]-m[3],y=p[j+1]-m[7],z=p[j+2]-m[11],Z=m[2]*x+m[6]*y+m[10]*z;
            if(Z<.015)continue;
            const a=(m[0]*x+m[4]*y+m[8]*z)/Z,d=(m[1]*x+m[5]*y+m[9]*z)/Z;
            const u=a*fx+cx,v=d*fy+cy;
            if(u<0||v<0||u>w-1||v>h-1)continue;
            const observed=depth[Math.round(v)*w+Math.round(u)];
            const threshold=max(.012,Z*.012);
            if(!(observed>0)||abs(Z-observed)>threshold)continue;
            // Q maps local z to the fitted surface normal. Tangential radii are equal.
            const nx=2*q[b]*q[b+2],ny=-2*q[b]*q[b+1],nz=2*q[b]*q[b]-1;
            const X=m[0]*nx+m[4]*ny+m[8]*nz,Y=m[1]*nx+m[5]*ny+m[9]*nz,T=m[2]*nx+m[6]*ny+m[10]*nz;
            const U=X-a*T,V=Y-d*T,S=s[j]*s[j],D=s[j+2]*s[j+2]-S;
            const A=fx*fx/(Z*Z)*(S*(1+a*a)+D*U*U)+.105;
            const B=fx*fy/(Z*Z)*(S*a*d+D*U*V);
            const C=fy*fy/(Z*Z)*(S*(1+d*d)+D*V*V)+.105;
            const det=A*C-B*B;
            if(!(det>0)||max(A,C)>64)continue;
            geom[o]=u;geom[o+1]=v;geom[o+2]=C/det;geom[o+3]=-2*B/det;geom[o+4]=A/det;
            geom[o+5]=2.8*sqrt(A);geom[o+6]=2.8*sqrt(C);geom[o+7]=Z;
          }
          const Z=geom[o+7];if(!Z)continue;
          const u=geom[o],v=geom[o+1],a=geom[o+2],d=geom[o+3],c=geom[o+4];
          const left=max(0,ceil(u-geom[o+5])),right=min(w-1,floor(u+geom[o+5]));
          const top=max(0,ceil(v-geom[o+6])),bottom=min(h-1,floor(v+geom[o+6]));
          for(let y=top;y<=bottom;y++)for(let x=left;x<=right;x++){
            const ix=y*w+x,l=3*ix;if(trans[ix]<.008||!(abs(depth[ix]-Z)<max(.009,Z*.008)))continue;
            const U=x-u,V=y-v,r=U*U*a+U*V*d+V*V*c;
            if(r>7.84)continue;
            const weight=trans[ix]*color[b+3]*exp(-.5*r);
            trans[ix]-=weight;
            if(pass===0){
              image[l]+=weight*color[b];image[l+1]+=weight*color[b+1];image[l+2]+=weight*color[b+2];
            }else{
              gradient[b]+=image[l]*weight;gradient[b+1]+=image[l+1]*weight;gradient[b+2]+=image[l+2]*weight;gradient[b+3]+=weight;
            }
          }
        }
        if(pass===0)for(let j=0;j<trans.length;j++){
          for(let l=j*3;l<j*3+3;l++){
            if(trans[j]>.065){image[l]=0;continue}
            const residual=rgb[l]/255-image[l]/(1-trans[j]);
            loss+=abs(residual);pixels++;
            image[l]=max(-.105,min(.105,residual));
          }
        }
      }
    }
    losses.push(255*loss/max(1,pixels));
    for(let i=0;i<n;i++)for(let l=4*i;l<4*i+3;l++){
      const step=.94*gradient[l]/(.12+gradient[4*i+3]);
      color[l]=min(1,base[l]+.095,max(0,base[l]-.095,color[l]+step));
    }
  }
  return {cloud:{...input,colors:color},losses}
}
