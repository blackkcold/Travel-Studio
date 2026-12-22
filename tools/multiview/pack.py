"""Build a self-contained calibrated TS multi-view file. OpenCV camera axes."""
import argparse,json,struct,gzip
from pathlib import Path
import numpy as np
from PIL import Image

def save(out,name,frames,pitch):
    if not 2<=len(frames)<=80 or sum(d.size for c,d,k,m in frames)>20000000:raise ValueError("use 2–80 views and <=20M total pixels")
    header=dict(format='TSMV1',name=name,voxel=pitch,frames=[])
    for c,d,k,m in frames:
        h,w=d.shape
        if c.shape!=(h,w,3):raise ValueError('align depth to RGB before packing')
        header['frames'].append(dict(w=w,h=h,k=list(map(float,k)),pose=np.array(m)[:3,:4].reshape(-1).tolist()))
    js=json.dumps(header,separators=(',',':')).encode()
    with gzip.GzipFile(filename=str(out),mode='wb',compresslevel=5,mtime=0) as f:
        f.write(struct.pack('<I',len(js))+js)
        for c,d,k,m in frames:f.write(c.astype('u1').tobytes());f.write(d.astype('<f4').tobytes())

def normalize(frames):
    first=frames[0][-1]
    clouds=[]
    for col,dep,(fx,fy,cx,cy),pose in frames:
        y,x=np.mgrid[:dep.shape[0]:6,:dep.shape[1]:6];z=dep[y,x]
        t=np.stack([(x-cx)*z/fx,(y-cy)*z/fy,z],axis=-1)
        valid=np.isfinite(z)&(z>0)
        if valid.sum()<10:raise ValueError("insufficient depth")
        clouds.append((t[valid]@pose[:3,:3].T+pose[:3,3]-first[:3,3])@first[:3,:3])
    lo,hi=np.percentile(np.concatenate(clouds),[1,99],axis=0)
    centre=(lo+hi)/2;scale=1.78/max(hi-lo)
    return first,centre,scale

def apply(frames,params):
    first,centre,scale=params
    out=[]
    for rgb,d,k,p in frames:
        q=np.linalg.inv(first)@p;q[:3,3]=(q[:3,3]-centre)*scale
        out.append((rgb,d*scale,k,q))
    return out

def read_colmap(root,limit):
    # dense workspace plus model_converter --output_type TXT in text/
    from scipy.spatial.transform import Rotation
    cam={}
    for s in (root/'text/cameras.txt').read_text().splitlines():
        if not s.strip() or s.startswith('#'):continue
        i,model,w,h,*a=s.split()
        if model=='SIMPLE_PINHOLE':a.insert(0,a[0])
        elif model!='PINHOLE':raise ValueError("export the undistorted dense camera model")
        fx,fy,cx,cy=map(float,a);cam[i]=(int(w),int(h),[fx,fy,cx-.5,cy-.5])
    lines=iter((root/'text/images.txt').read_text().splitlines());pairs=[]
    for s in lines:
        if not s.strip() or s.startswith('#'):continue
        next(lines,None)
        _,qw,qx,qy,qz,tx,ty,tz,i,name=s.split(maxsplit=9)
        if Path(name).is_absolute() or '..' in Path(name).parts:raise ValueError("invalid image name")
        path=root/'stereo/depth_maps'/(name+'.geometric.bin')
        if not path.exists():continue
        p=np.eye(4);p[:3,:3]=Rotation.from_quat([qx,qy,qz,qw]).as_matrix();p[:3,3]=[tx,ty,tz]
        pairs.append((name,path,np.linalg.inv(p),cam[i]))
    pairs.sort(key=lambda x:x[0]);frames=[]
    if len(pairs)<2:raise ValueError("need dense geometric depth maps")
    for idx in np.linspace(0,len(pairs)-1,min(limit,len(pairs))).round().astype(int):
        name,path,p,(W,H,k)=pairs[idx]
        with path.open('rb') as src:
            head=b''
            while head.count(b'&')<3:
                b=src.read(1)
                if not b or len(head)>60:raise ValueError('broken depth header')
                head+=b
            w,h,n=map(int,head.split(b'&')[:3])
            if n!=1 or min(w,h)<8 or w*h>80000000:raise ValueError('depth shape')
            d=np.fromfile(src,dtype='<f4',count=w*h).reshape(h,w)
        x=min(1,800/max(w,h),(19500000/(len(range(min(limit,len(pairs))))*w*h))**.5)
        size=(round(w*x),round(h*x))
        color=np.array(Image.open(root/'images'/name).convert('RGB').resize(size,Image.Resampling.LANCZOS))
        depth=np.asarray(Image.fromarray(d).resize(size,Image.Resampling.NEAREST))
        sx,sy=size[0]/W,size[1]/H
        frames.append((color,depth,[k[0]*sx,k[1]*sy,(k[2]+.5)*sx-.5,(k[3]+.5)*sy-.5],p))
    return frames

def read_json(path):
    h=json.loads(path.read_text());frames=[]
    for f in h['frames']:
        def local(name):
            p=(path.parent/f[name]).resolve()
            if not p.is_relative_to(path.parent.resolve()):raise ValueError('path outside capture')
            return p
        c=np.array(Image.open(local('rgb')).convert('RGB'));z=local('depth')
        d=np.load(z,allow_pickle=False) if z.suffix=='.npy' else np.asarray(Image.open(z))
        p=np.array(f['camera_to_world'],dtype=float).reshape(4,4)
        frames.append((c,d.astype('f4')*h.get('depth_unit',.001),f['k'],p))
    return frames

if __name__=='__main__':
    ap=argparse.ArgumentParser();ap.add_argument('source',type=Path);ap.add_argument('out',type=Path)
    ap.add_argument('--limit',type=int,default=28);ap.add_argument('--voxel',type=float,default=.0035)
    a=ap.parse_args()
    if not 2<=a.limit<=80:ap.error('--limit must be 2..80')
    frames=read_colmap(a.source,a.limit) if a.source.is_dir() else read_json(a.source)
    save(a.out,a.out.stem,apply(frames,normalize(frames)),a.voxel)
    print(a.out,len(frames),'frames')
