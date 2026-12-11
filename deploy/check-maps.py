#!/usr/bin/env python3
"""Do the map images a player's browser asks for actually load? (read-only; GET requests only)

The two-account twin plays the game but never draws a map, so a broken /cdn rule (black map)
passed it. This asks the server for every image chunk of a set of maps, the same addresses the
client builds (WorldScene texUrl: /cdn/Maps//MapTextures/<num>/<layer>_<slot>.png.webp, layer 2
only when the map has texUpper, slot = gy*texCols + gx), plus each map's own JSON.

  python3 deploy/check-maps.py https://staging.pokeplay.fun          fixed set + 25 random maps
  python3 deploy/check-maps.py https://staging.pokeplay.fun --all    every map (slow: thousands)
Exit 0 when everything answers 200, 1 otherwise.
"""
import json, os, random, sys, urllib.request, urllib.error
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'client', 'public', 'maps')
base = (sys.argv[1] if len(sys.argv) > 1 else '').rstrip('/')
if not base.startswith('https://'): sys.exit('usage: check-maps.py https://<host> [--all]')

index = json.load(open(os.path.join(ROOT, 'index.json')))
# Maps every new player sees first, a few from each region, and today's black-map pair.
FIXED = ['Pallet Town', 'Route 1', 'Viridian City', 'Pewter City', 'Mt Moon Main 2', 'Cerulean City',
         'Vermilion City', 'Celadon City', 'Fuchsia City', 'Twinleaf Town', 'Jubilife City',
         'Full Moon Island', 'New Moon Island', 'Nuvema Town', 'Castelia City']
names = [n for n in FIXED if n in index]
# Maps made or re-pictured in the Map Maker are the likeliest to miss images: always check them.
for n in sorted(index):
    if n in names: continue
    p = os.path.join(ROOT, 'map%d.json' % index[n])
    if index[n] >= 10000 or (os.path.exists(p) and '"texVersion"' in open(p, encoding='utf-8-sig').read()):
        names.append(n)
if '--all' in sys.argv: names = sorted(index)
else:
    rest = sorted(set(index) - set(names))
    names += random.sample(rest, min(25, len(rest)))

urls = []
for n in names:
    num = index[n]
    p = os.path.join(ROOT, 'map%d.json' % num)
    if not os.path.exists(p): continue
    m = json.load(open(p, encoding='utf-8-sig'))
    urls.append('%s/maps/map%d.json' % (base, num))
    for layer in ([1, 2] if m.get('texUpper') else [1]):
        for gy in range(m.get('texRows', 0)):
            for gx in range(m.get('texCols', 0)):
                # maps edited in the Map Maker carry texVersion; the game asks for ?v=<it> (cache bust)
                v = ('?v=%d' % m['texVersion']) if m.get('texVersion') else ''
                urls.append('%s/cdn/Maps//MapTextures/%d/%d_%d.png.webp%s' % (base, num, layer, gy * m['texCols'] + gx, v))

# A 200 alone proves nothing: an unknown path falls through to the site's index.html with 200
# (that fall-through is exactly what drew the map black). So the TYPE must match as well.
def get(u):
    want = 'application/json' if u.endswith('.json') else 'image/'
    try:
        with urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'pokeplay-release-check'}), timeout=20) as r:
            r.read(1)
            ct = r.headers.get('Content-Type', '')
            return u, (200 if want in ct else '200 but ' + (ct or 'no type'))
    except urllib.error.HTTPError as e: return u, e.code
    except Exception as e: return u, str(e)[:60]

# Chunks known to be missing from the mirror (found with --all, 2026-12-07). Reported, not failed.
#   1222/2_1  Summer Island 3, one overhead piece: the original's image server never had it either.
# (1276 Mystical Gym and 1461 Underwater Hotspring were filled from the original by
#  deploy/mirror-textures.sh on 2026-12-07.)
KNOWN = ('/MapTextures/1222/2_1.',)

with ThreadPoolExecutor(8) as ex: res = list(ex.map(get, urls))
known = [(u, s) for u, s in res if s == 404 and any(k in u for k in KNOWN)]
bad = [(u, s) for u, s in res if s != 200 and (u, s) not in known]
print('maps: %d  requests: %d  failed: %d  known gaps: %d' % (len(names), len(res), len(bad), len(known)))
for u, s in bad[:15]: print('  ', s, u.replace(base, ''))
sys.exit(1 if bad else 0)
