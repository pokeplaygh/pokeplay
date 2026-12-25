#!/usr/bin/env python3
"""Export ridable mounts. Each mount has ONE sheet "<name>.png" plus per-frame
.asset rects for two layers: "<name>_<i>.asset" (the BEHIND part, drawn under the
rider) and "<name>_Front_<i>.asset" (the FRONT part, drawn over the rider, so the
player sits INSIDE the mount). 12 frames each. We normalize into pivot-aligned
128x128 cells.

Output:
  client/public/chars/mounts/<id>.png     6x4 grid: base 0-11 (rows 0-1), front 0-11 (rows 2-3)
  client/public/chars/mounts/mounts.json  [{id,name,surf,base:[frames],front:[frames]}]
"""
import json, re, struct, os
from pathlib import Path
from PIL import Image

M = Path(os.path.expanduser("~") + "/pnrecon/out/UnityProject/ExportedProject/Assets/Resources/mounts")
ITEMS = Path("/Users/you/pndev/client/public/data/items.json")
OUT = Path("/Users/you/pndev/client/public/chars/mounts")

# FEET-ALIGNED placement: place() positions each frame by its pivot horizontally,
# then bottom_align() re-anchors every frame so the mount's FEET (lowest pixel) sit on
# FEET_ROW — the same ground line the rider's feet sit on. The mount body rises around
# the rider, the front layer occludes the rider's legs (rider sits ON the mount), just
# like the original. Big cell so even tall mounts never clip (max content height ~164).
CELL_W = 200                     # pivot-X anchored at x=100 (>= max side extent 96)
CELL_H = 208                     # FEET_ROW=192 → 192px of body room above, 16 below
COLS = 6                         # 12 frames per layer -> 6 cols x 2 rows
ANCHOR_X, ANCHOR_Y = 100, 150    # x = horizontal pivot; y = initial (overridden by feet-align)
FEET_ROW = 192                   # every mount's feet bottom-align to this row (= rider feet line)
# Render origin for pivot-mode (single-layer surf) mounts. Calibrated against the
# original Gracidea/Avalugg references so the rider sits ON/IN the mount, not sunk
# into it (the mount pivot row 150 sits ~25px below the rider's Paperdoll origin).
PIVOT_OY = 0.58
# 56-frame chargrid mounts WITH a front layer (Lapras, Crawdaunt, Swanna) carry a
# UNIFORM pivot (0.5, 0.2) that does NOT encode each one's seat position, so a single
# origin can't fit all of them — they need a hand-tuned per-mount origin (native scale).
PIVOT_OY_CHARGRID = 0.62  # default for this sub-group
CHARGRID_OY = {
    "Lapras Mount": 0.68, "Shiny Lapras Mount": 0.68,
    "Swanna Mount": 0.68, "Shiny Swanna Mount": 0.68,
    "Crawdaunt Mount": 0.68, "Shiny Crawdaunt Mount": 0.68,  # perfect — do not change
}
# Explicit per-mount origin overrides — for broken mounts that SHARE a signature with a
# working one (so can't be caught by signature). E.g. the raft mounts in Manaphy's
# D=BF U=B L=BF R=BF category: fix these, leave Manaphy (not listed) feet-aligned.
MOUNT_OY = {
    "Summer Entei Mount": 0.62, "Shiny Summer Entei Mount": 0.62,
    "Surfer Mew Mount": 0.62, "Shiny Surfer Mew Mount": 0.62,
    "Halloween Surfer Mega Sableye Mount": 0.62, "Shiny Halloween Surfer Mega Sableye Mount": 0.62,
    # Pulled out of the shared single-layer 0.58 group to Crawdaunt's 0.68 (user request).
    "Tirtouga Mount": 0.68, "Shiny Tirtouga Mount": 0.68,
    "Sharpedo Mount": 0.68, "Shiny Sharpedo Mount": 0.68,
    "Spheal Mount": 0.68, "Shiny Spheal Mount": 0.68,
    "Wailmer Mount": 0.68, "Shiny Wailmer Mount": 0.68,
    "Shellder Mount": 0.68, "Shiny Shellder Mount": 0.68,
}
# LAND mounts (type "Mount", not SurfMount) are also placed by their baked pivot
# (the artist encoded the seat as a negative pivot_y), NOT feet-aligned. Unlike surf
# they share ONE origin per direction-SIGNATURE — calibrated against original-game
# references. Keyed by the per-direction base/front signature (see land_sig()).
LAND_SIG_OY = {
    # Charizard's group (Charizard, Altaria, Aurorus, Cerberus … 63 mounts): rider
    # sits ON the body, head/torso above. 🔒 DONE/frozen — see land-charizard-category.
    "D=F U=BF L=BF R=BF": 0.595,
    # Arceus's group (Arceus, Articuno, Camel, Chansey … 63 mounts). 🔒 DONE/frozen.
    "D=BF U=BF L=BF R=BF": 0.585,
    # Alakazam's group (Alakazam, Alolan Muk, Chandelure, Regirock … 53 mounts). 🔒 DONE.
    "D=F U=B L=F R=F": 0.58,
    # Alolan Exeggutor's group (Alolan Exeggutor, Leafeon, Beartic, Cat … 31 mounts). 🔒 DONE.
    "D=F U=BF L=F R=F": 0.58,
    # Aerodactyl's group (Aerodactyl, Suicune, Gardevoir, Celebi … 25 mounts). 🔒 DONE.
    "D=F U=B L=BF R=BF": 0.58,
    # Blastoise's group (Blastoise, Mamoswine, Feraligatr, Torkoal … 23 mounts). 🔒 DONE.
    "D=F U=B L=B R=B": 0.58,
    # Entei/Giratina's group (Entei, Giratina, Latias, Latios, Shuckle … 10 mounts). 🔒 DONE.
    "D=BF U=B L=BF R=BF": 0.58,
    # Arcanine/Raikou's group (Arcanine, Raikou, Bidoof, Mechadoof … 7 mounts). 🔒 DONE.
    "D=BF U=BF L=B R=B": 0.58,
    # Groudon/Heatran's group (Groudon, Heatran + shinies; Vulpix Sledge directional). 🔒 DONE.
    "D=BF U=B L=B R=B": 0.58,
    # Thundurus/Tornadus's group (Thundurus, Tornadus, Skeletal Mega Tyranitar … 5 mounts). 🔒 DONE.
    "D=BF U=BF L=F R=F": 0.58,
    # Alolan Ninetales/Ho-oh's group (Ho-oh, Alolan Ninetales + Shiny — 3 mounts). 🔒 DONE.
    "D=BF U=F L=BF R=BF": 0.58,
    # Remaining small creature categories — batched at 0.58 (the value every creature
    # group landed on); user tests + flags any that need adjustment.
    "D=F U=BF L=B R=B": 0.58,    # Absol/Aggron group (12): Absol, Aggron, Dodrio, Houndour, Solgaleo, Weedle + Shinies
    "D=BF U=F L=B R=B": 0.58,    # Christmas Candy Cane (2)
    "D=F U=F L=BF R=BF": 0.58,   # Joltik (2)
    "D=B U=B L=BF R=BF": 0.58,   # Kyurem (2)
    "D=BF U=B L=F R=F": 0.58,    # Mega Abomasnow (2)
}
# Per-mount LAND overrides for oddballs that share a signature with a calibrated
# group but need their own value (land analog of MOUNT_OY). Keeps pivot-mode.
LAND_OY: dict[str, float] = {
    "Arcanine Mount": 0.6,        # Arcanine group is 0.58; these two sit at 0.60.
    "Shiny Arcanine Mount": 0.6,
    # Shinies whose signature differs from their base — pin to the base's 0.58 so
    # they "work the same" as the (already-good) base mount.
    "Shiny Zygarde Mount": 0.58,
    "Shiny Summer Politoed Mount": 0.58,
    "Shiny Alolan Muk Mount": 0.58,
}

