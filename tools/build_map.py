#!/usr/bin/env python3
"""Builds src/data/map.json, the map the page draws, from the files in tools/input/.

    python3 tools/build_map.py                 rebuild src/data/map.json (then run: node build.mjs)
    python3 tools/build_map.py IN_DIR OUT      other input folder / output file

Inputs (gzip-compressed JSON):
  buildings.json.gz       the building list of the first version of the site. Its ORDER MATTERS: a saved listing
                          points at a building by its position in this list, so these stay first and unchanged.
  osm_buildings.json.gz   every building outline in the mapped area   (queries/osm_buildings.overpassql)
  osm_places.json.gz      named places, railways, land use, water     (queries/osm_places.overpassql)
  osm_roads.json.gz       roads, parks, trees                         (queries/osm_roads.overpassql)
  osm_rivers.json.gz      the Ganga and Yamuna around the city        (queries/osm_rivers.overpassql)
The four osm_* files are answers of the Overpass API (https://overpass-api.de/api/interpreter) to the queries in
tools/queries/. To refresh the map data, post a query, gzip the answer over the file here and run this script.
Data (c) OpenStreetMap contributors, ODbL.

Coordinates are stored as delta-encoded decimetre integers in a local metric frame (x east, z south) centred on
LON0/LAT0, exactly like the first site's P() projection.
"""
import json, math, collections, sys, re, os, gzip

HERE = os.path.dirname(os.path.abspath(__file__))
IN = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, 'input')
OUT = sys.argv[2] if len(sys.argv) > 2 else os.path.join(HERE, '..', 'src', 'data', 'map.json')
def load(name):
    with gzip.open(os.path.join(IN, name + '.json.gz'), 'rt', encoding='utf-8') as f: return json.load(f)

LAT0 = 25.4495; LON0 = 81.840
KX = 111320 * math.cos(math.radians(LAT0)); KY = 110574
def P(lon, lat): return ((lon - LON0) * KX, -(lat - LAT0) * KY)

BBOX = (81.8124, 25.4268, 81.8610, 25.4704)      # lon0, lat0, lon1, lat1 (the wide extent)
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

SMALL = {'of', 'and', 'the', 'by', 'in', 'at', 'for', 'de', 'la'}
def nice(s):
    """Tidy up names typed in ALL CAPS or all lower case."""
    if not s: return s
    s = re.sub(r'\s+', ' ', s).strip()
    letters = [c for c in s if c.isalpha()]
    if not letters or not all(ord(c) < 128 for c in letters): return s
    if s.isupper() or s.islower():
        out = []
        for i, w in enumerate(s.lower().split(' ')):
            if i and w in SMALL: out.append(w)
            elif len(w) <= 3 and s.isupper() and w.upper() in ('PVR', 'SBI', 'HDFC', 'ICICI', 'ECC', 'CAV', 'HP', 'AU', 'KP', 'MG', 'PD', 'SRN', 'MLN', 'IDFC', 'JK'): out.append(w.upper())
            else: out.append(w[:1].upper() + w[1:])
        s = ' '.join(out)
    return s
def tagname(t):
    # the site is presented as Kerala, so the city's own name (old and new) is swapped in the place labels as well
    return re.sub(r'(?i)prayagraj|allahabad', 'Kerala', nice(t.get('name:en') or t.get('name') or ''))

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
def btype(t):
    b = t.get('building', 'yes'); am = t.get('amenity'); sh = t.get('shop'); to = t.get('tourism'); of = t.get('office')
    if b in ('cathedral', 'church', 'temple', 'mosque', 'chapel', 'shrine') or am == 'place_of_worship': return 7
    if b == 'train_station': return 8
    if b == 'hospital' or am in ('hospital', 'clinic', 'doctors'): return 5
    if b in ('school', 'university', 'college', 'kindergarten') or am in ('school', 'college', 'university'): return 4
    if b == 'hotel' or to in ('hotel', 'hostel', 'guest_house'): return 3
    if b in ('apartments', 'dormitory'): return 2
    if b in ('commercial', 'retail', 'office', 'supermarket', 'kiosk') or sh or of or am in ('bank', 'restaurant', 'cafe', 'cinema', 'fast_food', 'marketplace', 'food_court', 'fuel'): return 1
    if b in ('public', 'government', 'civic') or am in ('townhall', 'courthouse', 'police', 'post_office', 'library', 'planetarium'): return 6
    if b in ('roof', 'shed', 'toilets', 'garage', 'garages', 'hut', 'carport', 'service'): return 9
    if b == 'construction': return 10
    return 0
