#!/usr/bin/env python3
"""Convert one of the original game's character paperdoll sheets (Unity Sprite .asset rects)
into a Phaser 3 'hash' texture atlas JSON.

Unity sprite rects use a bottom-left origin; Phaser uses top-left, so y is flipped.
Frames are emitted as <name>_<i>. We keep them untrimmed (full rect) and align by
bottom-center at render time.
"""
import json, re, struct, sys
from pathlib import Path

BASE = Path("/Users/you/pnrecon/out/UnityProject/ExportedProject/Assets/Resources/characters/base")

def png_size(p: Path):
    d = p.read_bytes()
    w, h = struct.unpack(">II", d[16:24])
    return w, h

def rect_of(asset: Path):
    t = asset.read_text(errors="ignore")
    m = re.search(r"m_Rect:.*?x:\s*([\d.eE+-]+).*?y:\s*([\d.eE+-]+)"
                  r".*?width:\s*([\d.eE+-]+).*?height:\s*([\d.eE+-]+)", t, re.S)
    if not m:
        return None
    return tuple(float(g) for g in m.groups())

def main(sheet_name: str, out_json: Path, out_png: Path):
    png = BASE / f"{sheet_name}.png"
    tw, th = png_size(png)
    frames = {}
    i = 0
    while (BASE / f"{sheet_name}_{i}.asset").exists():
        r = rect_of(BASE / f"{sheet_name}_{i}.asset")
        if r:
            x, y, w, h = r
            # round to whole pixels; flip y to top-left origin
            fx, fy = round(x), round(th - (y + h))
            fw, fh = round(w), round(h)
            frames[f"{sheet_name}_{i}"] = {
                "frame": {"x": fx, "y": fy, "w": fw, "h": fh},
                "rotated": False, "trimmed": False,
                "spriteSourceSize": {"x": 0, "y": 0, "w": fw, "h": fh},
                "sourceSize": {"w": fw, "h": fh},
            }
        i += 1
    atlas = {"frames": frames,
             "meta": {"image": out_png.name, "size": {"w": tw, "h": th}, "scale": "1"}}
    out_json.write_text(json.dumps(atlas))
    out_png.write_bytes(png.read_bytes())
    print(f"{sheet_name}: {len(frames)} frames -> {out_json.name} ({tw}x{th})")

if __name__ == "__main__":
    name = sys.argv[1] if len(sys.argv) > 1 else "BlackMale"
    outdir = Path("/Users/you/pndev/client/public/chars")
    outdir.mkdir(parents=True, exist_ok=True)
    main(name, outdir / f"{name}.json", outdir / f"{name}.png")
