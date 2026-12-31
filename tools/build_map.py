#!/usr/bin/env python3
"""Builds src/data/map.json, the map the page draws, from the files in tools/input/.

    python3 tools/build_map.py                 rebuild src/data/map.json (then run: node build.mjs)
    python3 tools/build_map.py IN_DIR OUT      other input folder / output file

Inputs (gzip-compressed JSON):
  building_order.json.gz  the building list of the first Dubai build. Its ORDER MATTERS: a saved listing points at a
                          building by its position in this list, so these stay first and in place when the data is
                          refreshed. For a different town delete it: the next run starts a new list.
  osm_buildings.json.gz   every building outline and tower section     (queries/osm_buildings.overpassql)
  osm_places.json.gz      named places, the metro, land use, water     (queries/osm_places.overpassql)
  osm_roads.json.gz       roads, parks, pools, car parks, trees        (queries/osm_roads.overpassql)
  osm_water.json.gz       the coastline and the lakes around town      (queries/osm_water.overpassql)
The four osm_* files are answers of the Overpass API (https://overpass-api.de/api/interpreter) to the queries in
tools/queries/. To refresh the map data, post a query, gzip the answer over the file here and run this script.
Data (c) OpenStreetMap contributors, ODbL.

Coordinates are stored as delta-encoded decimetre integers in a local metric frame (x east, z south) centred on
LON0/LAT0, the foot of the Burj Khalifa.
"""
import json, math, collections, sys, re, os, gzip

HERE = os.path.dirname(os.path.abspath(__file__))
IN = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, 'input')
OUT = sys.argv[2] if len(sys.argv) > 2 else os.path.join(HERE, '..', 'src', 'data', 'map.json')
def load(name):
    with gzip.open(os.path.join(IN, name + '.json.gz'), 'rt', encoding='utf-8') as f: return json.load(f)

LAT0 = 25.19715; LON0 = 55.27440
KX = 111320 * math.cos(math.radians(LAT0)); KY = 110574
def P(lon, lat): return ((lon - LON0) * KX, -(lat - LAT0) * KY)

BBOX = (55.2370, 25.1785, 55.3030, 25.2380)      # lon0, lat0, lon1, lat1
X0, Z1 = P(BBOX[0], BBOX[1]); X1, Z0 = P(BBOX[2], BBOX[3])
RECT = (X0 - 60, Z0 - 60, X1 + 60, Z1 + 60)        # clip rectangle for roads / areas
print('extent m', round(X0), round(Z0), round(X1), round(Z1))

names = []; name_ix = {}
def nm(s):
    if not s: return -1
    s = re.sub(r'\s+', ' ', s).strip()
    if not s: return -1
    if s not in name_ix:
        name_ix[s] = len(names); names.append(s)
    return name_ix[s]

SMALL = {'of', 'and', 'the', 'by', 'in', 'at', 'for', 'to'}
UPPER = {'DIFC', 'ICD', 'BLVD', 'JW', 'HSBC', 'ENBD', 'NBD', 'ADCB', 'KFC', 'DAMAC', 'SLS', 'DXB', 'ENOC', 'EPPCO', 'ADNOC', 'MBK', 'AHS', 'UAE', 'RP', 'RTA', 'UP', 'II', 'III', 'IV'}
def nice(s):
    """Tidy up names typed in ALL CAPS or all lower case."""
    s = re.sub(r'\s+', ' ', s or '').strip()
    if not s: return s
    shout = s.isupper() and len(s) > 5; out = []
    for i, w in enumerate(s.split(' ')):
        if shout: w = w if w in UPPER else w.lower()
        if not (i and w.lower() in SMALL): w = w[:1].upper() + w[1:]
        out.append(w if w.upper() not in UPPER else w.upper())
    return ' '.join(out)
# misspelt or awkward names in the map data (in lower case) and how they should read on the site
FIX = {k.lower(): v for k, v in {
    'mediclinic al bahr': 'Mediclinic Al Bahr', 'Jumeira 2 Archaelogical Site': 'Jumeirah 2 Archaeological Site', 'Museum Of The Future': 'Museum of the Future', 'The Dubai Mall': 'Dubai Mall',
    'max': 'Max', 'Trade Centre': '', 'Burj Khalifa Lake': 'Burj Lake', 'Zaabel palace': 'Zabeel Palace', "Za'abeel 2": 'Zabeel 2', 'Jumeira Road': 'Jumeirah Road', 'Jumeira St': 'Jumeirah Road', 'Jumeira Street': 'Jumeirah Road',
    'Sheikh Mohammed bin Rashid Blvd': 'Sheikh Mohammed bin Rashid Boulevard', 'Ubora Towers': 'Ubora Towers', 'Burj Khalifa / Dubai Mall': 'Burj Khalifa / Dubai Mall',
}.items()}
# words that say what something is but not which one: no label for these
GENERIC = set('mosque masjid clinic hospital school bank building house shop hotel park pond office garden parking playground pool gym villa tower restaurant cafe pharmacy supermarket grocery laundry salon'.split())
def tagname(t):
    s = t.get('name:en') or t.get('int_name') or t.get('name') or ''
    s = re.sub(r'[\u0600-\u06ff\u0750-\u077f]+', ' ', s)         # names given in both scripts: keep the Latin part
    s = nice(re.sub(r'^[\s\-|/,()]+|[\s\-|/,(]+$', '', re.sub(r'\s+', ' ', s))); s = s.replace('\u2019', "'").replace('\u2013', '-')
    s = re.sub(r'\s*\((north|south|east|west|upper level|lower level)(bound)?\)$', '', s, flags=re.I)      # which carriageway: of no use on a label
    s = FIX.get(s.lower(), s)
    return '' if len(s) < 2 or s.lower() in GENERIC or not all(ord(c) < 384 for c in s) else s

