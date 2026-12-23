"""Populate a local-only benchmark directory from the official Middlebury server."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import hashlib
import json
import subprocess

manifest = Path(__file__).with_name("sources.sha256").read_text().splitlines()
expected = {row.split()[1]: row.split()[0] for row in manifest}
out = Path("tmp") / "depth-benchmark15"
out.mkdir(parents=True, exist_ok=True)
BASE = "https://vision.middlebury.edu/stereo/data/scenes"
datasets = {
    2005: "Art Books Dolls Laundry Moebius Reindeer",
    2006: ("Aloe Baby1 Baby2 Baby3 Bowling1 Bowling2 Cloth1 Cloth2 Cloth3 Cloth4 "
           "Flowerpots Lampshade1 Lampshade2 Midd1 Midd2 Monopoly Plastic Rocks1 "
           "Rocks2 Wood1 Wood2"),
    2014: "Backpack Bicycle1 Cable",
}


def records():
    for year, scenes in datasets.items():
        for scene in scenes.split():
            root = BASE + str(year)
            if year == 2014:
                root += f"/datasets/{scene}-perfect"
                rgb, gt = "im0.png", "disp0.pfm"
            else:
                root += f"/HalfSize/{scene}"
                rgb, gt = f"Illum1/Exp{year - 2004}/view1.png", "disp1.png"
            yield dict(year=year, scene=scene, rgb=f"{root}/{rgb}", gt=f"{root}/{gt}")


def get(args):
    record, key = args
    url = record[key]
    name = "image.png" if key == "rgb" else "disp" + Path(url).suffix
    relative = record["scene"] + "/" + name
    path = out / relative
    path.parent.mkdir(exist_ok=True)
    source = path if path.is_file() else path.with_suffix(".part")
    if source != path:
        subprocess.run([
            "curl", "--fail", "--location", "--silent", "--show-error",
            "--max-filesize", "45000000", "--max-time", "95", "--retry", "2",
            url, "-o", str(source),
        ], check=True)
    sha = hashlib.sha256(source.read_bytes()).hexdigest()
    if sha != expected[relative]:
        raise ValueError("Unexpected source digest for " + relative)
    if source != path:
        source.rename(path)
    print(relative, sha, flush=True)
    return sha + "  " + relative


if __name__ == "__main__":
    index = list(records())
    with ThreadPoolExecutor(4) as pool:
        hashes = list(pool.map(get, [(s, k) for s in index for k in ["rgb", "gt"]]))
    (out / "scenes.json").write_text(json.dumps(index, indent=2))
    (out / "data.sha256").write_text("\n".join(hashes) + "\n")
