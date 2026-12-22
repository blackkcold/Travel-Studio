"""Optional offline COLMAP workflow for ordinary overlapping photographs."""
from pathlib import Path
import subprocess,sys,shutil,tempfile,argparse
from pack import normalize,apply,save,read_colmap

def main():
    ap=argparse.ArgumentParser()
    ap.add_argument("images",type=Path);ap.add_argument("output",type=Path)
    ap.add_argument("--limit",type=int,default=28)
    a=ap.parse_args()
    if not a.images.is_dir() or not 2<=a.limit<=80:ap.error("specify an image directory and --limit 2..80")
    if a.output.exists():ap.error("choose a new output name")
    colmap=shutil.which('colmap')
    if not colmap:ap.error("install COLMAP with dense reconstruction support")
    def run(*args):subprocess.run([colmap,*map(str,args)],check=True)
    with tempfile.TemporaryDirectory(prefix='travel-studio-') as tmp:
        root=Path(tmp)
        run("automatic_reconstructor","--workspace_path",root,"--image_path",a.images.resolve(),
            "--quality","HIGH","--dense","1","--mesher","POISSON")
        candidates=[p for p in (root/'dense').glob('*') if (p/'sparse').is_dir()]
        if not candidates:raise RuntimeError("no registered dense model")
        part=max(candidates,key=lambda p:len(list((p/'stereo/depth_maps').glob('**/*.geometric.bin'))))
        (part/'text').mkdir()
        run("model_converter","--input_path",part/'sparse',"--output_path",part/'text',"--output_type","TXT")
        frames=read_colmap(part,a.limit)
        save(a.output,a.output.stem,apply(frames,normalize(frames)),.0038)
        print('Packed',len(frames),'registered images from the largest component')
if __name__=='__main__':main()