def enc(pts):
    out = []; px = pz = 0
    for x, z in pts:
        ix = round(x * 10); iz = round(z * 10)
        out.append(ix - px); out.append(iz - pz); px = ix; pz = iz
    return out

def area2(pts):
    a = 0
    for i in range(len(pts)):
        p = pts[i]; q = pts[(i + 1) % len(pts)]; a += p[0] * q[1] - q[0] * p[1]
    return a
def area(pts): return abs(area2(pts)) / 2
def cen(pts): return (sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts))
def pip(x, z, pts):
    c = False; j = len(pts) - 1
    for i in range(len(pts)):
        a = pts[i]; b = pts[j]
        if (a[1] > z) != (b[1] > z) and x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]: c = not c
        j = i
    return c
def clean_ring(pts, tol=0.05):
    """drop the closing duplicate, repeated points and collinear points"""
    if len(pts) > 1 and abs(pts[0][0] - pts[-1][0]) < 1e-6 and abs(pts[0][1] - pts[-1][1]) < 1e-6: pts = pts[:-1]
    out = []
    for p in pts:
        if not out or math.hypot(p[0] - out[-1][0], p[1] - out[-1][1]) > 0.05: out.append(p)
    if len(out) > 1 and math.hypot(out[0][0] - out[-1][0], out[0][1] - out[-1][1]) <= 0.05: out.pop()
    ch = True
    while ch and len(out) > 3:
        ch = False
        for i in range(len(out)):
            a = out[i - 1]; b = out[i]; c = out[(i + 1) % len(out)]
            dx = c[0] - a[0]; dz = c[1] - a[1]; L = math.hypot(dx, dz)
            if L < 1e-6: continue
            d = abs((b[0] - a[0]) * dz - (b[1] - a[1]) * dx) / L
            if d < tol:
                out.pop(i); ch = True; break
    return out
def geom(e): return [P(p['lon'], p['lat']) for p in (e.get('geometry') or [])]

# ---------------------------------------------------------------- clipping helpers
def clip_line(pts, r):
    """clip a polyline to rect r -> list of polylines (Liang-Barsky per segment)"""
    x0, z0, x1, z1 = r; out = []; cur = []
    def inside(p): return x0 <= p[0] <= x1 and z0 <= p[1] <= z1
    for i in range(len(pts) - 1):
        a = pts[i]; b = pts[i + 1]
        dx = b[0] - a[0]; dz = b[1] - a[1]; t0 = 0.0; t1 = 1.0; ok = True
        for p_, q_ in ((-dx, a[0] - x0), (dx, x1 - a[0]), (-dz, a[1] - z0), (dz, z1 - a[1])):
            if p_ == 0:
                if q_ < 0: ok = False; break
            else:
                t = q_ / p_
                if p_ < 0:
                    if t > t1: ok = False; break
                    if t > t0: t0 = t
                else:
                    if t < t0: ok = False; break
                    if t < t1: t1 = t
        if not ok:
            if len(cur) > 1: out.append(cur)
            cur = []; continue
        pa = (a[0] + dx * t0, a[1] + dz * t0); pb = (a[0] + dx * t1, a[1] + dz * t1)
        if t0 > 0 or not cur:
            if len(cur) > 1: out.append(cur)
            cur = [pa]
        cur.append(pb)
        if t1 < 1:
            if len(cur) > 1: out.append(cur)
            cur = []
    if len(cur) > 1: out.append(cur)
    return out
def clip_poly(pts, r):
    """Sutherland-Hodgman against a rectangle"""
    x0, z0, x1, z1 = r
    def clip(pts, f, inter):
        out = []
        for i in range(len(pts)):
            a = pts[i]; b = pts[(i + 1) % len(pts)]; ia = f(a); ib = f(b)
            if ia and ib: out.append(b)
            elif ia and not ib: out.append(inter(a, b))
            elif not ia and ib: out.append(inter(a, b)); out.append(b)
        return out
    def ix(x):
        return lambda a, b: (x, a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]))
    def iz(z):
        return lambda a, b: (a[0] + (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]), z)
    for f, inter in ((lambda p: p[0] >= x0, ix(x0)), (lambda p: p[0] <= x1, ix(x1)), (lambda p: p[1] >= z0, iz(z0)), (lambda p: p[1] <= z1, iz(z1))):
        if len(pts) < 3: return []
        pts = clip(pts, f, inter)
    return pts
def join_rings(ways):
    """join open member ways into closed rings"""
    segs = [list(w) for w in ways if len(w) >= 2]; rings = []
    key = lambda p: (round(p[0], 2), round(p[1], 2))
    while segs:
        cur = segs.pop(0)
        while key(cur[0]) != key(cur[-1]):
            hit = False
            for i, s in enumerate(segs):
                if key(s[0]) == key(cur[-1]): cur += s[1:]; segs.pop(i); hit = True; break
                if key(s[-1]) == key(cur[-1]): cur += s[::-1][1:]; segs.pop(i); hit = True; break
            if not hit: break
        if key(cur[0]) == key(cur[-1]) and len(cur) >= 4: rings.append(cur[:-1])
    return rings

