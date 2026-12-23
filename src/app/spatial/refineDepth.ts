/** All pixels refer to the already oriented bitmap. Depth values are near-positive
 * relative disparities. Region edges are half-open and measured in source pixels. */
export type Field = { width: number; height: number; depth: Float32Array };
export type Region = { x: number; y: number; width: number; height: number };
export type DetailTile = { region: Region; field: Field };
export type CameraEstimate = {
  focalRatio: number; roll: number; source: 'exif' | 'lines' | 'fallback'; confidence: number;
};

const { min, max, abs, hypot, round, floor, ceil } = Math;
const clamp = (v: number, lo = 0, hi = 1) => max(lo, min(hi, v));
function smooth(v: number) { const t = clamp(v); return t * t * (3 - 2 * t); }
const positive = (n: number) => Number.isSafeInteger(n) && n > 0;
function valid(f: Field) {
  return positive(f.width) && positive(f.height) && f.width * f.height <= 1048576 &&
    f.depth.length === f.width * f.height && f.depth.every(z => z >= 0 && z <= 1);
}
function check(f: Field, rgba?: Uint8ClampedArray) {
  if (!valid(f) || (rgba && rgba.length !== f.depth.length * 4)) throw Error('精修输入与深度图不匹配。');
}
export function sample({ width: w, height: h, depth: d }: Field, x: number, y: number) {
  x = clamp(x, 0, w - 1); y = clamp(y, 0, h - 1);
  const u = floor(x), v = floor(y), a = v * w + u, b = a + +(u < w - 1);
  const dy = v === h - 1 ? 0 : w, tx = x - u, ty = y - v;
  return (d[a] + (d[b] - d[a]) * tx) * (1 - ty) +
    (d[a + dy] + (d[b + dy] - d[a + dy]) * tx) * ty;
}
function luminance(rgba: Uint8ClampedArray) {
  const l = new Float32Array(rgba.length / 4);
  for (let i = 0, p = 0; i < l.length; i++, p += 4) {
    l[i] = (.213 * rgba[p] + .715 * rgba[p+1] + .072 * rgba[p+2]) * rgba[p+3] / 255;
  }
  return l;
}

/** Prefer narrow silhouettes and supported depth jumps to high-frequency texture.
 * Greedily discount previously covered detail rather than taking adjacent crops. */
export function selectRegions(base: Field, rgba: Uint8ClampedArray,
  photoWidth: number, photoHeight: number, count: number): Region[] {
  check(base, rgba);
  const { width: w, height: h, depth: z } = base;
  if (!positive(photoWidth) || !positive(photoHeight) || max(photoWidth, photoHeight) <= max(w, h) ||
    min(w,h) < 14 || !(count >= 1)) return [];
  const l = luminance(rgba), salience = new Float32Array(w*h);
  const side = round(.5 * max(w,h)), cw = min(side,w), ch = min(side,h);
  const step = max(1, round(side / 16));
  for (let y = 3; y < h - 3; y++) for (let x = 3; x < w - 3; x++) {
    const i = y * w + x;
    const edge = max(abs(l[i-1] - l[i+1]), abs(l[i-w] - l[i+w]));
    const jump = max(abs(z[i-3] - z[i+3]), abs(z[i-w*3] - z[i+w*3]));
    // Narrow structures can disappear from the depth map. Preserve their RGB evidence.
    const ridge = max(abs(2*l[i]-l[i-3]-l[i+3]), abs(2*l[i]-l[i-3*w]-l[i+3*w]));
    salience[i] = min(1, jump * 3) * (.18 + .82 * min(edge/90, 1)) +
      .075 * smooth((ridge - 65)/160) * min(1, edge/40);
  }
  const result: Region[] = [], s = w + 1, sums = new Float64Array((w+1)*(h+1));
  function area(x: number, y: number, m: number) {
    const x0 = x + m, y0 = (y+m)*s, x1 = x + cw - m, y1 = (y+ch-m)*s;
    return sums[y1+x1] + sums[y0+x0] - sums[y0+x1] - sums[y1+x0];
  }
  let threshold = .0008 * cw * ch;
  for (let k = 0; k < min(6, floor(count)); k++) {
    for (let y = 0; y < h; y++) {
      let row = 0;
      for (let x = 0; x < w; x++) {
        row += salience[y*w+x];
        sums[(y+1)*s+x+1] = sums[y*s+x+1] + row;
      }
    }
    let bx = 0, by = 0, best = 0;
    for (let v = 0; v <= ceil((h-ch)/step); v++) for (let u = 0; u <= ceil((w-cw)/step); u++) {
      const x = min(w-cw,u*step), y = min(h-ch,v*step);
      const a = .35*area(x,y,0) + .45*area(x,y,round(min(cw,ch)*.09)) +
        .20*area(x,y,round(min(cw,ch)*.23));
      if (a > best) { best = a; bx = x; by = y; }
    }
    if (best < threshold) break;
    if (!k) threshold = max(threshold, best * .045);
    const x = round(bx * photoWidth/w), y = round(by * photoHeight/h);
    result.push({ x, y, width: round((bx+cw)*photoWidth/w)-x, height: round((by+ch)*photoHeight/h)-y });
    for (let j = by; j < by + ch; j++) salience.fill(0, j*w+bx, j*w+bx+cw);
  }
  return result;
}

