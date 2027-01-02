#!/usr/bin/env python3
"""Export every character-creation paperdoll LAYER as its own normalized
56-frame spritesheet (pivot-aligned, identical 14x4 grid of 64x80 cells as
build_paperdoll.py), so the browser can composite any combination at runtime by
simply stacking cells + tinting.

Output:
  client/public/chars/layers/<key>.png   one sheet per layer
  client/public/chars/layers/manifest.json   categories + options for the UI
"""
import json, re, struct
from pathlib import Path
from PIL import Image

BASE = Path("/Users/you/pnrecon/out/UnityProject/ExportedProject/Assets/Resources/characters/base")
OUT = Path("/Users/you/pndev/client/public/chars/layers")

COLS, ROWS, FRAMES = 14, 4, 56
CELL_W, CELL_H = 64, 80
ANCHOR_X, ANCHOR_Y = 32, 74  # feet anchor inside each cell (top-left origin)

NUM = r"([-\d.eE+]+)"

def png_h(p: Path):
    return struct.unpack(">II", p.read_bytes()[16:24])[1]

def frame_meta(asset: Path):
    t = asset.read_text(errors="ignore")
    r = re.search(rf"m_Rect:.*?x:\s*{NUM}.*?y:\s*{NUM}.*?width:\s*{NUM}.*?height:\s*{NUM}", t, re.S)
    p = re.search(rf"m_Pivot:\s*{{x:\s*{NUM},\s*y:\s*{NUM}}}", t)
    if not r or not p:
        return None
    x, y, w, h = (float(g) for g in r.groups())
    return x, y, w, h, float(p.group(1)), float(p.group(2))

def export_layer(src_name: str, key: str) -> bool:
    """Normalize one layer (src_name.png + src_name_<i>.asset) -> OUT/key.png."""
    sheet_path = BASE / f"{src_name}.png"
    if not sheet_path.exists():
        print(f"  SKIP {src_name}: no png")
        return False
    sheet = Image.open(sheet_path).convert("RGBA")
    texH = png_h(sheet_path)
    out = Image.new("RGBA", (COLS * CELL_W, ROWS * CELL_H), (0, 0, 0, 0))
    placed = 0
    for i in range(FRAMES):
        asset = BASE / f"{src_name}_{i}.asset"
        if not asset.exists():
            continue
        m = frame_meta(asset)
        if not m:
            continue
        x, y, w, h, pvx, pvy = m
        left, top = round(x), round(texH - (y + h))
        crop = sheet.crop((left, top, left + round(w), top + round(h)))
        cx, cy = (i % COLS) * CELL_W, (i // COLS) * CELL_H
        px = cx + ANCHOR_X - round(pvx * w)
        py = cy + ANCHOR_Y - round(h * (1 - pvy))
        out.alpha_composite(crop, (px, py))
        placed += 1
    if not placed:
        print(f"  SKIP {src_name}: no frames")
        return False
    out.save(OUT / f"{key}.png")
    return True

# ---- layer catalog -------------------------------------------------------
SKIN_TONES = ["White", "Black", "Brown", "Pale", "Tan", "Yellow"]
MALE_HAIR = list(range(1, 19))                      # 1..18
FEMALE_HAIR = list(range(1, 19)) + list(range(20, 27))  # 1..18, 20..26 (19 absent)
EYES = [1, 2, 3, 4, 5, 6, 7]
EYES_WITH_COLOR = [1, 2, 3, 5, 6, 7]                # Both4 has no _Color mask
FACES = ["Goatee1", "Goatee2", "Blush"]
MALE_SHIRTS = ["Male1_Shirt", "Male2_Shirt", "Male3_Shirt", ("Male Trainer_Shirt", "MaleTrainer_Shirt")]
FEMALE_SHIRTS = ["Female1_Shirt", "Female2_Shirt", "Female3_Shirt", ("Female Trainer_Shirt", "FemaleTrainer_Shirt")]
MALE_PANTS = ["Male1_Pants", "Male2_Pants", "Male3_Pants", ("Male Trainer_Pants", "MaleTrainer_Pants")]
FEMALE_PANTS = ["Female1_Pants", "Female2_Pants", "Female3_Pants", "Female4_Pants", ("Female Trainer_Pants", "FemaleTrainer_Pants")]

def norm(entry):
    """entry is either 'Name' (src==key) or ('Src Name','key')."""
    return entry if isinstance(entry, tuple) else (entry, entry)

def main():
    OUT.mkdir(parents=True, exist_ok=True)
    ok = 0
    jobs = []
    for t in SKIN_TONES:
        for g in ("Male", "Female"):
            jobs.append((f"{t}{g}", f"{t}{g}"))
    for n in MALE_HAIR: jobs.append((f"Male{n}_Hair", f"Male{n}_Hair"))
    for n in FEMALE_HAIR: jobs.append((f"Female{n}_Hair", f"Female{n}_Hair"))
    for n in EYES:
        jobs.append((f"Both{n}", f"Both{n}"))
    for n in EYES_WITH_COLOR:
        jobs.append((f"Both{n}_Color", f"Both{n}_Color"))
    for f in FACES: jobs.append((f, f))
    for e in MALE_SHIRTS + FEMALE_SHIRTS + MALE_PANTS + FEMALE_PANTS:
        jobs.append(norm(e))

    for src, key in jobs:
        if export_layer(src, key):
            ok += 1
    print(f"exported {ok}/{len(jobs)} layers -> {OUT}")

    # manifest for the UI (data-driven option lists)
    manifest = {
        "cell": {"w": CELL_W, "h": CELL_H, "cols": COLS, "rows": ROWS, "frames": FRAMES},
        "skinTones": SKIN_TONES,
        "hair": {"Male": MALE_HAIR, "Female": FEMALE_HAIR},
        "eyes": EYES,
        "eyesWithColor": EYES_WITH_COLOR,
        "faces": FACES,
        "shirts": {"Male": [norm(e)[1] for e in MALE_SHIRTS], "Female": [norm(e)[1] for e in FEMALE_SHIRTS]},
        "pants": {"Male": [norm(e)[1] for e in MALE_PANTS], "Female": [norm(e)[1] for e in FEMALE_PANTS]},
    }
    (OUT / "manifest.json").write_text(json.dumps(manifest, indent=0))
    print("wrote manifest.json")

if __name__ == "__main__":
    main()
