#!/usr/bin/env python3
"""Export every wearable DECORATIVE as normalized 56-frame spritesheets (same
14x4 grid of 64x80 cells, feet-anchored, as export_layers.py), so the browser
paperdoll can stack equipped decos onto the character at runtime.

Output:
  client/public/chars/decos/<id>.png      front sheet  (id = item id from items.json)
  client/public/chars/decos/<id>_b.png     behind sheet (only if the deco has one)
  client/public/chars/decos/decos.json     manifest: [{id,name,slot,dyable,behind}]
"""
import json, re, struct
from pathlib import Path
from PIL import Image

DECO = Path("/Users/you/pnrecon/out/UnityProject/ExportedProject/Assets/Resources/characters/decos")
ITEMS = Path("/Users/you/pndev/client/public/data/items.json")
OUT = Path("/Users/you/pndev/client/public/chars/decos")

COLS, ROWS, FRAMES = 14, 4, 56
CELL_W, CELL_H = 64, 80
ANCHOR_X, ANCHOR_Y = 32, 74  # feet anchor inside each cell (matches base layers)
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


BASE = Path("/Users/you/pnrecon/out/UnityProject/ExportedProject/Assets/Resources/characters/base")


def export_sheet(src_dir: Path, src_name: str, out_path: Path) -> bool:
    """Normalize one variant (src.png + src_<i>.asset in src_dir) into out_path."""
    sheet_path = src_dir / f"{src_name}.png"
    if not sheet_path.exists():
        return False
    sheet = Image.open(sheet_path).convert("RGBA")
    texH = png_h(sheet_path)
    out = Image.new("RGBA", (COLS * CELL_W, ROWS * CELL_H), (0, 0, 0, 0))
    placed = 0
    for i in range(FRAMES):
        asset = src_dir / f"{src_name}_{i}.asset"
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
        return False
    out.save(out_path)
    return True


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    items = json.loads(ITEMS.read_text())
    decos = [i for i in items if i.get("type") == "Decorative" and i.get("slot")]
    manifest, ok, miss, onesies = [], 0, [], 0
    for it in decos:
        name, did = it["name"], it["id"]
        # 1) normal deco: <name>.png (+ _Behind) in characters/decos
        if export_sheet(DECO, name, OUT / f"{did}.png"):
            has_behind = export_sheet(DECO, f"{name}_Behind", OUT / f"{did}_b.png")
            manifest.append({"id": did, "name": name, "slot": it["slot"], "dyable": bool(it.get("dyable")), "behind": has_behind})
            ok += 1
            continue
        # 1b) GENDERED deco in characters/decos (e.g. gendered costumes named
        #     "Male <name>.png" / "Female <name>.png", 56 frames).
        if (DECO / f"Male {name}.png").exists() or (DECO / f"Female {name}.png").exists():
            m = export_sheet(DECO, f"Male {name}", OUT / f"{did}_m.png")
            f = export_sheet(DECO, f"Female {name}", OUT / f"{did}_f.png")
            if m and not f: export_sheet(DECO, f"Male {name}", OUT / f"{did}_f.png")
            if f and not m: export_sheet(DECO, f"Female {name}", OUT / f"{did}_m.png")
            mb = export_sheet(DECO, f"Male {name}_Behind", OUT / f"{did}_mb.png")
            fb = export_sheet(DECO, f"Female {name}_Behind", OUT / f"{did}_fb.png")
            manifest.append({"id": did, "name": name, "slot": it["slot"], "dyable": bool(it.get("dyable")),
                             "behind": bool(mb or fb), "gendered": True})
            ok += 1
            continue
        # 2) onesie / full-body garment in characters/base. Either GENDERED
        #    ("<Gender> <name>_Pants.png") or PLAIN ("<name>_Pants.png"). Both
        #    fully replace the base look (like a costume).
        if (BASE / f"Male {name}_Pants.png").exists() or (BASE / f"Female {name}_Pants.png").exists():
            m = export_sheet(BASE, f"Male {name}_Pants", OUT / f"{did}_m.png")
            f = export_sheet(BASE, f"Female {name}_Pants", OUT / f"{did}_f.png")
            if m and not f: export_sheet(BASE, f"Male {name}_Pants", OUT / f"{did}_f.png")   # female falls back to male art
            if f and not m: export_sheet(BASE, f"Female {name}_Pants", OUT / f"{did}_m.png")
            mb = export_sheet(BASE, f"Male {name}_Pants_Behind", OUT / f"{did}_mb.png")
            fb = export_sheet(BASE, f"Female {name}_Pants_Behind", OUT / f"{did}_fb.png")
            manifest.append({"id": did, "name": name, "slot": it["slot"], "dyable": bool(it.get("dyable")),
                             "behind": bool(mb or fb), "gendered": True, "fullBody": True})
            ok += 1; onesies += 1
            continue
        if (BASE / f"{name}_Pants.png").exists():
            export_sheet(BASE, f"{name}_Pants", OUT / f"{did}.png")
            has_behind = export_sheet(BASE, f"{name}_Pants_Behind", OUT / f"{did}_b.png")
            manifest.append({"id": did, "name": name, "slot": it["slot"], "dyable": bool(it.get("dyable")),
                             "behind": has_behind, "fullBody": True})
            ok += 1; onesies += 1
            continue
        miss.append(name)
    manifest.sort(key=lambda d: (d["slot"], d["name"]))
    (OUT / "decos.json").write_text(json.dumps(manifest, separators=(",", ":")))
    print(f"exported {ok}/{len(decos)} decos ({sum(1 for d in manifest if d['behind'])} with behind, {onesies} gendered onesies) -> {OUT}")
    print(f"no sheet for {len(miss)}: {', '.join(miss[:10])}{' …' if len(miss) > 10 else ''}")
    print("wrote decos.json")


if __name__ == "__main__":
    main()