type Fit = { scale: number; offset: number; trust: number };
/** Compare at the global pixel centres. Ignore mixed-depth boundary samples.
 * Robust affine regression recovers the crop's scale and offset, both lost in
 * independent monocular inference. Reject weak, reversed or inconsistent fits. */
function align(base: Field, tile: DetailTile, pw: number, ph: number): Fit | undefined {
  const { region:r, field:t } = tile, { width:w, height:h, depth:d } = base;
  const x0 = r.x*w/pw, y0 = r.y*h/ph, tw = r.width*w/pw, th = r.height*h/ph;
  const stride = max(1, floor(Math.sqrt(tw*th / 6000)));
  const local: number[] = [], global: number[] = [];
  for (let y = max(1, ceil(y0)); y < min(h-1,y0+th-1); y += stride) {
    for (let x = max(1, ceil(x0)); x < min(w-1,x0+tw-1); x += stride) {
      const i = y*w+x;
      if (max(abs(d[i-1]-d[i+1]), abs(d[i-w]-d[i+w])) > .055) continue;
      const u = (x+.5-x0)*t.width/tw-.5, v = (y+.5-y0)*t.height/th-.5;
      if (max(abs(sample(t,u-1,v)-sample(t,u+1,v)), abs(sample(t,u,v-1)-sample(t,u,v+1))) > .12) continue;
      local.push(sample(t,u,v)); global.push(d[i]);
    }
  }
  const n = local.length;
  if (n < 40) return;
  const a = Float32Array.from(local).sort(), b = Float32Array.from(global).sort();
  const p = floor(n*.05), q = n-1-p, span = b[q]-b[p];
  if (span < .018 || a[q]-a[p] < .05) return;
  let scale = span/(a[q]-a[p]), offset = b[p]-scale*a[p], tolerance = max(.005, span*.045);
  for (let iter=0; iter<4; iter++) {
    let sw=0, sx=0, sy=0, sxx=0, sxy=0;
    for (let i=0; i<n; i++) {
      const x = local[i], y = global[i], err = abs(x*scale+offset-y);
      const wt = tolerance / max(tolerance,err);
      sw+=wt; sx+=wt*x; sy+=wt*y; sxx+=wt*x*x; sxy+=wt*x*y;
    }
    const cov = sxy-sx*sy/sw, variance = sxx-sx*sx/sw;
    if (cov<=0 || variance/sw < .0002) return;
    scale = cov/variance; offset = (sy-scale*sx)/sw;
  }
  if (scale < .012 || scale > 3 || !Number.isFinite(offset)) return;
  let inliers = 0, err = 0, den = 0;
  for (let i=0; i<n; i++) {
    const e = abs(local[i]*scale+offset-global[i]);
    if (e < 2.5*tolerance) inliers++;
    err += min(e, span*.35);
    den += min(abs(global[i]-b[n>>1]), span*.35);
  }
  const trust = clamp(1 - err/max(1e-9,den));
  if (inliers < n*.62 || trust < .4) return;
  return { scale, offset, trust };
}

/** Each accepted crop is anchored independently to the untouched global field.
 * Blend corrections in source space, feathering the edges of overlapping crops. */