# ================================================================ buildings
def num(v):
    m = re.match(r'\s*(-?[\d.]+)', str(v if v is not None else ''))
    try: return float(m.group(1)) if m else 0.0
    except ValueError: return 0.0
def btype(t):
    b = t.get('building', t.get('building:part', 'yes')); am = t.get('amenity'); sh = t.get('shop'); to = t.get('tourism'); of = t.get('office')
    if b in ('mosque', 'church', 'temple', 'cathedral', 'chapel', 'shrine') or am == 'place_of_worship': return 7
    if b == 'train_station': return 8
    if b == 'hospital' or am in ('hospital', 'clinic', 'doctors'): return 5
    if b in ('school', 'university', 'college', 'kindergarten') or am in ('school', 'college', 'university', 'kindergarten'): return 4
    if b == 'hotel' or to in ('hotel', 'hostel', 'guest_house', 'apartment'): return 3
    if b in ('apartments', 'dormitory', 'residential'): return 2
    if b in ('commercial', 'retail', 'office', 'supermarket', 'kiosk', 'industrial', 'warehouse', 'tower') or sh or of or am in ('bank', 'restaurant', 'cafe', 'cinema', 'fast_food', 'marketplace', 'food_court', 'fuel'): return 1
    if b in ('public', 'government', 'civic') or am in ('townhall', 'courthouse', 'police', 'post_office', 'library', 'theatre', 'arts_centre'): return 6
    if b in ('roof', 'shed', 'toilets', 'garage', 'garages', 'hut', 'carport', 'service', 'tent', 'guardhouse', 'canopy'): return 9
    if b in ('construction', 'ruins'): return 10
    return 0
def tall(t):
    """height in metres and number of floors as far as the map knows them (0 = unknown)"""
    h = num(t.get('height')); lv = num(t.get('building:levels'))
    if h > 900 or h < 0: h = 0
    return h, int(max(0, min(200, round(lv))))

fresh = load('osm_buildings')['elements']; items = {}         # key -> dict(pts, holes, h, lv, ty, name, y0, part)
def put(key, t, ring, holes):
    ring = clean_ring(ring)
    if len(ring) < 3 or not 3 <= area(ring) <= 600000: return
    if area(ring) > 60000: print('  very large:', key, tagname(t), round(area(ring)), 'm2', {k: v for k, v in t.items() if k in ('building', 'height', 'building:levels', 'layer')})
    if t.get('location') == 'underground' or str(t.get('layer', '0')).startswith('-') and 'building:part' not in t: return
    c = cen(ring)
    if not (RECT[0] < c[0] < RECT[2] and RECT[1] < c[1] < RECT[3]): return
    h, lv = tall(t); y0 = num(t.get('min_height')) or num(t.get('building:min_level')) * 3.8
    if y0 and h and h <= y0: return
    items[key] = dict(pts=ring, holes=[q for q in (clean_ring(q) for q in holes) if len(q) >= 3 and area(q) > 2], h=h, lv=lv, ty=btype(t), name=tagname(t), y0=y0, part='building' not in t, c=c, a=area(ring))
for e in fresh:
    t = e.get('tags', {})
    if e['type'] == 'way':
        g = geom(e)
        if len(g) >= 4: put('w%d' % e['id'], t, g, [])
    elif e['type'] == 'relation' and t.get('type') != 'building':
        side = lambda role: join_rings([[P(p['lon'], p['lat']) for p in m['geometry']] for m in e.get('members', []) if m.get('role') == role and m.get('geometry')])
        inner = side('inner')
        for k, o in enumerate(side('outer')): put('r%d_%d' % (e['id'], k), t, o, [q for q in inner if pip(q[0][0], q[0][1], o)])
