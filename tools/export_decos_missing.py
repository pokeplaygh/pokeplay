#!/usr/bin/env python3
"""Decoratives that export_decos.py left without a picture because their FRAME files are named
differently from their sheet ("Wulfric's Coat.png" is cut by "Wulfric Coat_0.asset" ...). Here each
sheet's frames are found by the sheet's own id (the guid in its .meta, which every frame names), so
the names need not agree. Only the ordinary 56-frame sheets are taken; a decorative drawn as
separate sheets per direction or as an animation is reported and left alone.

  python3 tools/export_decos_missing.py <unity characters/decos folder> [--dry]

Adds <id>.png (+ <id>_b.png) to client/public/chars/decos and the rows to decos.json.
"""
import json, re, sys
from pathlib import Path
from PIL import Image
sys.path.insert(0, str(Path(__file__).parent))
from export_decos import frame_meta, png_h, COLS, ROWS, FRAMES, CELL_W, CELL_H, ANCHOR_X, ANCHOR_Y

ROOT = Path(__file__).resolve().parent.parent
ITEMS = ROOT / "client/public/data/items.json"
OUT = ROOT / "client/public/chars/decos"


def guid_of(png: Path):
    meta = Path(str(png) + ".meta")
    m = re.search(r"guid:\s*([0-9a-f]{32})", meta.read_text(errors="ignore")) if meta.exists() else None
    return m.group(1) if m else None


def frames_by_guid(deco: Path):
    """texture guid -> the name its frames carry (from every <prefix>_0.asset)."""
    out = {}
    for a in deco.glob("*_0.asset"):
        m = re.search(r"texture:\s*\{fileID:\s*\d+,\s*guid:\s*([0-9a-f]{32})", a.read_text(errors="ignore"))
        if m: out.setdefault(m.group(1), a.name[: -len("_0.asset")])
    return out


def sheet(deco: Path, png: Path, prefix: str):
    src = Image.open(png).convert("RGBA")
    tex_h = png_h(png)
    out = Image.new("RGBA", (COLS * CELL_W, ROWS * CELL_H), (0, 0, 0, 0))
    placed = 0
    for i in range(FRAMES):
        a = deco / f"{prefix}_{i}.asset"
        m = frame_meta(a) if a.exists() else None
        if not m: continue
        x, y, w, h, pvx, pvy = m
        left, top = round(x), round(tex_h - (y + h))
        crop = src.crop((left, top, left + round(w), top + round(h)))
        cx, cy = (i % COLS) * CELL_W, (i // COLS) * CELL_H
        out.alpha_composite(crop, (cx + ANCHOR_X - round(pvx * w), cy + ANCHOR_Y - round(h * (1 - pvy))))
        placed += 1
    return out, placed


def main():
    deco = Path(sys.argv[1]); dry = "--dry" in sys.argv
    items = json.loads(ITEMS.read_text())
    manifest = json.loads((OUT / "decos.json").read_text())
    have = {d["id"] for d in manifest}
    by_guid = frames_by_guid(deco)
    done, left = [], []
    for it in items:
        if it.get("type") != "Decorative" or not it.get("slot") or it["id"] in have: continue
        name, did = it["name"], it["id"]
        png = deco / f"{name}.png"
        prefix = by_guid.get(guid_of(png) or "") if png.exists() else None
        if not prefix: left.append(f"{name} (no single sheet with frames)"); continue
        front, n = sheet(deco, png, prefix)
        if n != FRAMES: left.append(f"{name} ({n} of {FRAMES} frames: not an ordinary sheet)"); continue
        behind = None
        for cand in (deco / f"{prefix}_Behind.png", deco / f"{name}_Behind.png"):
            bp = by_guid.get(guid_of(cand) or "") if cand.exists() else None
            if bp:
                b, bn = sheet(deco, cand, bp)
                if bn == FRAMES: behind = b
                break
        if not dry:
            front.save(OUT / f"{did}.png")
            if behind: behind.save(OUT / f"{did}_b.png")
            manifest.append({"id": did, "name": name, "slot": it["slot"], "dyable": bool(it.get("dyable")), "behind": bool(behind)})
        done.append(f"{name} <- {prefix}{' (+behind)' if behind else ''}")
    if not dry:
        manifest.sort(key=lambda d: (d["slot"], d["name"]))
        (OUT / "decos.json").write_text(json.dumps(manifest, separators=(",", ":")))
    print(f"{'would add' if dry else 'added'} {len(done)}:"); [print("  " + d) for d in done]
    print(f"left alone {len(left)}:"); [print("  " + d) for d in left]


if __name__ == "__main__":
    main()