export function fuseDepth(base: Field, tiles: DetailTile[], photoWidth: number,
  photoHeight: number): Field & {accepted: number} {
  check(base);
  if (!positive(photoWidth) || !positive(photoHeight)) throw Error('原片尺寸无效。');
  const ready: (DetailTile & Fit)[] = [];
  for (const tile of tiles.slice(0,6)) {
    const {region:r, field:f} = tile;
    if (!valid(f) || !positive(r.width) || !positive(r.height) || !Number.isInteger(r.x) ||
      !Number.isInteger(r.y) || r.x<0 || r.y<0 || r.x+r.width>photoWidth || r.y+r.height>photoHeight ||
      abs(f.width*r.height - f.height*r.width) > max(r.width,r.height)) continue;
    const fit = align(base,tile,photoWidth,photoHeight);
    if (fit) ready.push({...tile,...fit});
  }
  if (!ready.length) return {...base, accepted:0};
  const factor = min(1, 2*max(base.width,base.height)/max(photoWidth,photoHeight),
    Math.sqrt(1048576 / (photoWidth*photoHeight)));
  const w=max(1,floor(photoWidth*factor)), h=max(1,floor(photoHeight*factor));
  const depth = new Float32Array(w*h), weights = new Float32Array(w*h), strongest = new Float32Array(w*h);
  const delta = new Float32Array(w*h);
  for (let y=0; y<h; y++) for (let x=0; x<w; x++)
    depth[y*w+x] = sample(base, (x+.5)*base.width/w-.5, (y+.5)*base.height/h-.5);
  for (const {region:r,field:t,scale,offset,trust} of ready) {
    const x0=r.x*w/photoWidth, y0=r.y*h/photoHeight, tw=r.width*w/photoWidth, th=r.height*h/photoHeight;
    for (let y=floor(y0); y<min(h,ceil(y0+th)); y++) for (let x=floor(x0); x<min(w,ceil(x0+tw)); x++) {
      const u=(x+.5-x0)/tw, v=(y+.5-y0)/th, i=y*w+x;
      const fade=smooth(min(u,v,1-u,1-v)/.12);
      if (!fade) continue;
      const local=sample(t,u*t.width-.5,v*t.height-.5)*scale+offset;
      const j = min(base.height-1, floor((y+.5)*base.height/h))*base.width + min(base.width-1,floor((x+.5)*base.width/w));
      const a=base.depth, s=base.width;
      const left=a[j-+(j%s!==0)], right=a[j+ +(j%s!==s-1)], up=a[j<s?j:j-s], down=a[j>=a.length-s?j:j+s];
      const lo=min(left,right,up,down,a[j]), hi=max(left,right,up,down,a[j]);
      // A sharp local correction is useful near a silhouette, but should never
      // create an independent floating layer on a flat wall or in the sky.
      const edge=smooth((hi-lo)/.07);
      const strength=fade * (.28 + .72*edge) * min(1,trust*1.6);
      const diff=clamp(local,lo-.012,hi+.012)-depth[i];
      weights[i]+=strength; delta[i]+=strength*diff; strongest[i]=max(strongest[i],strength);
    }
  }
  for (let i=0;i<depth.length;i++) if (weights[i]) depth[i]=clamp(depth[i]+delta[i]*strongest[i]/weights[i]);
  return {width:w, height:h, depth, accepted:ready.length};
}

type Line = { m: number; b: number; votes: number };
/** Hough votes from strong horizontal-ish gradients. Lines use coordinates
 * relative to the optical centre, normalised by the longer side. */