print('outlines', sum(not b['part'] for b in items.values()), 'sections', sum(b['part'] for b in items.values()))
# Towers are often mapped in sections with their own heights. A section belongs to the outline around it; where the sections
# cover the whole outline they replace it, otherwise the outline is the podium they stand on.
grid = collections.defaultdict(list)
def cells(r):
    xs = [p[0] for p in r]; zs = [p[1] for p in r]
    return [(i, j) for i in range(int(min(xs) // 40), int(max(xs) // 40) + 1) for j in range(int(min(zs) // 40), int(max(zs) // 40) + 1)]
for k, b in items.items():
    if not b['part']:
        for c in cells(b['pts']): grid[c].append(k)
kids = collections.defaultdict(list); group = {}
for k, b in items.items():
    if not b['part']: continue
    x, z = b['c']; best = None
    for o in grid.get((int(x // 40), int(z // 40)), []):
        q = items[o]
        if q['a'] >= b['a'] * 0.9 and pip(x, z, q['pts']) and (best is None or q['a'] < items[best]['a']): best = o
    if best: kids[best].append(k)
hidden = set()
for o, ks in kids.items():
    p = items[o]; ground = [k for k in ks if items[k]['y0'] < 1]
    for k in ks:
        q = items[k]; q['g'] = p['g'] = group.setdefault(o, len(group) + 1)      # all sections of one tower share a number, so they get the same facade
        if not q['name']: q['name'] = p['name']
        if q['ty'] in (0, 9): q['ty'] = p['ty'] if p['ty'] != 9 else 1
        if not q['h'] and not q['lv']: q['h'], q['lv'] = p['h'], p['lv']
    if sum(items[k]['a'] for k in ground) > 0.86 * p['a']: hidden.add(o)
    else:
        top = max(items[k]['h'] or items[k]['lv'] * 3.8 for k in ks)
        if not p['h'] and not p['lv']: p['h'] = min(16.0, top * 0.4)
for k in hidden: del items[k]
# the same thing drawn twice (an outline and a copy, or a section exactly like its outline)
seen = {}; dup = []
for k in sorted(items, key=lambda k: (items[k]['part'], -(items[k]['h'] or items[k]['lv'] * 3.6))):
    b = items[k]; q = (round(b['c'][0] / 3), round(b['c'][1] / 3))
    hit = next((s for dx in (-1, 0, 1) for dz in (-1, 0, 1) for s in seen.get((q[0] + dx, q[1] + dz), []) if 0.9 < (b['a'] + 1) / (items[s]['a'] + 1) < 1.1 and abs(items[s]['y0'] - b['y0']) < 1 and math.hypot(items[s]['c'][0] - b['c'][0], items[s]['c'][1] - b['c'][1]) < 2.5), None)
    if hit:
        if (b['h'] or b['lv'] * 3.6) > (items[hit]['h'] or items[hit]['lv'] * 3.6): items[hit]['h'], items[hit]['lv'] = b['h'], b['lv']
        dup.append(k)
    else: seen.setdefault(q, []).append(k)
for k in dup: del items[k]
print('replaced by their sections', len(hidden), 'duplicates', len(dup))
# order: the saved list first, anything new after it
ORDER = os.path.join(IN, 'building_order.json.gz'); LANDMARK = {'w386649647', 'w1054289435'}         # Dubai Frame and Museum of the Future are models of their own, see src/landmarks.js
for k in LANDMARK:
    for q in [k] + kids.get(k, []): items.pop(q, None)
for k in [k for k in items if k.startswith('r23154417')]: del items[k]
if os.path.exists(ORDER): saved = json.load(gzip.open(ORDER, 'rt', encoding='utf-8'))
else:
    saved = [[k, [v for x, z in items[k]['pts'] for v in (round(x, 1), round(z, 1))]] for k in sorted(items, key=lambda k: math.hypot(*items[k]['c']))]
    with open(ORDER, 'wb') as raw, gzip.GzipFile(filename='', mode='wb', fileobj=raw, mtime=0) as f: f.write(json.dumps(saved, separators=(',', ':')).encode())
    print('new building list written:', len(saved))
B = []; done = set()
for k, flat in saved:
    done.add(k)
    if k in items: B.append(items[k])
    else:                                      # gone from the map: keep its place in the list
        r = [(flat[i], flat[i + 1]) for i in range(0, len(flat), 2)]; B.append(dict(pts=r, holes=[], h=0, lv=0, ty=0, name='', y0=0, part=False, c=cen(r), a=area(r)))
CORE = len(B); B += [items[k] for k in items if k not in done]
for b in B: b['nm'] = nm(b['name'])
# names of single villas and shops are noise; keep those of towers and public places
print('buildings', len(B), 'new since the first build', len(B) - CORE, 'with a height', sum(1 for b in B if b['h'] or b['lv']), 'over 150 m', sum(1 for b in B if b['h'] >= 150))
grid = collections.defaultdict(list)
for i, b in enumerate(B):
    for c in cells(b['pts']): grid[c].append(i)
def building_at(x, z):
    best = None
    for j in grid.get((int(x // 40), int(z // 40)), []):
        if pip(x, z, B[j]['pts']) and (best is None or (B[j]['h'] or B[j]['lv'] * 3.6) > (B[best]['h'] or B[best]['lv'] * 3.6)): best = j
    return best

# ================================================================ POIs
q1 = load('osm_places')['elements']
CATS = ['hospital', 'school', 'shopping', 'transit', 'worship', 'hotel', 'cinema', 'bank', 'food', 'public', 'fuel', 'attraction']
def poi_cat(t):
    am = t.get('amenity'); sh = t.get('shop'); to = t.get('tourism')
    if t.get('railway') in ('station', 'halt'): return (3, 1, 74)
    if to == 'museum': return (11, 0, 90)
    if am == 'bus_station': return (3, 2, 50)
    if am == 'hospital': return (0, 0, 55)
    if am in ('college', 'university'): return (1, 1, 50)
    if am == 'school': return (1, 0, 40)
    if sh == 'mall': return (2, 1, 82)
    if sh in ('supermarket', 'department_store') or am == 'marketplace': return (2, 0, 30)
    if am == 'place_of_worship': return (4, 2, 44)
    if to == 'hotel': return (5, 0, 46)
    if am in ('cinema', 'theatre', 'arts_centre'): return (6, 0, 56)
    if am == 'bank': return (7, 0, 14)
    if am in ('restaurant', 'cafe', 'food_court', 'fast_food'): return (8, 1 if am == 'cafe' else 0, 10)
    if am in ('police', 'post_office', 'library', 'townhall'): return (9, 0, 30)
    if am == 'fuel': return (10, 0, 16)
    if to in ('attraction', 'viewpoint'): return (11, 0, 60)
    if t.get('historic'): return (11, 0, 40)
    return None
TOP = {'burj khalifa': 100, 'dubai mall': 97, 'museum of the future': 96, 'dubai frame': 95, 'dubai fountain': 93, 'dubai opera': 90, 'jumeirah mosque': 88, 'city walk': 80, 'la mer': 80, 'coca-cola arena': 76, 'jumeirah emirates towers hotel': 74, 'zabeel palace': 60}
pois = []; pseen = []
bnamed = [dict(type='way', tags={'name:en': b['name'], 'tourism': 'attraction'}, xz=b['c']) for b in B if b['name'].lower() in ('burj khalifa', 'dubai opera', 'coca-cola arena')]
def centre(e):
    if 'xz' in e: return e['xz']
    if e['type'] == 'node': return P(e['lon'], e['lat'])
    g = geom(e) or [P(p['lon'], p['lat']) for m in e.get('members', []) if m.get('role') == 'outer' for p in (m.get('geometry') or [])]
    if not g: return None
    xs = [p[0] for p in g]; zs = [p[1] for p in g]; return ((min(xs) + max(xs)) / 2, (min(zs) + max(zs)) / 2)
for e in sorted(bnamed + q1, key=lambda e: e['type'] == 'node'):       # outlines first: they carry the better position
    t = e.get('tags', {}); pc = poi_cat(t)
    if not pc: continue
    name = tagname(t)
    if not name or len(name) < 3: continue
    if pc[0] == 3 and pc[1] == 1 and 'station' not in name.lower(): name += ' Metro Station'
    at = centre(e)
    if not at: continue
    x, z = at
    if not (X0 < x < X1 and Z0 < z < Z1): continue
    cat, sub, rank = pc; rank = TOP.get(name.lower(), rank + (6 if e['type'] != 'node' else 0))
    key = re.sub(r'[^a-z0-9]', '', name.lower())
    # the same place is often mapped twice, as a point and as an outline, under slightly different names
    if any((k == key and math.hypot(px - x, pz - z) < 400) or (c == cat and k[:7] == key[:7] and math.hypot(px - x, pz - z) < 80) for k, px, pz, c in pseen): continue
    pseen.append((key, x, z, cat)); pois.append([cat, nm(name), round(x), round(z), rank, sub])
    j = building_at(x, z)                      # teach the building what it is
    if j is not None:
        b = B[j]; tymap = {0: 5, 1: 4, 2: 1, 4: 7, 5: 3, 6: 6, 7: 1, 8: 1, 9: 6, 10: 1}
        if b['ty'] == 0 and cat in tymap and (cat != 4 or b['a'] < 4000): b['ty'] = tymap[cat]
print('pois', len(pois), collections.Counter(CATS[p[0]] for p in pois).most_common())
print('building types', sorted(collections.Counter(b['ty'] for b in B).items()), 'named', sum(1 for b in B if b['nm'] >= 0))

# ================================================================ roads
q2 = load('osm_roads')['elements']
RK = ['trunk', 'primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'living_street', 'service', 'pedestrian', 'footway', 'path', 'cycleway', 'track']
roads = []   # dict(k, nm, f, ln, pts)
for e in q2:
    t = e.get('tags', {})
    if e['type'] != 'way' or 'highway' not in t: continue
    hw = t['highway']; f = 0
    if hw.endswith('_link'): hw = hw[:-5]; f |= 8
    if hw == 'motorway': hw = 'trunk'
    if hw not in RK: continue
    k = RK.index(hw)
    minor = hw in ('footway', 'path', 'cycleway', 'pedestrian')
    if minor and any(x in t for x in ('bridge', 'tunnel', 'covered', 'level', 'indoor', 'layer')): continue
    if hw in ('service', 'footway') and (t.get('indoor') == 'yes' or t.get('covered') == 'yes' or str(t.get('layer', '0')).startswith('-') or 'level' in t): continue
    if t.get('service') == 'parking_aisle' or t.get('footway') in ('crossing',): continue
    if t.get('area') == 'yes': continue
    if t.get('access') in ('no',) and minor: continue
    if t.get('bridge') and t.get('bridge') != 'no' and not minor:
        f |= 1
        if num(t.get('layer', 1)) >= 2: f |= 16
    if t.get('oneway') == 'yes' or t.get('junction') == 'roundabout' or t['highway'] == 'motorway': f |= 2
    if t.get('tunnel') and t.get('tunnel') != 'no' or str(t.get('layer', '0')).startswith('-'): f |= 4
    if t.get('junction') == 'roundabout': f |= 32
    if f & 4 and k <= 7: continue                                  # underpasses: nothing to see from above
    ln = int(max(0, min(9, num(t.get('lanes')))))
    for part in clip_line(geom(e), RECT):
        cl = [part[0]]
        for p in part[1:]:
            if math.hypot(p[0] - cl[-1][0], p[1] - cl[-1][1]) > 0.15: cl.append(p)
        if len(cl) < 2: continue
        roads.append(dict(k=k, nm=nm(tagname(t)), f=f, ln=ln, pts=cl))
print('roads', len(roads), collections.Counter(RK[r['k']] for r in roads).most_common(), 'bridges', sum(1 for r in roads if r['f'] & 1), 'pts', sum(len(r['pts']) for r in roads))

# ---- long routes for traffic: chain main-road ways end to end
def rkey(p): return (round(p[0] * 10), round(p[1] * 10))
MAIN = {0, 1, 2, 3}
ends = collections.defaultdict(list)
for i, r in enumerate(roads):
    if r['k'] in MAIN:
        ends[rkey(r['pts'][0])].append((i, 0)); ends[rkey(r['pts'][-1])].append((i, 1))
def heading(pts, at_end):
    a, b = (pts[-2], pts[-1]) if at_end else (pts[1], pts[0])
    return math.atan2(b[1] - a[1], b[0] - a[0])
used = set(); routes = []
def extend(chain):
    """chain: list of (way, reversed). extend forwards as far as possible."""
    while True:
        w, rev = chain[-1]; pts = roads[w]['pts'][::-1] if rev else roads[w]['pts']
        node = rkey(pts[-1]); hd = heading(pts, True); best = None; ba = 0.9
        for j, which in ends[node]:
            if j in used or j == w: continue
            r = roads[j]
            enter_rev = which == 1                       # we would traverse it backwards
            if (r['f'] & 2) and enter_rev: continue      # wrong way down a one-way
            if (r['f'] & 2) != (roads[w]['f'] & 2): continue
            p2 = r['pts'][::-1] if enter_rev else r['pts']
            h2 = math.atan2(p2[1][1] - p2[0][1], p2[1][0] - p2[0][0])
            d = abs((h2 - hd + math.pi) % (2 * math.pi) - math.pi)
            if d < ba: ba = d; best = (j, enter_rev)
        if best is None: return
        used.add(best[0]); chain.append(best)
order = sorted([i for i, r in enumerate(roads) if r['k'] in MAIN], key=lambda i: roads[i]['k'])
for i in order:
    if i in used: continue
    used.add(i); chain = [(i, False)]; extend(chain)
    if not (roads[i]['f'] & 2):
        back = [(i, True)]; extend(back)
        chain = [(w, not rev) for w, rev in back[:0:-1]] + chain
    L = 0
    for w, rev in chain:
        p = roads[w]['pts']; L += sum(math.hypot(p[k + 1][0] - p[k][0], p[k + 1][1] - p[k][1]) for k in range(len(p) - 1))
    if L >= 260: routes.append(([(w + 1) * (-1 if rev else 1) for w, rev in chain], L))
routes.sort(key=lambda r: -r[1])
print('routes', len(routes), 'total km', round(sum(r[1] for r in routes) / 1000, 1), 'longest', [round(r[1]) for r in routes[:6]])

# ================================================================ the metro
tracks = []; stops = []
for e in q1:
    t = e.get('tags', {})
    if e['type'] == 'way' and t.get('railway') == 'subway' and t.get('name') and not t.get('tunnel'):
        for part in clip_line(geom(e), RECT):
            if len(part) > 4: tracks.append(part)
    elif e['type'] == 'node' and t.get('railway') == 'station':
        n = tagname(t); x, z = P(e['lon'], e['lat'])
        if X0 < x < X1 and Z0 < z < Z1 and n and not any(math.hypot(x - s[1], z - s[2]) < 150 for s in stops): stops.append((n, x, z))
def nearest(p, line):
    best = None; bd = 1e18
    for (ax, az), (bx, bz) in zip(line, line[1:]):
        dx = bx - ax; dz = bz - az; t = max(0, min(1, ((p[0] - ax) * dx + (p[1] - az) * dz) / (dx * dx + dz * dz or 1))); q = (ax + dx * t, az + dz * t); d = (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2
        if d < bd: bd = d; best = q
    return best
deck = []
if len(tracks) >= 2:                          # one viaduct carries both tracks: its line runs midway between them
    a, b = tracks[0], tracks[1]
    deck = [((p[0] + q[0]) / 2, (p[1] + q[1]) / 2) for p in a for q in [nearest(p, b)]]
    stops = [(n, *nearest((x, z), deck)) for n, x, z in stops]
print('metro tracks', len(tracks), 'viaduct points', len(deck), 'stations', [s[0] for s in stops])

# ================================================================ areas
AK = ['park', 'garden', 'grass', 'ground', 'pitch', 'court', 'stadium', 'wood', 'scrub', 'cemetery', 'water', 'pool', 'parking', 'construction', 'sand', 'religious', 'commercial', 'residential', 'industrial', 'beach', 'farm', 'plaza']
def akind(t):
    le = t.get('leisure'); lu = t.get('landuse'); na = t.get('natural')
    if na == 'water': return 'water'
    if na in ('beach', 'sand'): return 'beach' if na == 'beach' else 'sand'
    if le == 'swimming_pool': return 'pool'
    if t.get('amenity') == 'parking': return 'parking' if t.get('parking', 'surface') == 'surface' else None
    if le == 'park' or le == 'nature_reserve': return 'park'
    if le == 'golf_course': return 'park'
    if le == 'garden': return 'garden'
    if le == 'pitch': return 'court' if t.get('sport') in ('tennis', 'basketball', 'badminton', 'volleyball', 'skating', 'padel') else 'pitch'
    if le == 'playground': return 'ground'
    if le == 'stadium': return 'stadium'
    if lu in ('grass', 'village_green', 'greenery', 'flowerbed', 'meadow') or na == 'grassland': return 'grass'
    if lu == 'recreation_ground': return 'ground'
    if lu in ('greenfield', 'brownfield') : return 'sand'
    if na == 'scrub': return 'scrub'
    if na == 'wood' or lu in ('forest', 'plant_nursery'): return 'wood'
    if lu == 'cemetery': return 'cemetery'
    if lu in ('farmland', 'allotments', 'orchard', 'agriculture'): return 'farm'
    if lu == 'construction': return 'construction'
    if lu == 'religious': return 'religious'
    if lu in ('commercial', 'retail'): return 'commercial'
    if lu == 'industrial': return 'industrial'
    if lu == 'residential': return 'residential'
    return None
areas = []; treerows = []; trees = []
def add_area(kind, name, ring, holes, src=None):
    ring = clip_poly(clean_ring(ring, 0.03), RECT)
    if len(ring) < 3 or area(ring) < 12: return
    hs = []
    for h in holes:
        h = clip_poly(clean_ring(h, 0.03), RECT)
        if len(h) >= 3 and area(h) > 6: hs.append(h)
    areas.append(dict(k=AK.index(kind), nm=nm(name), pts=ring, holes=hs, a=area(ring), src=src))
have = set()
for e in q2 + q1:
    t = e.get('tags', {}); ident = (e['type'], e['id'])
    if 'highway' in t or 'building' in t or 'railway' in t or ident in have: continue
    if e['type'] == 'node':
        if t.get('natural') == 'tree':
            x, z = P(e['lon'], e['lat'])
            if X0 < x < X1 and Z0 < z < Z1: trees.append((x, z)); have.add(ident)
        continue
    if e['type'] == 'way':
        g = geom(e)
        if t.get('natural') == 'tree_row':
            treerows += clip_line(g, RECT); have.add(ident); continue
        kind = akind(t)
        if not kind or len(g) < 4 or math.hypot(g[0][0] - g[-1][0], g[0][1] - g[-1][1]) > 0.5: continue
        have.add(ident); add_area(kind, tagname(t), g, [], ident)
    elif e['type'] == 'relation':
        kind = akind(t)
        if not kind: continue
        have.add(ident)
        side = lambda role: join_rings([[P(p['lon'], p['lat']) for p in m['geometry']] for m in e.get('members', []) if m.get('role') == role and m.get('geometry')])
        inner = side('inner')
        for o in side('outer'): add_area(kind, tagname(t), o, [h for h in inner if pip(h[0][0], h[0][1], o)], ident)
areas.sort(key=lambda a: -a['a'])

# ================================================================ the sea
# The canal and the creek are open to the gulf, so the coastline runs along their banks as well: one long mainland shore,
# and everything on the other side of the canal is an island.
q4 = load('osm_water')['elements']
def simplify(pts, tol):
    """Douglas-Peucker; tol(point) = how far the line may move there"""
    if len(pts) < 3: return list(pts)
    keep = [False] * len(pts); keep[0] = keep[-1] = True; todo = [(0, len(pts) - 1)]
    while todo:
        i, j = todo.pop(); (ax, az), (bx, bz) = pts[i], pts[j]; dx = bx - ax; dz = bz - az; l2 = dx * dx + dz * dz; best = 1.0; at = -1
        for k in range(i + 1, j):
            x, z = pts[k]; t = max(0, min(1, ((x - ax) * dx + (z - az) * dz) / l2)) if l2 else 0
            d = math.hypot(x - ax - dx * t, z - az - dz * t) / tol(pts[k])
            if d > best: best = d; at = k
        if at >= 0: keep[at] = True; todo += [(i, at), (at, j)]
    return [p for p, k in zip(pts, keep) if k]
def coarse(p):
    """detail falls off with the distance from town: half a metre on the map itself, 60 m on the horizon"""
    d = max(RECT[0] - p[0], p[0] - RECT[2], RECT[1] - p[1], p[1] - RECT[3], 0)
    return 0.5 if d < 400 else min(60, 0.5 + (d - 400) / 200)
ways = [geom(e) for e in q4 if e['type'] == 'way' and e.get('tags', {}).get('natural') == 'coastline']
ck = lambda p: (round(p[0], 2), round(p[1], 2))
begin = {ck(w[0]): i for i, w in enumerate(ways)}; tails = {ck(w[-1]) for w in ways}; left = set(range(len(ways)))
def follow(i):
    line = []
    while i is not None and i in left:
        left.discard(i); line += ways[i] if not line else ways[i][1:]; i = begin.get(ck(ways[i][-1]))
    return line
shores = [follow(i) for i in range(len(ways)) if ck(ways[i][0]) not in tails]
loops = []
while left: loops.append(follow(min(left)))
shore = simplify(max(shores, key=len), coarse)
islands = []
for l in loops:
    if len(l) < 5: continue
    r = simplify(l, coarse); r = r[:-1] if ck(r[0]) == ck(r[-1]) else r; d = min(math.hypot(*p) for p in l)
    if len(r) >= 3 and area(r) > (150 if d < 6500 else 12000): islands.append(r)
islands.sort(key=lambda r: -area(r))
print('coast: points', len(shore), 'islands', len(islands), 'points', sum(len(r) for r in islands))
# water that the coastline already draws (the canal, the creek) must not be drawn a second time
def in_sea(x, z):
    ring = shore + [(-60000, shore[-1][1]), (-60000, -60000), (shore[0][0], -60000)]
    return pip(x, z, ring) and not any(pip(x, z, r) for r in islands)
def inner_point(r):
    for i in range(len(r)):
        a, b = r[i - 1], r[i]; l = math.hypot(b[0] - a[0], b[1] - a[1])
        if l < 1: continue
        for s in (1, -1):
            x = (a[0] + b[0]) / 2 - s * (b[1] - a[1]) / l * 3; z = (a[1] + b[1]) / 2 + s * (b[0] - a[0]) / l * 3
            if pip(x, z, r): return x, z
    return cen(r)
n0 = len(areas); areas = [a for a in areas if AK[a['k']] != 'water' or not in_sea(*inner_point(a['pts']))]
print('areas', len(areas), collections.Counter(AK[a['k']] for a in areas).most_common(), 'water already part of the sea', n0 - len(areas), 'tree rows', len(treerows), 'single trees', len(trees))

# ================================================================ neighbourhoods and landmarks
PR = {'suburb': 72, 'quarter': 70, 'neighbourhood': 58}
locs = []
for e in q1:
    t = e.get('tags', {}); name = tagname(t); pr = PR.get(t.get('place'))
    if e['type'] != 'node' or not pr or not name or name == 'Burj Khalifa': continue
    x, z = P(e['lon'], e['lat'])
    if X0 < x < X1 and Z0 < z < Z1: locs.append([nm(name), round(x), round(z), pr])
locs += [[nm('Downtown Dubai'), -150, 480, 84], [nm('DIFC'), 560, -1500, 74], [nm('City Walk'), -1230, -780, 66]]
marks = {'frame': None, 'museum': None, 'jets': [], 'mole': [], 'pier': []}      # drawn as models of their own, see src/landmarks.js
for e in fresh + q1:
    t = e.get('tags', {})
    if e['type'] == 'way' and e['id'] == 386649647: marks['frame'] = clean_ring(geom(e))
    elif e['type'] == 'way' and e['id'] == 1054289435: marks['museum'] = clean_ring(geom(e))
    elif e['type'] == 'relation' and e['id'] == 15670582:
        marks['jets'] = [clean_ring([P(p['lon'], p['lat']) for p in m['geometry']], 0.3) for m in e['members'] if m.get('geometry') and m['role'] == 'outer']
    elif t.get('man_made') in ('breakwater', 'groyne', 'pier') and e['type'] == 'way':
        g = geom(e)
        if len(g) < 2: continue
        kind = 'pier' if t['man_made'] == 'pier' else 'mole'
        if ck(g[0]) != ck(g[-1]):                 # mapped as a line: give it a width
            L = []; R = []; hw = 1.6 if kind == 'pier' else 4.0
            for i, (x, z) in enumerate(g):
                a = g[max(0, i - 1)]; b = g[min(len(g) - 1, i + 1)]; l = math.hypot(b[0] - a[0], b[1] - a[1]) or 1; nx = (b[1] - a[1]) / l * hw; nz = -(b[0] - a[0]) / l * hw; L.append((x + nx, z + nz)); R.append((x - nx, z - nz))
            g = L + R[::-1]
        r = clip_poly(clean_ring(g), RECT)
        if len(r) >= 3: marks[kind].append(r)
print('neighbourhoods', len(locs), 'landmarks', {k: (len(v) if v else 0) for k, v in marks.items()})

# ================================================================ write
bx0 = min(p[0] for b in B for p in b['pts']); bx1 = max(p[0] for b in B for p in b['pts'])
bz0 = min(p[1] for b in B for p in b['pts']); bz1 = max(p[1] for b in B for p in b['pts'])
def lean(b):
    """[floors, type, name, height in dm, base height in dm, tower number (0: stands alone), outline, courtyards ...]"""
    return [b['lv'], b['ty'], b['nm'], round(b['h'] * 10), round(b['y0'] * 10), b.get('g', 0), enc(b['pts'])] + [enc(h) for h in b['holes']]
out = {
    'v': 3, 'o': [LON0, LAT0], 'k': [round(KX, 3), KY],
    'ext': [round(X0), round(Z0), round(X1), round(Z1)],
    'bext': [round(bx0), round(bz0), round(bx1), round(bz1)],
    'core': CORE,
    'names': names,
    'b': [lean(b) for b in B],
    'rk': RK,
    'r': [[r['k'], r['nm'], r['f'], r['ln'], enc(r['pts'])] for r in roads],
    'rt': [r[0] for r in routes],
    'metro': {'deck': enc(deck), 'st': [[nm(n), round(x), round(z)] for n, x, z in stops]},
    'ak': AK,
    'a': [[a['k'], a['nm'], enc(a['pts'])] + [enc(h) for h in a['holes']] for a in areas],
    'tr': [enc(t) for t in treerows],
    'tn': enc(sorted(trees)),
    'pc': CATS,
    'p': pois,
    'pl': locs,
    'sea': {'c': enc(shore), 'i': [enc(r) for r in islands]},
    'lm': {'frame': enc(marks['frame']), 'museum': enc(marks['museum']), 'jets': [enc(r) for r in marks['jets']], 'mole': [enc(r) for r in marks['mole']], 'pier': [enc(r) for r in marks['pier']]},
}
s = json.dumps(out, separators=(',', ':'), ensure_ascii=False)
open(OUT, 'w', encoding='utf-8').write(s)
print('wrote', OUT, len(s), 'bytes; names', len(names), 'building verts', sum(len(b['pts']) for b in B))
for k in ('b', 'r', 'rt', 'metro', 'a', 'p', 'pl', 'sea', 'names'):
    print('  ', k, len(json.dumps(out[k], separators=(',', ':'), ensure_ascii=False)))
