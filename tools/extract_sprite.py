#!/usr/bin/env python3
"""Extract sprites packed in Unity SpriteAtlas textures into individual PNGs.
For each sprite name: read its .asset (texture guid + m_Rect), find the atlas
PNG by guid, crop (flipping Unity's bottom-left Y), save to the output dir.

Usage: python3 extract_sprite.py <out_dir> <SpriteName> [SpriteName ...]
"""
import re, sys, struct
from pathlib import Path
from PIL import Image

PROJ = Path("/Users/you/pnrecon/out/UnityProject/ExportedProject")
SPRITE_DIR = PROJ / "Assets/Sprite"
TEX_DIR = PROJ / "Assets/Texture2D"

# guid -> texture png (scan Texture2D metas once)
def guid_to_tex():
    m = {}
    for meta in TEX_DIR.glob("*.png.meta"):
        g = re.search(r"guid:\s*([0-9a-f]{32})", meta.read_text(errors="ignore"))
        if g:
            m[g.group(1)] = meta.with_suffix("")  # drop .meta -> .png
    return m

def asset_for(name):
    p = SPRITE_DIR / f"{name}.asset"
    return p if p.exists() else None

def extract(name, guidmap, out_dir):
    a = asset_for(name)
    if not a:
        print(f"  {name}: no .asset"); return False
    t = a.read_text(errors="ignore")
    r = re.search(r"m_Rect:\s*\n\s*serializedVersion:.*?\n\s*x:\s*([-\d.]+)\s*\n\s*y:\s*([-\d.]+)\s*\n\s*width:\s*([-\d.]+)\s*\n\s*height:\s*([-\d.]+)", t)
    g = re.search(r"texture: \{fileID: -?\d+, guid: ([0-9a-f]{32})", t)
    if not r or not g:
        print(f"  {name}: no rect/texture"); return False
    x, y, w, h = (float(v) for v in r.groups())
    tex = guidmap.get(g.group(1))
    if not tex or not tex.exists():
        print(f"  {name}: atlas {g.group(1)[:8]} not found"); return False
    img = Image.open(tex).convert("RGBA")
    top = img.height - (y + h)
    crop = img.crop((round(x), round(top), round(x + w), round(top + h)))
    out = Path(out_dir) / f"{name}.png"
    crop.save(out)
    print(f"  {name}: {int(w)}x{int(h)} from {tex.name[:40]} -> {out.name}")
    return True

if __name__ == "__main__":
    out_dir = sys.argv[1]
    Path(out_dir).mkdir(parents=True, exist_ok=True)
    gm = guid_to_tex()
    print(f"atlas textures indexed: {len(gm)}")
    for name in sys.argv[2:]:
        extract(name, gm, out_dir)