function imageLines(w: number, h: number, l: Float32Array) {
  const length=max(w,h), bins=2*length+1, rows=81;
  const hist=new Uint16Array(bins*rows), edges: {x:number;y:number}[] = [];
  for (let y=1; y<h-1; y++) for (let x=1; x<w-1; x++) {
    const i=y*w+x;
    const dy=l[i+w-1]+2*l[i+w]+l[i+w+1] - l[i-w-1]-2*l[i-w]-l[i-w+1];
    if (abs(dy)<155) continue;
    const dx=l[i-w+1]+2*l[i+1]+l[i+w+1] - l[i-w-1]-2*l[i-1]-l[i+w-1];
    const m=-dx/dy;
    if (abs(m)>1.2) continue;
    const u=x+.5-w/2, v=y+.5-h/2;
    edges.push({x:u,y:v});
    for (let j=max(0,round((m+1)*40)-9); j<=min(rows-1,round((m+1)*40)+9); j++)
      hist[j*bins+length+round(v-u*(j/40-1))]++;
  }
  const candidates:number[] = [];
  for(let i=0;i<hist.length;i++) if(hist[i]>=max(15,length*.085)) candidates.push(i);
  candidates.sort((a,b)=>hist[b]-hist[a]);
  const lines:Line[]=[], columns=new Uint8Array(w);
  // Limit fitting work for images with many repeated roof or window edges.
  for(const k of candidates.slice(0,96)) {
    const m=floor(k/bins)/40-1, b=k%bins-length;
    let sx=0, sy=0, sxx=0, sxy=0, n=0;
    columns.fill(0);
    for (const {x,y} of edges) if(abs(y-m*x-b)<1.7){
      sx+=x; sy+=y; sxx+=x*x; sxy+=x*y; n++;
      columns[x+(w-1)*.5]=1;
    }
    // Isolated votes from unrelated branches are not a continuous line.
    let span=0, longest=0, gap=0;
    for(const hit of columns){
      if(hit){span++; gap=0; longest=max(longest,span);}
      else if(++gap>3) span=0;
    }
    if(longest < length*.145) continue;
    const varX=sxx-sx*sx/n;
    if (n < .16*length || varX/n < (.045*length)**2) continue;
    const slope=(sxy-sx*sy/n)/varX, intercept=(sy-slope*sx)/(n*length);
    if(lines.some(a=>abs(a.m-slope)<.04 && abs(a.b-intercept)<.018)) continue;
    lines.push({m:slope,b:intercept,votes:hist[k]});
    if (lines.length>=24) break;
  }
  return lines;
}

/** Require independently supported vanishing points on both sides. One family
 * of parallels, sky or texture alone cannot establish a focal length. */
function vanishingPoint(lines: Line[], sign: number) {
  let best: {x:number;y:number;score:number;support:Line[]}|undefined;
  for (let a=0; a<lines.length; a++) for (let b=0; b<a; b++) {
    const p=lines[a],q=lines[b];
    if (abs(p.m-q.m)<.14) continue;
    const x=(q.b-p.b)/(p.m-q.m), y=x*p.m+p.b;
    if (x*sign<.52 || x*sign>4 || abs(y)>.37) continue;
    const support=lines.filter(line=>abs(line.m*x+line.b-y)<.008*(1+abs(x)));
    if (support.length<3) continue;
    const score=support.reduce((s,l)=>s+l.votes,0);
    if (!best || score>best.score) best={x,y,score,support};
  }
  return best;
}

/** The equivalent focal length is a diagonal field-of-view prior. Use only
 * credible metadata. No physical scene scale is inferred here. */
export function estimateCamera(base:Field, rgba:Uint8ClampedArray, focal35mm?:number): CameraEstimate {
  check(base,rgba);
  const {width:w,height:h}=base;
  const prior = typeof focal35mm==='number' && focal35mm>=10 && focal35mm<=600 ?
    focal35mm*hypot(w,h)/(hypot(36,24)*max(w,h)) : undefined;
  const fallback:CameraEstimate = prior ?
    {focalRatio:prior,roll:0,source:'exif',confidence:.85} :
    {focalRatio:1.08,roll:0,source:'fallback',confidence:0};
  if (min(w,h)<48 || max(w,h)>1100) return fallback;
  const lines=imageLines(w,h,luminance(rgba));
  const left=vanishingPoint(lines,-1),right=vanishingPoint(lines,1);
  if (!left || !right || left.support.filter(x=>right.support.includes(x)).length>1) return fallback;
  // Orthogonal world directions with principal point at the image centre.
  const focal=Math.sqrt(-left.x*right.x-left.y*right.y);
  const roll=Math.atan2(right.y-left.y,right.x-left.x);
  if (!(focal>=.45 && focal<=2.8) || abs(roll)>.26) return fallback;
  if (prior) {
    if (abs(focal/prior-1)<.2) return {...fallback,roll,confidence:.92};
    return fallback;
  }
  return {focalRatio:focal,roll,source:'lines',confidence:min(.78,.09*min(left.support.length,right.support.length)+.25)};
}
