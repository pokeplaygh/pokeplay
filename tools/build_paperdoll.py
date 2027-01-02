#!/usr/bin/env python3
"""Composite the original game's paperdoll layers (skin + pants + shirt + hair + ...) into
ONE uniform character spritesheet + Phaser atlas.

Each Unity Sprite .asset gives m_Rect (region, bottom-left origin) and m_Pivot
(normalized). Every layer's pivot maps to the SAME world anchor (the character's
feet), so we align all layers by pivot into a fixed cell. 56 frames -> 14x4 grid.
"""
import json, re, struct, sys
from pathlib import Path
from PIL import Image

BASE = Path("/Users/you/pnrecon/out/UnityProject/ExportedProject/Assets/Resources/characters/base")
OUT = Path("/Users/you/pndev/client/public/chars")

COLS, ROWS, FRAMES = 14, 4, 56
CELL_W, CELL_H = 64, 80
ANCHOR_X, ANCHOR_Y = 32, 74  # feet anchor inside each cell (top-left origin)

def png_h(p: Path):
    return struct.unpack(">II", p.read_bytes()[16:24])[1]

NUM = r"([-\d.eE+]+)"
def frame_meta(asset: Path):
    t = asset.read_text(errors="ignore")
    r = re.search(rf"m_Rect:.*?x:\s*{NUM}.*?y:\s*{NUM}.*?width:\s*{NUM}.*?height:\s*{NUM}", t, re.S)
    p = re.search(rf"m_Pivot:\s*{{x:\s*{NUM},\s*y:\s*{NUM}}}", t)
    if not r or not p:
        return None
    x, y, w, h = (float(g) for g in r.groups())
    pvx, pvy = float(p.group(1)), float(p.group(2))
    return x, y, w, h, pvx, pvy

def paste_layer(sheet: Image.Image, texH: int, name: str, i: int, dst: Image.Image, cx: int, cy: int):
    asset = BASE / f"{name}_{i}.asset"
    if not asset.exists():
        return
    m = frame_meta(asset)
    if not m:
        return
    x, y, w, h, pvx, pvy = m
    # crop region (convert bottom-left -> top-left)
    left, top = round(x), round(texH - (y + h))
    crop = sheet.crop((left, top, left + round(w), top + round(h)))
    # pivot position inside the cropped frame (top-left origin)
    piv_x = pvx * w
    piv_y = h * (1 - pvy)
    px = cx + ANCHOR_X - round(piv_x)
    py = cy + ANCHOR_Y - round(piv_y)
    dst.alpha_composite(crop, (px, py))

def build(outfit_name: str, layers: list[str]):
    OUT.mkdir(parents=True, exist_ok=True)
    sheets = {l: Image.open(BASE / f"{l}.png").convert("RGBA") for l in layers}
    heights = {l: png_h(BASE / f"{l}.png") for l in layers}
    out = Image.new("RGBA", (COLS * CELL_W, ROWS * CELL_H), (0, 0, 0, 0))
    for i in range(FRAMES):
        cx, cy = (i % COLS) * CELL_W, (i // COLS) * CELL_H
        for l in layers:  # bottom -> top
            paste_layer(sheets[l], heights[l], l, i, out, cx, cy)
    out.save(OUT / f"{outfit_name}.png")

    frames = {}
    for i in range(FRAMES):
        frames[f"{outfit_name}_{i}"] = {
            "frame": {"x": (i % COLS) * CELL_W, "y": (i // COLS) * CELL_H, "w": CELL_W, "h": CELL_H},
            "rotated": False, "trimmed": False,
            "spriteSourceSize": {"x": 0, "y": 0, "w": CELL_W, "h": CELL_H},
            "sourceSize": {"w": CELL_W, "h": CELL_H},
        }
    atlas = {"frames": frames, "meta": {"image": f"{outfit_name}.png",
             "size": {"w": COLS * CELL_W, "h": ROWS * CELL_H}, "scale": "1"}}
    (OUT / f"{outfit_name}.json").write_text(json.dumps(atlas))
    print(f"{outfit_name}: composited {len(layers)} layers x {FRAMES} frames "
          f"-> {COLS*CELL_W}x{ROWS*CELL_H}, cell {CELL_W}x{CELL_H}, anchor ({ANCHOR_X},{ANCHOR_Y})")

if __name__ == "__main__":
    # default male trainer: skin -> eyes -> pants -> shirt -> hair
    build("trainer", ["WhiteMale", "Both1", "Male1_Pants", "Male1_Shirt", "Male1_Hair"])
