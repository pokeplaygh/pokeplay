#!/usr/bin/env python3
"""The decoratives whose original art is not one ordinary 56-frame sheet, imported as STILL pictures:

  animated   several whole sheets cycled for a shimmer (Gastly Head, the shiny costumes): the first.
  one a side one small picture per facing direction, or one sheet per direction with its own
             animation (halo, wings, cape, tails, cake hat ...): the first picture of each direction.

A still picture has to follow the trainer's head as it bobs through the walk, run, bike and surf
frames, so each is shifted the way an ordinary rigid hat moves (the Poke Ball Head's own sheet).

  python3 tools/export_decos_special.py <unity characters/decos folder> [--dry]
"""
import json, re, sys
from pathlib import Path
from PIL import Image
sys.path.insert(0, str(Path(__file__).parent))
from export_decos import frame_meta, png_h, COLS, ROWS, FRAMES, CELL_W, CELL_H, ANCHOR_X, ANCHOR_Y
from export_decos_missing import guid_of, frames_by_guid, sheet

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "client/public/chars/decos"
DIRS = ["Down", "Up", "Left", "Right"]          # the rows of a sheet, top to bottom
RIGID = 775                                      # Poke Ball Head: a hat that never changes shape

ANIMATED = {"Gastly Head": "Gastly Head_1"}
ANIMATED_GENDERED = {"Shiny Summer Victini Costume": "Shiny Summer Victini Costume_1",
                     "Shiny Halloween Cacturne Costume": "Shiny Halloween Cacturne Costume_1",
                     "Shiny Christmas Marill Costume": "Shiny Christmas Marill Costume_1"}
FOUR = ["Plain Paper Hat", "PokePlay Ball Head"]  # one sheet of four pictures, one a direction
PER_DIR = ["Anniversary Cake Hat", "Balloon Tails", "Easter Hoppip Hat", "Ivysaur Hat", "Mega Charizard X Mask",
           "Neon Halo", "Neon Wings", "Waterfall Cape", "Waterfall Wings"]
BORROW = {"Waterfall Wings": "Waterfall Cape"}   # its own frame files are gone; the cape's sheets are cut the same


def head_offsets():
    """How far the head sits from its place in a row's first frame, for each of the 56 frames."""
    im = Image.open(OUT / f"{RIGID}.png").convert("RGBA")
    off = []
    for i in range(FRAMES):
        r, c = divmod(i, COLS)
        box = lambda cc: im.crop((cc * CELL_W, r * CELL_H, (cc + 1) * CELL_W, (r + 1) * CELL_H)).getbbox()
        a, b = box(0), box(c)
        off.append((b[0] - a[0], b[1] - a[1]) if a and b else (0, 0))
    return off


def cut(png: Path, asset: Path):
    m = frame_meta(asset)
    if not m: return None
    x, y, w, h, pvx, pvy = m
    left, top = round(x), round(png_h(png) - (y + h))
    crop = Image.open(png).convert("RGBA").crop((left, top, left + round(w), top + round(h)))
    return crop, ANCHOR_X - round(pvx * w), ANCHOR_Y - round(h * (1 - pvy))


def stamp(out, row, piece, off):
    crop, px, py = piece
    for c in range(COLS):
        dx, dy = off[row * COLS + c]
        out.alpha_composite(crop, (max(0, c * CELL_W + px + dx), max(0, row * CELL_H + py + dy)))


def blank(): return Image.new("RGBA", (COLS * CELL_W, ROWS * CELL_H), (0, 0, 0, 0))


def main():
    deco = Path(sys.argv[1]); dry = "--dry" in sys.argv
    items = {i["name"]: i for i in json.loads((ROOT / "client/public/data/items.json").read_text()) if i.get("type") == "Decorative"}
    manifest = json.loads((OUT / "decos.json").read_text())
    have = {d["id"] for d in manifest}
    by_guid, off = frames_by_guid(deco), head_offsets()
    done, left = [], []

    def add(name, front, behind=None, gendered=None):
        it = items[name]; did = it["id"]
        row = {"id": did, "name": name, "slot": it["slot"], "dyable": bool(it.get("dyable")), "behind": bool(behind)}
        if not dry:
            if gendered:
                gendered[0].save(OUT / f"{did}_m.png"); gendered[1].save(OUT / f"{did}_f.png"); row["gendered"] = True
            else:
                front.save(OUT / f"{did}.png")
                if behind: behind.save(OUT / f"{did}_b.png")
            manifest.append(row)
        done.append(name)

    def whole(file_stem):
        png = deco / f"{file_stem}.png"
        prefix = by_guid.get(guid_of(png) or "") if png.exists() else None
        if not prefix: return None
        s, n = sheet(deco, png, prefix)
        return s if n == FRAMES else None

    for name, stem in ANIMATED.items():
        if name not in items or items[name]["id"] in have: continue
        s = whole(stem)
        add(name, s) if s else left.append(name)
    for name, stem in ANIMATED_GENDERED.items():
        if name not in items or items[name]["id"] in have: continue
        m, f = whole(f"Male {stem}"), whole(f"Female {stem}")
        add(name, None, gendered=(m or f, f or m)) if (m or f) else left.append(name)
    for name in FOUR:
        if name not in items or items[name]["id"] in have: continue
        # the sheet keeps the name the item had; it is the one narrow "... Ball Head" / the item's own
        cands = [deco / f"{name}.png"] + [p for p in deco.glob("*Ball Head.png") if Image.open(p).size[0] < 100] if "Ball Head" in name else [deco / f"{name}.png"]
        png = next((p for p in cands if p.exists() and by_guid.get(guid_of(p) or "")), None)
        if not png: left.append(name); continue
        prefix, out = by_guid[guid_of(png)], blank()
        for r in range(ROWS):
            piece = cut(png, deco / f"{prefix}_{r}.asset")
            if piece: stamp(out, r, piece, off)
        add(name, out)
    for name in PER_DIR:
        if name not in items or items[name]["id"] in have: continue
        front, behind, any_b, n = blank(), blank(), False, 0
        for r, d in enumerate(DIRS):
            for layer in ("Front", "Behind"):
                png = deco / f"{name}_{layer}_{d}.png"
                if not png.exists(): continue
                prefix = by_guid.get(guid_of(png) or "")
                if not prefix and name in BORROW:
                    twin = next((deco / f"{BORROW[name]}_{l}_{d}.png" for l in ("Front", "Behind") if (deco / f"{BORROW[name]}_{l}_{d}.png").exists()), None)
                    prefix = by_guid.get(guid_of(twin) or "") if twin else None
                if not prefix: continue
                piece = cut(png, deco / f"{prefix}_0.asset")
                if not piece: continue
                stamp(behind if layer == "Behind" else front, r, piece, off); n += 1
                any_b = any_b or layer == "Behind"
        add(name, front, behind if any_b else None) if n == 4 else left.append(f"{name} ({n} of 4 directions)")

    if not dry:
        manifest.sort(key=lambda d: (d["slot"], d["name"]))
        (OUT / "decos.json").write_text(json.dumps(manifest, separators=(",", ":")))
    print(f"{'would add' if dry else 'added'} {len(done)}: {', '.join(done)}")
    print(f"left alone {len(left)}: {', '.join(left)}")


if __name__ == "__main__":
    main()