# Per-mount oy override that KEEPS feet-alignment (does NOT switch to pivot-mode) —
# just sets the render origin on the feet-aligned sprite. For vehicles left feet-
# aligned (the bikes group) that the user nudged in the live tuner.
_BIKES = ["Bike", "Bike (Black)", "Bike (Cyan)", "Bike (Green)", "Bike (Orange)",
          "Bike (Pink)", "Bike (Purple)", "Bike (Red)", "Bike (White)", "Bike (Yellow)"]
LAND_FEET_OY: dict[str, float] = {
    "Train Mount": 0.858,
    "Shiny Train Mount": 0.858,
    **{b: 0.903 for b in _BIKES},
}

# Horizontal origin (ox) tuning for LAND mounts — same scheme as oy. Default is
# ORIGIN_X (0.5, centred); set a value to nudge a whole signature or a single
# mount left/right. LAND mounts only — surf never gets an ox (stays centred).
LAND_SIG_OX: dict[str, float] = {}
LAND_OX: dict[str, float] = {b: 0.5 for b in _BIKES}  # bikes centred at 0.5 (override land default 0.51)

NUM = r"([-\d.eE+]+)"

# Output-cell sets per direction (base cells; front layer = same +12).
_DIR_SETS = (("D", (0, 1, 2)), ("U", (3, 4, 5)), ("L", (6, 7, 8)), ("R", (9, 10, 11)))


