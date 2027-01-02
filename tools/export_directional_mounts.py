#!/usr/bin/env python3
"""Export the original game's DIRECTIONAL-format mounts — the handful of event
mounts (Spheal Sleigh, Vulpix Sledge, Anniversary Solgaleo, + Shiny twins) that
DON'T use the standard single-sheet grid. Instead each (layer, direction) pair is
its own sheet "<name>_<Behind|Front>_<Dir>.png" with per-frame .asset rects, and
they carry MORE than 3 frames per direction (Spheal=5, Solgaleo=4, Vulpix=3).

The standard export_mounts.py can't read these (no flat sheet, >3 frames/dir), so
they were missing from the game. This emits them in a variable-frame layout the
renderer understands via the optional `map` (dir -> base-cell indices) + `foff`
(front-cell offset) fields, and APPENDS them to mounts.json without touching the
431 grid mounts.

Output:
  client/public/chars/mounts/<id>.png   cols=MAXF wide, 8 rows:
      base  rows 0-3 = down/up/left/right
      front rows 4-7 = down/up/left/right   (front cell = base cell + 4*cols)
  client/public/chars/mounts/mounts.json  merged: adds {id,name,surf,base,front,mirror,map,foff}
"""
import json, re, struct, os, glob
from pathlib import Path
from PIL import Image

M = Path(os.path.expanduser("~") + "/pnrecon/out/UnityProject/ExportedProject/Assets/Resources/mounts")
ITEMS = Path("/Users/you/pndev/client/public/data/items.json")
OUT = Path("/Users/you/pndev/client/public/chars/mounts")

CELL_W, CELL_H = 200, 208        # same cell box as the grid mounts (feet-aligned)
ANCHOR_X, ANCHOR_Y = 100, 150    # x = horizontal pivot; y initial (overridden by feet-align)
FEET_ROW = 192                   # feet bottom-align to this row (= rider feet line)
DIRS = ["Down", "Up", "Left", "Right"]  # base rows 0-3 / front rows 4-7
NUM = r"([-\d.eE+]+)"


def png_size(p: Path):
    w, h = struct.unpack(">II", p.read_bytes()[16:24])
    return w, h


def frame_meta(asset: Path):
    t = asset.read_text(errors="ignore")
    r = re.search(rf"m_Rect:.*?x:\s*{NUM}.*?y:\s*{NUM}.*?width:\s*{NUM}.*?height:\s*{NUM}", t, re.S)
    p = re.search(rf"m_Pivot:\s*{{x:\s*{NUM},\s*y:\s*{NUM}}}", t)
    if not r or not p:
        return None
    x, y, w, h = (float(g) for g in r.groups())
    return x, y, w, h, float(p.group(1)), float(p.group(2))


