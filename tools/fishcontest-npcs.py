#!/usr/bin/env python3
"""Put the Fishing Contest's Fisherman in every Pokémon Center (customFunction npcFishContest).

Map files are not in git (they are regenerable from the original data), so if the maps are ever
regenerated the Fisherman is gone: run this again from the repo's top folder. It changes nothing in
a Center that already has him, and leaves every other part of a map as it was.
    python3 tools/fishcontest-npcs.py
"""
import glob, json, re

BIG = [(13, 14), (25, 14), (12, 15), (26, 15), (14, 16), (24, 16)]   # the 42x28 Centers' lobby
SMALL = [(6, 9), (8, 9), (5, 10), (12, 9), (7, 11)]                  # the 21x20 ones
added = have = 0
problems = []
for f in sorted(glob.glob("client/public/maps/map*.json")):
    txt = open(f, encoding="utf-8", newline="").read()
    m = json.loads(txt)
    if not re.search(r"pok[eé]mon ?cent|pok[eé] ?cent", m.get("name", ""), re.I):
        continue
    if any(n.get("customFunction") == "npcFishContest" for n in m["npcs"]):
        have += 1
        continue
    g, w, h = m["collision1"], m["width"], m["height"]
    free = lambda x, y: 0 <= y < h and 0 <= x < w and g[y][x] == 0
    busy = [(n["x"], n["y"]) for n in m["npcs"]] + [(e["x"], e["y"]) for e in m["exits"]] + [(p["x"], p["y"]) for p in m.get("pcs", [])]
    spot = next(((x, y) for x, y in (BIG if w == 42 else SMALL)
                 if all(free(x + dx, y + dy) for dx in (-1, 0, 1) for dy in (-1, 0, 1))      # open floor all round: he blocks nobody
                 and not any(max(abs(bx - x), abs(by - y)) <= 2 for bx, by in busy)), None)
    if not spot:
        problems.append(f"{m['name']}: no free spot")
        continue
    m["npcs"].append({
        "x": spot[0], "y": spot[1], "direction": "down", "npcType": "Fisherman", "isTrainer": False, "name": "Fisherman",
        "dialogue": ["I run the Fishing Contest at Angler's Lake."], "number": max([n.get("number", 0) for n in m["npcs"]] + [-1]) + 1,
        "isGymLeader": False, "defeatDialogue": None, "questId": -1, "customFunction": "npcFishContest", "conditions": [],
    })
    pretty = txt.lstrip().startswith("{\r\n") or txt.lstrip().startswith("{\n")
    out = json.dumps(m, indent=2, ensure_ascii=False).replace("\n", "\r\n") if pretty else json.dumps(m)
    open(f, "w", encoding="utf-8", newline="").write(out)
    added += 1
print(f"Fisherman: added to {added} Pokémon Center(s), already in {have}." + ("".join("\n  ⚠ " + p for p in problems)))
