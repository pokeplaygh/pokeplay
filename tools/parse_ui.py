#!/usr/bin/env python3
"""Extract original UI window layouts from a Unity scene (World.unity).
Walks the RectTransform hierarchy and reports each node's name, rect (anchored
pos / size / anchors / pivot), text content, and sprite (resolved by GUID).

Usage: python3 parse_ui.py <WindowName> [maxdepth]
"""
import os, re, sys
from pathlib import Path

PROJ = Path("/Users/you/pnrecon/out/UnityProject/ExportedProject")
SCENE = PROJ / "Assets/Scenes/World.unity"

# --- guid -> asset name (scan .meta files once) ------------------------
def build_guid_map():
    m = {}
    for base in ["Assets/Resources", "Assets/Sprite", "Assets/Texture2D"]:
        for meta in (PROJ / base).rglob("*.meta"):
            try:
                t = meta.read_text(errors="ignore")
            except Exception:
                continue
            g = re.search(r"guid:\s*([0-9a-f]{32})", t)
            if g:
                m[g.group(1)] = meta.name[:-5]  # strip .meta -> filename
    return m

# --- parse scene docs --------------------------------------------------
def num(s):
    try: return round(float(s), 1)
    except: return s

def parse_scene():
    text = SCENE.read_text(errors="ignore")
    docs = re.split(r"^--- !u!(\d+) &(\d+).*$", text, flags=re.M)
    # docs = ['', cls, fid, body, cls, fid, body, ...]
    gos, rts, comps = {}, {}, {}
    for i in range(1, len(docs), 3):
        cls, fid, body = docs[i], int(docs[i + 1]), docs[i + 2]
        if cls == "1":  # GameObject
            name = re.search(r"m_Name:\s*(.*)", body)
            compfids = [int(x) for x in re.findall(r"component: \{fileID: (\d+)\}", body)]
            gos[fid] = {"name": (name.group(1).strip() if name else ""), "comps": compfids}
        elif cls == "224":  # RectTransform
            go = re.search(r"m_GameObject: \{fileID: (\d+)\}", body)
            father = re.search(r"m_Father: \{fileID: (\d+)\}", body)
            children = [int(x) for x in re.findall(r"m_Children:|.*- \{fileID: (\d+)\}", body) if x]
            ap = re.search(r"m_AnchoredPosition: \{x: ([-\d.eE]+), y: ([-\d.eE]+)\}", body)
            sd = re.search(r"m_SizeDelta: \{x: ([-\d.eE]+), y: ([-\d.eE]+)\}", body)
            amin = re.search(r"m_AnchorMin: \{x: ([-\d.eE]+), y: ([-\d.eE]+)\}", body)
            amax = re.search(r"m_AnchorMax: \{x: ([-\d.eE]+), y: ([-\d.eE]+)\}", body)
            piv = re.search(r"m_Pivot: \{x: ([-\d.eE]+), y: ([-\d.eE]+)\}", body)
            rts[fid] = {
                "go": int(go.group(1)) if go else 0,
                "father": int(father.group(1)) if father else 0,
                "children": children,
                "pos": (num(ap.group(1)), num(ap.group(2))) if ap else None,
                "size": (num(sd.group(1)), num(sd.group(2))) if sd else None,
                "amin": (num(amin.group(1)), num(amin.group(2))) if amin else None,
                "amax": (num(amax.group(1)), num(amax.group(2))) if amax else None,
                "piv": (num(piv.group(1)), num(piv.group(2))) if piv else None,
            }
        elif cls == "114":  # MonoBehaviour (Image / TMP text / scripts)
            go = re.search(r"m_GameObject: \{fileID: (\d+)\}", body)
            d = {"go": int(go.group(1)) if go else 0}
            spr = re.search(r"m_Sprite: \{fileID: (-?\d+), guid: ([0-9a-f]{32})", body)
            if spr: d["sprite_guid"] = spr.group(2)
            txt = re.search(r"m_text:\s*(.*)", body)
            if txt: d["text"] = txt.group(1).strip()[:60]
            col = re.search(r"m_(?:Color|fontColor): \{r: ([-\d.]+), g: ([-\d.]+), b: ([-\d.]+), a: ([-\d.]+)\}", body)
            if col: d["color"] = tuple(round(float(c), 2) for c in col.groups())
            fs = re.search(r"m_fontSize:\s*([-\d.]+)", body)
            if fs: d["fontSize"] = num(fs.group(1))
            comps[fid] = d
    return gos, rts, comps

def find_root(gos, name):
    hits = [fid for fid, g in gos.items() if g["name"] == name]
    return hits

def go_rt(go_fid, gos, rts):
    for c in gos.get(go_fid, {}).get("comps", []):
        if c in rts:
            return c
    return None

def dump(go_fid, gos, rts, comps, guidmap, depth, maxdepth, out):
    g = gos.get(go_fid)
    if not g:
        return
    rt_fid = go_rt(go_fid, gos, rts)
    rt = rts.get(rt_fid, {}) if rt_fid else {}
    # gather this GO's image/text from its components
    info = []
    for c in g["comps"]:
        cd = comps.get(c)
        if not cd:
            continue
        if "text" in cd and cd["text"]:
            info.append(f'TEXT="{cd["text"]}"' + (f' fs={cd.get("fontSize")}' if cd.get("fontSize") else ""))
        if "sprite_guid" in cd:
            info.append(f'SPRITE={guidmap.get(cd["sprite_guid"], cd["sprite_guid"][:8])}')
    rectstr = ""
    if rt:
        rectstr = f' pos{rt.get("pos")} size{rt.get("size")} anchor[{rt.get("amin")}-{rt.get("amax")}] piv{rt.get("piv")}'
    out.append("  " * depth + f'• {g["name"]}{rectstr}' + (("  " + " ".join(info)) if info else ""))
    if depth >= maxdepth:
        return
    for ch_rt in rt.get("children", []):
        ch_go = rts.get(ch_rt, {}).get("go")
        if ch_go:
            dump(ch_go, gos, rts, comps, guidmap, depth + 1, maxdepth, out)

if __name__ == "__main__":
    window = sys.argv[1] if len(sys.argv) > 1 else "Menu"
    maxdepth = int(sys.argv[2]) if len(sys.argv) > 2 else 6
    guidmap = build_guid_map()
    gos, rts, comps = parse_scene()
    roots = find_root(gos, window)
    print(f"# '{window}': {len(roots)} root object(s); guidmap={len(guidmap)} sprites")
    out = []
    for r in roots:
        dump(r, gos, rts, comps, guidmap, 0, maxdepth, out)
        out.append("")
    print("\n".join(out))
