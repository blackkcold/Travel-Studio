"""Compare normalized inverse depth with public disparity after prediction."""
from pathlib import Path
import csv
import hashlib
import json
import numpy as np
from PIL import Image

MODEL = "fcf51f1b230362b28690bb9d1809bf0431f29cad20534e3f589bd7285547f20d"
ROOT = Path("tmp/depth-benchmark15")
manifest = Path(__file__).with_name("sources.sha256").read_text().splitlines()
expected = {row.split()[1]: row.split()[0] for row in manifest}


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def truth(directory, record):
    w, h = record["w"], record["h"]
    if record["year"] != 2014:
        # HalfSize stores full-size disparity, with zero denoting unknown.
        gt = np.asarray(Image.open(directory / "disp.png"), dtype=float) / 2
        gt[gt == 0] = np.inf
        assert gt.shape == (h, w)
        return gt

    with (directory / "disp.pfm").open("rb") as file:
        assert file.readline().strip() == b"Pf"
        width, height = map(int, file.readline().split())
        assert (width, height) == (record["W"], record["H"])
        assert float(file.readline()) < 0  # little-endian, bottom to top
        raw = np.fromfile(file, dtype="<f4").reshape(height, width)[::-1, :]
        x = ((np.arange(w) + .5) * (width / w)).astype(int)
        y = ((np.arange(h) + .5) * (height / h)).astype(int)
        return raw[np.ix_(y, x)].astype(float) * (w / width)


def read(directory, record, key):
    shape = record[key]
    file = directory / (key + ".f32")
    assert digest(file) == shape["sha"]
    height, width = shape["height"], shape["width"]
    h, w = record["h"], record["w"]
    data = np.fromfile(file, dtype="<f4").astype(float).reshape(height, width)
    assert np.isfinite(data).all() and data.min() >= 0 and data.max() <= 1
    if (height, width) != (h, w):
        from scipy.ndimage import map_coordinates
        y, x = np.indices((h, w))
        grid = [(y + .5) * height / h - .5, (x + .5) * width / w - .5]
        data = map_coordinates(data, grid, order=1, mode="nearest")
    return data


def score(gt, z):
    valid = np.isfinite(gt)
    with np.errstate(invalid="ignore"):
        dx = np.abs(np.diff(gt, axis=1))
        dx = (dx > 2) & np.isfinite(dx)
        dy = np.abs(np.diff(gt, axis=0))
        dy = (dy > 2) & np.isfinite(dy)
    edge = (np.pad(dx, ((0, 0), (0, 1))) | np.pad(dx, ((0, 0), (1, 0))) |
            np.pad(dy, ((1, 0), (0, 0))) | np.pad(dy, ((0, 1), (0, 0))))

    def residual(mask):
        a, b = z[mask], gt[mask]
        slope = ((a - a.mean()) * (b - b.mean())).sum() / ((a - a.mean()) ** 2).sum()
        assert slope > 0
        return np.abs((z - a.mean()) * slope + b.mean() - gt)

    err = residual(valid)
    y, x = np.indices(gt.shape)
    fit = valid & ((x // 32 + y // 32) % 2 == 0)
    return dict(
        valid=int(valid.sum()), boundary=int(edge.sum()),
        mae=float(err[valid].mean()),
        edge_mae=float(err[edge].mean()) if edge.any() else None,
        bad4pct=float((err[valid] > 4).mean() * 100),
        p95=float(np.quantile(err[valid], .95)),
        held_mae=float(residual(fit)[valid & ~fit].mean()),
    )


def summarize(rows):
    out = {}
    for metric in ["mae", "edge_mae", "bad4pct", "held_mae", "p95"]:
        valid = [r for r in rows if r["base_" + metric] is not None]
        a, b = [np.array([r[k + "_" + metric] for r in valid]) for k in ["base", "candidate"]]
        # Paired scene resampling. Pixels within one photo are not independent.
        draws = np.random.default_rng(150).integers(0, len(a), size=(10000, len(a)))
        delta = 100 * (b[draws].mean(axis=1) / a[draws].mean(axis=1) - 1)
        out[metric] = dict(
            resampled_delta_pct=np.quantile(delta, [.025, .975]).tolist(),
            n=len(a), base=float(a.mean()), candidate=float(b.mean()),
            delta_pct=float(100 * (b.mean() / a.mean() - 1)), wins=int((b < a).sum()),
            worst=valid[int(np.argmax(b - a))]["scene"], max_delta=float((b - a).max()),
        )
    return out


def evaluate():
    rows = []
    for item in json.loads((ROOT / "scenes.json").read_text()):
        scene = item["scene"]
        assert scene + "/image.png" in expected
        directory = ROOT / scene
        gt_name = "disp.png" if item["year"] != 2014 else "disp.pfm"
        assert digest(directory / gt_name) == expected[scene + "/" + gt_name]
        p = json.loads((directory / "release.json").read_text())
        assert item["year"] == p["year"] and scene == p["scene"]
        assert p["model"] == MODEL and p["runtime"] == "1.23.2"
        assert digest(directory / "image.png") == p["input"] == expected[scene + "/image.png"]
        gt = truth(directory, p)
        row = dict(scene=scene, year=item["year"], passes=len(p["fine"]["passes"]))
        for prefix, mode in [("base", "normal"), ("candidate", "fine")]:
            for name, value in score(gt, read(directory, p, mode)).items():
                row[prefix + "_" + name] = value
        rows.append(row)
    assert len(rows) == 30 and len({row["scene"] for row in rows}) == 30
    with (ROOT / "scores.csv").open("w", newline="") as file:
        writer = csv.DictWriter(file, fieldnames=list(rows[0]), lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)
    total = json.dumps(summarize(rows), indent=2)
    print(total)
    (ROOT / "aggregate.json").write_text(total + "\n")


if __name__ == "__main__":
    evaluate()