def place(sheet, texH, asset: Path, out, cell, cols) -> bool:
    """Crop a frame from its (layer,dir) sheet and composite it into output `cell`."""
    m = frame_meta(asset)
    if not m:
        return False
    x, y, w, h, pvx, pvy = m
    left, top = round(x), round(texH - (y + h))
    crop = sheet.crop((left, top, left + round(w), top + round(h)))
    if not crop.getbbox():
        return False
    cx, cy = (cell % cols) * CELL_W, (cell // cols) * CELL_H
    px = cx + ANCHOR_X - round(pvx * w)
    py = cy + ANCHOR_Y - round(h * (1 - pvy))
    out.alpha_composite(crop, (px, py))
    return True


def frames_for(name, layer, d):
    """Sorted .asset frame paths for one (layer, direction), by frame index."""
    fs = glob.glob(str(M / f"{name}_{layer}_{d}_*.asset"))
    return sorted(fs, key=lambda s: int(re.search(r"_(\d+)\.asset$", s).group(1)))


def bottom_align(out, cols, foff):
    """Re-anchor each (base cell, its front cell) PAIR so the mount's feet sit on
    a common row — same idea as the grid exporter, but pairing base cell `c` with
    front cell `c+foff` so the rider stays seated inside the mount."""
    def region(cell):
        cx, cy = (cell % cols) * CELL_W, (cell // cols) * CELL_H
        return (cx, cy, cx + CELL_W, cy + CELL_H)
    for di in range(4):
        for i in range(cols):
            bc = di * cols + i
            fc = bc + foff
            br, fr = region(bc), region(fc)
            base, front = out.crop(br), out.crop(fr)
            bb, fb = base.getbbox(), front.getbbox()
            if not bb and not fb:
                continue
            bottom = max((bb[3] if bb else 0), (fb[3] if fb else 0))
            delta = FEET_ROW - bottom
            if delta == 0:
                continue
            out.paste((0, 0, 0, 0), br)
            out.paste((0, 0, 0, 0), fr)
            if bb:
                out.alpha_composite(base.crop(bb), (br[0] + bb[0], br[1] + bb[1] + delta))
            if fb:
                out.alpha_composite(front.crop(fb), (fr[0] + fb[0], fr[1] + fb[1] + delta))


def export_one(it):
    name, did = it["name"], it["id"]
    counts = {(layer, d): frames_for(name, layer, d) for layer in ("Behind", "Front") for d in DIRS}
    cols = max((len(v) for v in counts.values()), default=0)
    if cols == 0:
        return None
    foff = 4 * cols
    out = Image.new("RGBA", (cols * CELL_W, 8 * CELL_H), (0, 0, 0, 0))
    base_cells, front_cells, mapping = set(), set(), {}
    sheets = {}  # cache loaded (layer,dir) sheets

    def sheet_for(layer, d):
        if (layer, d) not in sheets:
            p = M / f"{name}_{layer}_{d}.png"
            sheets[(layer, d)] = (Image.open(p).convert("RGBA"), png_size(p)[1]) if p.exists() else (None, 0)
        return sheets[(layer, d)]

    for di, d in enumerate(DIRS):
        bframes, fframes = counts[("Behind", d)], counts[("Front", d)]
        bsheet, bH = sheet_for("Behind", d)
        if bsheet:
            for i, a in enumerate(bframes):
                if place(bsheet, bH, Path(a), out, di * cols + i, cols):
                    base_cells.add(di * cols + i)
        fsheet, fH = sheet_for("Front", d)
        if fsheet:
            for i, a in enumerate(fframes):
                if place(fsheet, fH, Path(a), out, (4 + di) * cols + i, cols):
                    front_cells.add(di * cols + i)  # store the BASE-cell index (front = +foff)
        n = max(len(bframes), len(fframes))
        mapping[d.lower()] = [di * cols + i for i in range(n)]

    if not base_cells and not front_cells:
        return None
    bottom_align(out, cols, foff)  # feet-align so the mount stands on the rider's ground line
    out.save(OUT / f"{did}.png")
    # mirror when there are no real LEFT frames (row di=2) in either layer.
    left_cells = set(range(2 * cols, 3 * cols))
    mirror = not (left_cells & (base_cells | front_cells))
    return {"id": did, "name": name, "surf": it["type"] == "SurfMount",
            "base": sorted(base_cells), "front": sorted(front_cells),
            "mirror": mirror, "map": mapping, "foff": foff}


# Directional mounts to recover (the rest of the missing 34 have no frame assets).
TARGETS = ["Spheal Sleigh Mount", "Shiny Spheal Sleigh Mount",
           "Vulpix Sledge Mount", "Shiny Vulpix Sledge Mount",
           "Anniversary Solgaleo Mount", "Shiny Anniversary Solgaleo Mount"]


def main():
    items = {i["name"]: i for i in json.loads(ITEMS.read_text()) if i.get("type") in ("Mount", "SurfMount")}
    manifest = json.loads((OUT / "mounts.json").read_text())
    by_name = {m["name"]: m for m in manifest}
    added = []
    for nm in TARGETS:
        it = items.get(nm)
        if not it:
            print(f"  SKIP {nm}: not in items.json")
            continue
        entry = export_one(it)
        if not entry:
            print(f"  SKIP {nm}: no frames placed")
            continue
        by_name[nm] = entry  # add or replace
        added.append(f"{nm} (cols={entry['foff'] // 4}, base={len(entry['base'])}, front={len(entry['front'])})")
    merged = sorted(by_name.values(), key=lambda d: d["name"])
    (OUT / "mounts.json").write_text(json.dumps(merged, separators=(",", ":")))
    print(f"added/updated {len(added)} directional mounts; manifest now {len(merged)} mounts")
    for a in added:
        print("  +", a)


if __name__ == "__main__":
    main()