def land_sig(base_f, front_f):
    """Per-direction signature 'D=.. U=.. L=.. R=..' where each tag is BF/B/F/- by
    whether that direction has a base and/or front cell. Mounts with the same
    signature seat the rider the same way, so one oy calibrates the whole group."""
    parts = []
    for lab, cells in _DIR_SETS:
        hb = any(c in base_f for c in cells)
        hf = any(c in front_f for c in cells)
        parts.append(f"{lab}={'BF' if hb and hf else 'B' if hb else 'F' if hf else '-'}")
    return " ".join(parts)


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


def place(sheet, texH, asset: Path, out: Image.Image, cell_index: int):
    if not asset.exists():
        return False
    m = frame_meta(asset)
    if not m:
        return False
    x, y, w, h, pvx, pvy = m
    left, top = round(x), round(texH - (y + h))
    crop = sheet.crop((left, top, left + round(w), top + round(h)))
    if not crop.getbbox():
        return False
    cx, cy = (cell_index % COLS) * CELL_W, (cell_index // COLS) * CELL_H
    px = cx + ANCHOR_X - round(pvx * w)
    py = cy + ANCHOR_Y - round(h * (1 - pvy))
    out.alpha_composite(crop, (px, py))
    return True


def bottom_align(out: Image.Image):
    """Re-anchor every frame so the mount's FEET (lowest content pixel) sit on a
    common row — fixes the wildly inconsistent per-mount pivots so one render
    offset works for all. Base (cell N) + front (cell 12+N) shift TOGETHER by the
    same delta, preserving their relative alignment."""
    def region(idx):
        cx, cy = (idx % COLS) * CELL_W, (idx // COLS) * CELL_H
        return (cx, cy, cx + CELL_W, cy + CELL_H)
    for n in range(12):
        br, fr = region(n), region(12 + n)
        base, front = out.crop(br), out.crop(fr)
        bb, fb = base.getbbox(), front.getbbox()
        if not bb and not fb:
            continue
        bottom = max((bb[3] if bb else 0), (fb[3] if fb else 0))  # lowest pixel across both layers
        delta = FEET_ROW - bottom
        if delta == 0:
            continue
        out.paste((0, 0, 0, 0), br)
        out.paste((0, 0, 0, 0), fr)
        if bb:
            out.alpha_composite(base.crop(bb), (br[0] + bb[0], br[1] + bb[1] + delta))
        if fb:
            out.alpha_composite(front.crop(fb), (fr[0] + fb[0], fr[1] + fb[1] + delta))


def hcenter(out: Image.Image, base_f, front_f):
    """Horizontally CENTER each direction's content on the cell. For mounts where you
    sit next to the creature (raft mounts: Entei/Mew/Sableye), the left/right frames are
    baked off-centre, so the fixed-centre rider lands beside the seat. Shifting each
    direction's base (and its +12 front) so the base content centres on ANCHOR_X lines
    the rider up with the seat."""
    def region(idx):
        cx, cy = (idx % COLS) * CELL_W, (idx // COLS) * CELL_H
        return (cx, cy, cx + CELL_W, cy + CELL_H)
    for dir_cells in ([0, 1, 2], [3, 4, 5], [6, 7, 8], [9, 10, 11]):
        bc = [c for c in dir_cells if c in base_f]
        if not bc:
            continue
        xs = []
        for c in bc:
            bb = out.crop(region(c)).getbbox()
            if bb:
                xs += [bb[0], bb[2]]
        if not xs:
            continue
        dx = round(ANCHOR_X - (min(xs) + max(xs)) / 2)
        if dx == 0:
            continue
        for c in bc + [c + 12 for c in bc if c in front_f]:
            r = region(c)
            cell = out.crop(r)
            bb = cell.getbbox()
            if not bb:
                continue
            out.paste((0, 0, 0, 0), r)
            out.alpha_composite(cell.crop(bb), (r[0] + bb[0] + dx, r[1] + bb[1]))


# Output grid: cells grouped by direction (3 per dir) — down 0-2, up 3-5, left 6-8,
# right 9-11 (base layer); the FRONT layer is the same cells + 12.
#
# Two SOURCE rigs:
#   LAND12 = 12-frame rig (Absol etc.): same down/up/left/right grouping as the
#            character — src 0-2 down, 3-5 up, 6-8 LEFT, 9-11 RIGHT (both sides are
#            REAL, distinct frames). Identity map straight into the output cells.
#   CHARGRID = 56-frame character grid (surf mounts, bikes, vehicles): rows = the 4
#            directions (down/up/left/right = 0/1/2/3), 14 cols each. The populated
#            COLUMN varies per mount (surf at 12-13, bikes at 6-8…) so we AUTO-DETECT
#            up to 3 non-empty frames per row.
LAND_MAP = [(i, i) for i in range(12)]
DIR_OUT = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [9, 10, 11]]  # row r → output cells


def nonempty(sheet, texH, asset: Path) -> bool:
    if not asset.exists() or sheet is None:
        return False
    m = frame_meta(asset)
    if not m:
        return False
    x, y, w, h, _, _ = m
    left, top = round(x), round(texH - (y + h))
    return sheet.crop((left, top, left + round(w), top + round(h))).getbbox() is not None


def place_p(sheets, prefix, idx, out, cell) -> bool:
    """Place frame `idx` of `prefix` from ITS OWN texture (base frames come from the
    base sheet, front frames from the _Front sheet — they are separate textures)."""
    s = sheets.get(prefix)
    return bool(s) and place(s[0], s[1], M / f"{prefix}_{idx}.asset", out, cell)


def nonempty_p(sheets, prefix, idx) -> bool:
    s = sheets.get(prefix)
    return bool(s) and nonempty(s[0], s[1], M / f"{prefix}_{idx}.asset")


def detect_rows(prefix):
    """Cluster a mount's source frames into directional ROWS by their rect Y (top row
    first). Returns frame indices per row, each row ordered left→right. Lets us map a
    mount with ANY frames-per-direction (e.g. 2 for Manaphy) to the right direction,
    instead of assuming a fixed 3."""
    fr = []
    for i in range(56):
        a = M / f"{prefix}_{i}.asset"
        if not a.exists():
            continue
        m = frame_meta(a)
        if not m:
            continue
        x, y, w, h, _, _ = m
        fr.append((i, x, y, h))
    if not fr:
        return []
    hs = sorted(f[3] for f in fr)
    thr = max(8.0, hs[len(hs) // 2] * 0.5)
    fr.sort(key=lambda f: -f[2])  # top of sheet (highest Unity Y) first
    rows, cur = [], [fr[0]]
    for f in fr[1:]:
        if abs(f[2] - cur[-1][2]) <= thr:
            cur.append(f)
        else:
            rows.append(cur)
            cur = [f]
    rows.append(cur)
    # Robustness: if Y-clustering didn't yield 4 clean rows but the frames divide
    # evenly into 4 directions (e.g. Gyarados 8 = 2/dir whose up-frames have different
    # heights and split), force 4 equal rows by Y order. Prevents the identity-map
    # fallback that scrambles facings.
    if len(rows) != 4 and len(fr) >= 8 and len(fr) % 4 == 0:
        fr_sorted = sorted(fr, key=lambda f: -f[2])  # top of sheet first
        per = len(fr) // 4
        rows = [fr_sorted[i * per:(i + 1) * per] for i in range(4)]
    for r in rows:
        r.sort(key=lambda f: f[1])  # left → right within a row
    return [[f[0] for f in r] for r in rows]


def export_chargrid(sheets, base_prefix, front_prefix, out):
    """56-frame char grid → per direction-row, place up to 3 auto-detected cols.
    Base/front are pulled from their own textures."""
    base_f, front_f = [], []
    layers = [(base_prefix, base_f, 0)] + ([(front_prefix, front_f, 12)] if front_prefix else [])
    for row in range(4):
        for prefix, store, off in layers:
            cols = [row * 14 + col for col in range(14) if nonempty_p(sheets, prefix, row * 14 + col)][:3]
            for k, src in enumerate(cols):
                outc = DIR_OUT[row][k]
                if place_p(sheets, prefix, src, out, off + outc):
                    store.append(outc)
    return base_f, front_f


def export_grid(sheets, base_prefix, front_prefix, out):
    """Land rig. A 12-frame mount keeps the identity map (3 frames/dir). Any OTHER
    count (e.g. Manaphy's 8 = 2/dir) is mapped by detected rows → directions, so the
    facing never scrambles. Front frames come from the front texture, same cell + 12."""
    base_f, front_f = [], []
    rows = detect_rows(base_prefix)
    total = sum(len(r) for r in rows)
    if len(rows) == 4 and total != 12:
        # Irregular frames-per-direction → row-based mapping.
        for r in range(4):
            for k, fi in enumerate(rows[r][:3]):
                outc = DIR_OUT[r][k]
                if place_p(sheets, base_prefix, fi, out, outc):
                    base_f.append(outc)
                if front_prefix and place_p(sheets, front_prefix, fi, out, 12 + outc):
                    front_f.append(outc)
    else:
        for src, outc in LAND_MAP:
            if place_p(sheets, base_prefix, src, out, outc):
                base_f.append(outc)
            if front_prefix and place_p(sheets, front_prefix, src, out, 12 + outc):
                front_f.append(outc)
    return base_f, front_f


T2D = Path(os.path.expanduser("~") + "/pngame/pnassets/Texture2D")


def is_sheet(p: Path) -> bool:
    """A real animation sheet (>=200px wide), not a small inventory icon."""
    return p.exists() and struct.unpack(">II", p.read_bytes()[16:24])[0] >= 200


def has_assets(prefix: str) -> bool:
    return any((M / f"{prefix}_{i}.asset").exists() for i in range(56))


def find_source(name: str):
    """Resolve (base_path, front_path, base_prefix, front_prefix). Base and front are
    SEPARATE textures ("<name>.png" and "<name>_Front.png"); the front layer must be
    cropped from its own sheet. front_prefix/front_path are None for single-layer mounts."""
    main = M / f"{name}.png"
    frontpng = M / f"{name}_Front.png"
    if is_sheet(main):
        fp = f"{name}_Front" if has_assets(f"{name}_Front") else None
        fpath = frontpng if (fp and is_sheet(frontpng)) else None
        return main, fpath, name, fp
    for sheet in (frontpng, T2D / f"{name}.png", T2D / f"{name}_Front.png"):
        if is_sheet(sheet):
            pref = name if has_assets(name) else f"{name}_Front"
            return (sheet, None, pref, None) if has_assets(pref) else (None, None, None, None)
    return None, None, None, None


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    items = json.loads(ITEMS.read_text())
    mounts = [i for i in items if i.get("type") in ("Mount", "SurfMount")]
    manifest, ok, miss = [], 0, []
    for it in mounts:
        name, did = it["name"], it["id"]
        base_path, front_path, base_prefix, front_prefix = find_source(name)
        if not base_path:
            miss.append(name)
            continue
        # Base and front are separate textures — load each so the front layer is
        # cropped from its own sheet.
        sheets = {base_prefix: (Image.open(base_path).convert("RGBA"), png_h(base_path))}
        if front_prefix and front_path:
            sheets[front_prefix] = (Image.open(front_path).convert("RGBA"), png_h(front_path))
        # Detect the rig: 56-frame char grid vs land rig.
        plain_max = max((i for i in range(56) if (M / f"{base_prefix}_{i}.asset").exists()), default=-1)
        out = Image.new("RGBA", (COLS * CELL_W, 4 * CELL_H), (0, 0, 0, 0))
        fn = export_chargrid if plain_max > 11 else export_grid
        base_f, front_f = fn(sheets, base_prefix, front_prefix, out)
        if not base_f and not front_f:
            miss.append(name)
            continue
        # Surf mounts whose body is BEHIND the rider on the side directions (no front
        # layer covering left/right cells 6-11: single-layer mounts like Gracidea, and
        # "down-only-front" mounts like Lapras/Milotic) are placed by their ORIGINAL
        # pivot so the rider sits ON the body. Mounts that DO have a side front layer
        # (Staryu, Jellicent, Manaphy…) keep feet-alignment, untouched.
        is_surf = it["type"] == "SurfMount"
        is_chargrid = plain_max > 11
        # Pivot-mode: surf mounts whose body sits BEHIND the rider so the rider must be
        # placed ON it. Two cases: (1) no side-front layer (single-layer + down-only-front
        # like Lapras); (2) ALL four dirs have BOTH base+front (big mounts you sit IN, e.g.
        # Torterra/Clamperl/Mythical Gracidea). Excludes the feet-aligned working mounts
        # (Staryu/Jellicent base=up-only; Manaphy up=base-only so not all-BF).
        dir_cells = ([0, 1, 2], [3, 4, 5], [6, 7, 8], [9, 10, 11])
        all_bf = all(any(c in base_f for c in dc) and any(c in front_f for c in dc) for dc in dir_cells)
        no_side_front = not any(c in (6, 7, 8, 9, 10, 11) for c in front_f)
        override_oy = MOUNT_OY.get(name)
        # LAND mounts: pivot-mode when their signature (or name) is calibrated; surf
        # is unchanged (land_oy stays None for surf, so the surf branch is byte-identical).
        land_oy = None if is_surf else LAND_OY.get(name, LAND_SIG_OY.get(land_sig(base_f, front_f)))
        pivot_mode = (is_surf and (no_side_front or all_bf or override_oy is not None)) or land_oy is not None
        if not pivot_mode:
            bottom_align(out)  # feet-align so the mount stands on the rider's ground line
        out.save(OUT / f"{did}.png")
        # mirror when there are no real LEFT frames (cells 6-8) → flip RIGHT for left.
        mirror = not any(c in (6, 7, 8) for c in base_f + front_f)
        entry = {"id": did, "name": name, "surf": is_surf,
                 "base": base_f, "front": front_f, "mirror": mirror}
        if pivot_mode:
            # Priority: explicit per-mount override > chargrid-with-front (hand-tuned) >
            # standard pivot origin (trimmed 8-frame + single-layer 56-frame).
            if land_oy is not None:
                entry["oy"] = land_oy
            elif override_oy is not None:
                entry["oy"] = override_oy
            elif is_chargrid and front_f:
                entry["oy"] = CHARGRID_OY.get(name, PIVOT_OY_CHARGRID)
            else:
                entry["oy"] = PIVOT_OY
        elif not is_surf and name in LAND_FEET_OY:
            # Feet-aligned vehicle with a tuned render origin (keeps bottom_align).
            entry["oy"] = LAND_FEET_OY[name]
        # Horizontal nudge (LAND only; surf never gets ox). Independent of pivot_mode.
        land_ox = None if is_surf else LAND_OX.get(name, LAND_SIG_OX.get(land_sig(base_f, front_f)))
        if land_ox is not None:
            entry["ox"] = land_ox
        manifest.append(entry)
        ok += 1
    manifest.sort(key=lambda d: d["name"])
    (OUT / "mounts.json").write_text(json.dumps(manifest, separators=(",", ":")))
    print(f"exported {ok}/{len(mounts)} mounts -> {OUT}")
    print(f"no sheet for {len(miss)}: {', '.join(miss[:10])}{' …' if len(miss) > 10 else ''}")


if __name__ == "__main__":
    main()