def levels(t):
    try: return max(0, min(40, int(round(float(str(t.get('building:levels', '0')).split(';')[0])))))
    except Exception: return 0

orig = load('buildings')
B = []   # dict(pts, holes, lv, ty, nm)
for h, real, flat in orig:
    pts = [P(flat[i], flat[i + 1]) for i in range(0, len(flat), 2)]
    B.append(dict(pts=pts, holes=[], lv=(int(round(h / 3)) if real else 0), ty=0, nm=-1, c=cen(pts), a=area(pts)))
CORE = len(B)

fresh = load('osm_buildings')['elements']
grid = collections.defaultdict(list)
for i, b in enumerate(B): grid[(int(b['c'][0] // 12), int(b['c'][1] // 12))].append(i)
def near_building(c, a, maxd):
    best = None; bd = maxd; cx, cz = int(c[0] // 12), int(c[1] // 12)
    for dx in (-1, 0, 1):
        for dz in (-1, 0, 1):
            for j in grid.get((cx + dx, cz + dz), []):
                o = B[j]; d = math.hypot(o['c'][0] - c[0], o['c'][1] - c[1])
                if d < bd and 0.5 < (a + 1) / (o['a'] + 1) < 2: bd = d; best = j
    return best
matched = added = dropped = 0; seen = set()
ways = [e for e in fresh if e['type'] == 'way']
rels = [e for e in fresh if e['type'] == 'relation']
for e in ways:
    t = e.get('tags', {})
    if t.get('location') == 'underground' or str(t.get('layer', '0')).startswith('-'): continue
    raw = geom(e)
    if len(raw) < 4: continue
    pts = clean_ring(raw)
    if len(pts) < 3: continue
    a = area(pts); c = cen(pts)
    j = near_building(c, a, 3.0)
    if j is not None and j < CORE and j not in seen:
        seen.add(j); matched += 1; o = B[j]
        lv = levels(t)
        if lv: o['lv'] = lv
        o['ty'] = btype(t); o['nm'] = nm(tagname(t))
        continue
    if j is not None: dropped += 1; continue          # duplicate of something we already have
    if a < 3 or a > 60000: dropped += 1; continue
    if not (RECT[0] < c[0] < RECT[2] and RECT[1] < c[1] < RECT[3]): dropped += 1; continue
    B.append(dict(pts=pts, holes=[], lv=levels(t), ty=btype(t), nm=nm(tagname(t)), c=c, a=a))
    grid[(int(c[0] // 12), int(c[1] // 12))].append(len(B) - 1); added += 1
print('buildings: core', CORE, 'matched', matched, 'added', added, 'dropped', dropped)
# multipolygon buildings (courtyards)
nh = nrel = 0
for e in rels:
    t = e.get('tags', {})
    outer = [[P(p['lon'], p['lat']) for p in (m.get('geometry') or [])] for m in e.get('members', []) if m.get('role') == 'outer' and m.get('geometry')]
    inner = [[P(p['lon'], p['lat']) for p in (m.get('geometry') or [])] for m in e.get('members', []) if m.get('role') == 'inner' and m.get('geometry')]
    orings = [clean_ring(r) for r in join_rings(outer)]; irings = [clean_ring(r) for r in join_rings(inner)]
    for o in orings:
        if len(o) < 3: continue
        a = area(o); c = cen(o)
        holes = [h for h in irings if len(h) >= 3 and area(h) > 2 and pip(h[0][0], h[0][1], o)]
        j = near_building(c, a, 2.0)
        if j is not None:
            if holes and not B[j]['holes']: B[j]['holes'] = holes; nh += len(holes)
            if not B[j]['lv'] and levels(t): B[j]['lv'] = levels(t)
            continue
        if a < 3 or a > 60000 or not (RECT[0] < c[0] < RECT[2] and RECT[1] < c[1] < RECT[3]): continue
        B.append(dict(pts=o, holes=holes, lv=levels(t), ty=btype(t), nm=nm(tagname(t)), c=c, a=a)); nh += len(holes); nrel += 1
        grid[(int(c[0] // 12), int(c[1] // 12))].append(len(B) - 1)
print('multipolygon buildings added', nrel, 'courtyards', nh, 'total', len(B))
def building_at(x, z):
    cx, cz = int(x // 12), int(z // 12); best = None
    for dx in range(-8, 9):
        for dz in range(-8, 9):
            for j in grid.get((cx + dx, cz + dz), []):
                if pip(x, z, B[j]['pts']): return j
    return None

# ================================================================ POIs
q1 = load('osm_places')['elements']
CATS = ['hospital', 'school', 'shopping', 'transit', 'worship', 'hotel', 'cinema', 'bank', 'food', 'public', 'fuel', 'attraction']
REL = {'hindu': 1, 'muslim': 2, 'christian': 3, 'sikh': 4, 'jain': 5, 'buddhist': 6}
def poi_cat(t):
    am = t.get('amenity'); sh = t.get('shop'); to = t.get('tourism')
    if t.get('railway') == 'station': return (3, 1, 100)
    if am == 'bus_station': return (3, 2, 70)
    if am == 'hospital': return (0, 0, 55)
    if am in ('college', 'university'): return (1, 1, 60)
    if am == 'school': return (1, 0, 45)
    if sh in ('mall', 'department_store'): return (2, 1, 80)
    if sh == 'supermarket' or am == 'marketplace': return (2, 0, 50)
    if am == 'place_of_worship': return (4, REL.get(t.get('religion'), 0), 50)
    if to == 'hotel': return (5, 0, 42)
    if am == 'cinema': return (6, 0, 58)
    if am == 'bank': return (7, 0, 20)
    if am in ('restaurant', 'cafe', 'food_court', 'fast_food'): return (8, 1 if am == 'cafe' else 0, 14)
    if am in ('police', 'post_office', 'courthouse', 'library', 'townhall', 'planetarium'): return (9, 0, 32 if am != 'planetarium' else 60)
    if am == 'fuel': return (10, 0, 18)
    if to in ('attraction', 'museum'): return (11, 0, 72)
    return None
pois = []; pseen = []
for e in q1:
    t = e.get('tags', {}); pc = poi_cat(t)
    if not pc: continue
    name = tagname(t)
    if not name or len(name) < 3: continue
    if e['type'] == 'node': x, z = P(e['lon'], e['lat'])
    else:
        g = geom(e)
        if not g: continue
        x, z = cen(g)
    if not (X0 < x < X1 and Z0 < z < Z1): continue
    cat, sub, rank = pc
    if cat == 1 and re.search(r'ground|field|court|point', name, re.I): continue
    if cat == 9 and not all(ord(ch) < 128 for ch in name): continue
    if 'cathedral' in name.lower(): rank = 92
    if e['type'] != 'node': rank += 6
    key = re.sub(r'[^a-z0-9]', '', name.lower())
    if any(k == key and math.hypot(px - x, pz - z) < 250 for k, px, pz in pseen): continue
    pseen.append((key, x, z))
    pois.append([cat, nm(name), round(x), round(z), rank, sub])
    # teach the building what it is
    j = building_at(x, z)
    if j is not None:
        b = B[j]
        tymap = {0: 5, 1: 4, 2: 1, 4: 7, 5: 3, 6: 1, 7: 1, 8: 1, 9: 6, 10: 1}
        if b['ty'] == 0 and cat in tymap: b['ty'] = tymap[cat]
        if b['nm'] < 0 and cat in (0, 1, 2, 4, 5, 6, 9, 11): b['nm'] = nm(name)
print('pois', len(pois), collections.Counter(CATS[p[0]] for p in pois).most_common())
print('building types', sorted(collections.Counter(b['ty'] for b in B).items()), 'named', sum(1 for b in B if b['nm'] >= 0), 'with levels', sum(1 for b in B if b['lv']))

# ================================================================ roads
q2 = load('osm_roads')['elements']
RK = ['trunk', 'primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'living_street', 'service', 'pedestrian', 'footway', 'path', 'cycleway', 'track']
roads = []   # dict(k, nm, f, pts)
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
    if t.get('access') in ('no',) and minor: continue
    if t.get('bridge') and t.get('bridge') != 'no' and not minor:
        f |= 1
        try:
            if int(t.get('layer', '1')) >= 2: f |= 16
        except Exception: pass
    if t.get('oneway') == 'yes' or t.get('junction') == 'roundabout': f |= 2
    if t.get('tunnel') and t.get('tunnel') != 'no': f |= 4
    if t.get('junction') == 'roundabout': f |= 32
    pts = geom(e)
    for part in clip_line(pts, RECT):
        cl = [part[0]]
        for p in part[1:]:
            if math.hypot(p[0] - cl[-1][0], p[1] - cl[-1][1]) > 0.15: cl.append(p)
        if len(cl) < 2: continue
        roads.append(dict(k=k, nm=nm(tagname(t)), f=f, pts=cl))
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

# ================================================================ railways
rails = []; plats = []
for e in q1:
    t = e.get('tags', {})
    if e['type'] != 'way': continue
    if t.get('railway') == 'rail':
        f = 0
        if t.get('bridge') and t['bridge'] != 'no': f |= 1
        if t.get('service') in ('yard', 'siding', 'spur', 'crossover'): f |= 2
        if t.get('tunnel') and t['tunnel'] != 'no': f |= 4
        for part in clip_line(geom(e), RECT):
            if len(part) >= 2: rails.append(dict(f=f, pts=part))
    elif t.get('railway') == 'platform':
        g = geom(e)
        if len(g) >= 4 and math.hypot(g[0][0] - g[-1][0], g[0][1] - g[-1][1]) < 0.01:
            r = clean_ring(g)
            if len(r) >= 3: plats.append(dict(closed=1, pts=r))
        elif len(g) >= 2: plats.append(dict(closed=0, pts=g))
print('rails', len(rails), 'sidings', sum(1 for r in rails if r['f'] & 2), 'platforms', len(plats), 'closed', sum(p['closed'] for p in plats))

# ================================================================ areas
AK = ['park', 'garden', 'grass', 'ground', 'pitch', 'court', 'stadium', 'wood', 'scrub', 'cemetery', 'water', 'railway', 'military', 'construction', 'nursery', 'religious', 'commercial', 'residential']
def akind(t):
    le = t.get('leisure'); lu = t.get('landuse'); na = t.get('natural')
    if na == 'water': return 'water'
    if le == 'park' or le == 'nature_reserve': return 'park'
    if le == 'garden': return 'garden'
    if le == 'pitch': return 'court' if t.get('sport') in ('tennis', 'basketball', 'badminton', 'volleyball', 'skating') else 'pitch'
    if le == 'playground': return 'ground'
    if le == 'stadium': return 'stadium'
    if lu in ('grass', 'village_green') or na == 'grassland': return 'grass'
    if lu == 'recreation_ground': return 'ground'
    if lu == 'greenfield' or na == 'scrub': return 'scrub'
    if na == 'wood' or lu == 'forest': return 'wood'
    if lu == 'cemetery': return 'cemetery'
    if lu == 'railway': return 'railway'
    if lu == 'military': return 'military'
    if lu == 'construction': return 'construction'
    if lu == 'plant_nursery': return 'nursery'
    if lu == 'religious': return 'religious'
    if lu in ('commercial', 'retail'): return 'commercial'
    if lu == 'residential': return 'residential'
    return None
areas = []; treerows = []
def add_area(kind, name, ring, holes):
    ring = clip_poly(clean_ring(ring, 0.03), RECT)
    if len(ring) < 3 or area(ring) < 12: return
    hs = []
    for h in holes:
        h = clip_poly(clean_ring(h, 0.03), RECT)
        if len(h) >= 3 and area(h) > 6: hs.append(h)
    areas.append(dict(k=AK.index(kind), nm=nm(name), pts=ring, holes=hs, a=area(ring)))
for e in q2:
    t = e.get('tags', {})
    if 'highway' in t: continue
    if e['type'] == 'way':
        g = geom(e)
        if t.get('natural') == 'tree_row':
            for part in clip_line(g, RECT): treerows.append(part)
            continue
        kind = akind(t)
        if not kind or len(g) < 4: continue
        if math.hypot(g[0][0] - g[-1][0], g[0][1] - g[-1][1]) > 0.5: continue
        add_area(kind, tagname(t), g, [])
    elif e['type'] == 'relation':
        kind = akind(t)
        if not kind: continue
        outer = [[P(p['lon'], p['lat']) for p in (m.get('geometry') or [])] for m in e.get('members', []) if m.get('role') in ('outer', '') and m.get('geometry')]
        inner = [[P(p['lon'], p['lat']) for p in (m.get('geometry') or [])] for m in e.get('members', []) if m.get('role') == 'inner' and m.get('geometry')]
        irings = join_rings(inner)
        for o in join_rings(outer):
            add_area(kind, tagname(t), o, [h for h in irings if pip(h[0][0], h[0][1], o)])
# water / landuse seen only in the first query
have = {(round(a['pts'][0][0]), round(a['pts'][0][1])) for a in areas}
for e in q1:
    t = e.get('tags', {})
    if e['type'] != 'way' or 'highway' in t or 'building' in t or 'railway' in t: continue
    kind = akind(t)
    g = geom(e)
    if not kind or len(g) < 4 or math.hypot(g[0][0] - g[-1][0], g[0][1] - g[-1][1]) > 0.5: continue
    n0 = len(areas); add_area(kind, tagname(t), g, [])
    if len(areas) > n0 and (round(areas[-1]['pts'][0][0]), round(areas[-1]['pts'][0][1])) in have: areas.pop()
areas.sort(key=lambda a: -a['a'])
print('areas', len(areas), collections.Counter(AK[a['k']] for a in areas).most_common(), 'tree rows', len(treerows))

# ================================================================ rivers and drains
q4 = load('osm_rivers')['elements']
rivers = []; rivpoly = []
FAR = 13000
def clip_far(pts):
    out = []; cur = []
    for p in pts:
        if math.hypot(p[0], p[1]) < FAR: cur.append(p)
        else:
            if len(cur) > 1: out.append(cur)
            cur = []
    if len(cur) > 1: out.append(cur)
    return out
def simplify(pts, tol):
    if len(pts) < 3: return pts
    keep = [pts[0]]
    for p in pts[1:-1]:
        if math.hypot(p[0] - keep[-1][0], p[1] - keep[-1][1]) >= tol: keep.append(p)
    keep.append(pts[-1]); return keep
for e in q4:
    t = e.get('tags', {})
    if e['type'] != 'way': continue
    g = geom(e)
    if t.get('natural') == 'water':
        if len(g) >= 4:
            r = simplify(clean_ring(g, 0.5), 25)
            c = cen(r)
            if math.hypot(c[0], c[1]) < FAR + 4000 and len(r) >= 3:
                rivpoly.append(r); print('river polygon', e['id'], 'n', len(r), 'centre', round(c[0]), round(c[1]), 'area km2', round(area(r) / 1e6, 2))
        continue
    name = t.get('name', '')
    w = 560 if name == 'Yamuna' else 620 if name == 'Ganga' else 26
    for part in clip_far(g):
        part = simplify(part, 40 if w > 100 else 15)
        if len(part) >= 2: rivers.append(dict(w=w, pts=part))
for e in q1:
    t = e.get('tags', {})
    if e['type'] == 'way' and t.get('waterway') in ('stream', 'drain', 'canal', 'ditch'):
        if t.get('tunnel') or t.get('covered'): continue
        for part in clip_line(geom(e), RECT):
            if len(part) >= 2: rivers.append(dict(w=5 if t['waterway'] != 'canal' else 9, pts=part))
print('rivers', len(rivers), [(r['w'], len(r['pts'])) for r in rivers if r['w'] > 100], 'river polygons', len(rivpoly))

# ================================================================ infill
# Some neighbourhoods have every lane mapped but no building outlines yet. Rather than leave a maze of
# empty streets, line those lanes with plausible plots. They are appended after the real buildings.
import random
rg = random.Random(20261)
GEN0 = len(B)
RWID = {'trunk': 15, 'primary': 13, 'secondary': 10.5, 'tertiary': 8, 'residential': 5.6, 'unclassified': 5.6, 'living_street': 4.2, 'service': 3.4, 'pedestrian': 4.5, 'footway': 1.8, 'path': 1.6, 'cycleway': 2, 'track': 3}
CG = 100
gcov = collections.Counter(); grl = collections.Counter()
for b in B: gcov[(int(b['c'][0] // CG), int(b['c'][1] // CG))] += b['a']
def walk(pts, step):
    for i in range(1, len(pts)):
        ax, az = pts[i - 1]; bx, bz = pts[i]; L = math.hypot(bx - ax, bz - az)
        if L < 1e-6: continue
        n = max(1, int(L // step))
        for k in range(n):
            t = (k + 0.5) / n; yield ax + (bx - ax) * t, az + (bz - az) * t, (bx - ax) / L, (bz - az) / L, L / n
for r in roads:
    if r['k'] not in (3, 4, 5, 6, 7): continue
    for x, z, ux, uz, l in walk(r['pts'], 10): grl[(int(x // CG), int(z // CG))] += l
ghost = {k for k in grl if grl[k] >= 150 and gcov[k] / (CG * CG) < 0.05}
nb = lambda k: [(k[0] + dx, k[1] + dz) for dx in (-1, 0, 1) for dz in (-1, 0, 1)]
gcore = {k for k in ghost if sum(q in ghost for q in nb(k)) >= 3}
zone = set(gcore) | {q for k in gcore for q in nb(k) if q in ghost}
# spatial indexes
SG = 30
sgrid = collections.defaultdict(list)      # road / rail segments: (ax, az, bx, bz, clearance)
def add_seg(pts, hw):
    for i in range(1, len(pts)):
        ax, az = pts[i - 1]; bx, bz = pts[i]
        for cx in range(int(min(ax, bx) // SG) - 1, int(max(ax, bx) // SG) + 2):
            for cz in range(int(min(az, bz) // SG) - 1, int(max(az, bz) // SG) + 2): sgrid[(cx, cz)].append((ax, az, bx, bz, hw))
for r in roads: add_seg(r['pts'], RWID[RK[r['k']]] / 2 + 0.9)
for r in rails: add_seg(r['pts'], 5.0)
def seg_clear(x, z):
    for ax, az, bx, bz, hw in sgrid.get((int(x // SG), int(z // SG)), []):
        dx = bx - ax; dz = bz - az; l2 = dx * dx + dz * dz or 1; t = max(0, min(1, ((x - ax) * dx + (z - az) * dz) / l2))
        if math.hypot(x - ax - dx * t, z - az - dz * t) < hw: return False
    return True
bb = collections.defaultdict(list)          # building outlines by cell
def add_bb(pts):
    x0 = min(p[0] for p in pts); x1 = max(p[0] for p in pts); z0 = min(p[1] for p in pts); z1 = max(p[1] for p in pts)
    rec = (x0, z0, x1, z1, pts)
    for cx in range(int(x0 // SG), int(x1 // SG) + 1):
        for cz in range(int(z0 // SG), int(z1 // SG) + 1): bb[(cx, cz)].append(rec)
for b in B: add_bb(b['pts'])
def bb_clear(pts, samples, c, u, n, hw_, hd_, pad):
    """no existing outline may touch this rectangle (centre c, axes u/n, half sizes hw_/hd_)"""
    x0 = min(p[0] for p in pts) - pad; x1 = max(p[0] for p in pts) + pad; z0 = min(p[1] for p in pts) - pad; z1 = max(p[1] for p in pts) + pad
    seen = set()
    for cx in range(int(x0 // SG), int(x1 // SG) + 1):
        for cz in range(int(z0 // SG), int(z1 // SG) + 1):
            for o in bb.get((cx, cz), []):
                if id(o) in seen: continue
                seen.add(id(o))
                if not (o[0] < x1 and o[2] > x0 and o[1] < z1 and o[3] > z0): continue
                for q in o[4]:
                    dx = q[0] - c[0]; dz = q[1] - c[1]
                    if abs(dx * u[0] + dz * u[1]) < hw_ + pad and abs(dx * n[0] + dz * n[1]) < hd_ + pad: return False
                for x, z in samples:
                    if pip(x, z, o[4]): return False
    return True
NOB = {'park', 'garden', 'grass', 'ground', 'pitch', 'court', 'stadium', 'wood', 'cemetery', 'water', 'railway', 'nursery', 'scrub'}
noa = []
for a in areas:
    if AK[a['k']] in NOB: noa.append((min(p[0] for p in a['pts']), min(p[1] for p in a['pts']), max(p[0] for p in a['pts']), max(p[1] for p in a['pts']), a['pts']))
def area_clear(x, z):
    for x0, z0, x1, z1, pts in noa:
        if x0 <= x <= x1 and z0 <= z <= z1 and pip(x, z, pts): return False
    return True
gen = 0
for row in (0, 1):                               # street-front plots first, then a row behind them
  for r in roads:
    if r['k'] not in (3, 4, 5, 6) or (r['f'] & 1): continue
    hw = RWID[RK[r['k']]] / 2
    for side in (1, -1):
        d_next = rg.uniform(0, 6); acc = 0.0
        for i in range(1, len(r['pts'])):
            ax, az = r['pts'][i - 1]; bx, bz = r['pts'][i]; L = math.hypot(bx - ax, bz - az)
            if L < 1e-6: continue
            ux = (bx - ax) / L; uz = (bz - az) / L; nx = uz * side; nz = -ux * side
            while d_next < acc + L:
                t = d_next - acc; w = rg.uniform(5.5, 11.5); dp = rg.uniform(7.5, 14.0); sb = hw + rg.uniform(1.2, 3.0) + row * rg.uniform(14.5, 17.0)
                d_next += w + (0.25 if rg.random() < 0.6 else rg.uniform(0.8, 3.0))
                if t + w > L + 0.5: continue
                if rg.random() < (0.08 if row == 0 else 0.35): continue
                cx = ax + ux * (t + w / 2) + nx * (sb + dp / 2); cz = az + uz * (t + w / 2) + nz * (sb + dp / 2)
                if (int(cx // CG), int(cz // CG)) not in zone: continue
                if not (RECT[0] + 70 < cx < RECT[2] - 70 and RECT[1] + 70 < cz < RECT[3] - 70): continue
                hx = ux * w / 2; hz = uz * w / 2; qx = nx * dp / 2; qz = nz * dp / 2
                pts = [(cx - hx - qx, cz - hz - qz), (cx + hx - qx, cz + hz - qz), (cx + hx + qx, cz + hz + qz), (cx - hx + qx, cz - hz + qz)]
                samples = pts + [(cx, cz)] + [((pts[k][0] + pts[(k + 1) % 4][0]) / 2, (pts[k][1] + pts[(k + 1) % 4][1]) / 2) for k in range(4)]
                if not all(seg_clear(x, z) and area_clear(x, z) for x, z in samples): continue
                if not bb_clear(pts, samples, (cx, cz), (ux, uz), (nx, nz), w / 2, dp / 2, 0.12): continue
                if area2(pts) < 0: pts.reverse()
                B.append(dict(pts=pts, holes=[], lv=0, ty=0, nm=-1, c=(cx, cz), a=w * dp)); add_bb(pts); gen += 1
            acc += L
print('infill: ghost cells', len(ghost), 'zone', len(zone), 'generated buildings', gen, 'total', len(B))

# ================================================================ write
bx0 = min(p[0] for b in B for p in b['pts']); bx1 = max(p[0] for b in B for p in b['pts'])
bz0 = min(p[1] for b in B for p in b['pts']); bz1 = max(p[1] for b in B for p in b['pts'])
out = {
    'v': 2, 'o': [LON0, LAT0], 'k': [round(KX, 3), KY],
    'ext': [round(X0), round(Z0), round(X1), round(Z1)],
    'bext': [round(bx0), round(bz0), round(bx1), round(bz1)],
    'core': CORE,
    'gen': GEN0,
    'names': names,
    'b': [[b['lv'], b['ty'], b['nm'], enc(b['pts'])] + [enc(h) for h in b['holes']] for b in B],
    'rk': RK,
    'r': [[r['k'], r['nm'], r['f'], enc(r['pts'])] for r in roads],
    'rt': [r[0] for r in routes],
    'rail': [[r['f'], enc(r['pts'])] for r in rails],
    'plat': [[p['closed'], enc(p['pts'])] for p in plats],
    'ak': AK,
    'a': [[a['k'], a['nm'], enc(a['pts'])] + [enc(h) for h in a['holes']] for a in areas],
    'tr': [enc(t) for t in treerows],
    'pc': CATS,
    'p': pois,
    'riv': [[r['w'], enc(r['pts'])] for r in rivers],
    'rivp': [enc(r) for r in rivpoly],
}
s = json.dumps(out, separators=(',', ':'), ensure_ascii=False)
open(OUT, 'w', encoding='utf-8').write(s)
print('wrote', OUT, len(s), 'bytes; names', len(names), 'building verts', sum(len(b['pts']) for b in B))
for k in ('b', 'r', 'rt', 'rail', 'a', 'p', 'riv', 'rivp', 'names'):
    print('  ', k, len(json.dumps(out[k], separators=(',', ':'), ensure_ascii=False)))
