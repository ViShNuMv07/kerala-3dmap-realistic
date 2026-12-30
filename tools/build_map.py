#!/usr/bin/env python3
"""Builds src/data/map.json, the map the page draws, from the files in tools/input/.

    python3 tools/build_map.py                 rebuild src/data/map.json (then run: node build.mjs)
    python3 tools/build_map.py IN_DIR OUT      other input folder / output file

Inputs (gzip-compressed JSON):
  buildings.json.gz       the building list of the first Thalassery build. Its ORDER MATTERS: a saved listing points at
                          a building by its position in this list, so these stay first and unchanged when the data is
                          refreshed. For a different town delete it: the next run starts a new list.
  osm_buildings.json.gz   every building outline in the mapped area   (queries/osm_buildings.overpassql)
  osm_places.json.gz      named places, railways, land use, water     (queries/osm_places.overpassql)
  osm_roads.json.gz       roads, parks, wetlands, beaches             (queries/osm_roads.overpassql)
  osm_water.json.gz       the coastline and the rivers around town    (queries/osm_water.overpassql)
The four osm_* files are answers of the Overpass API (https://overpass-api.de/api/interpreter) to the queries in
tools/queries/. To refresh the map data, post a query, gzip the answer over the file here and run this script.
Data (c) OpenStreetMap contributors, ODbL.

Coordinates are stored as delta-encoded decimetre integers in a local metric frame (x east, z south) centred on
LON0/LAT0, the middle of Thalassery town.
"""
import json, math, collections, sys, re, os, gzip

HERE = os.path.dirname(os.path.abspath(__file__))
IN = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, 'input')
OUT = sys.argv[2] if len(sys.argv) > 2 else os.path.join(HERE, '..', 'src', 'data', 'map.json')
def load(name):
    with gzip.open(os.path.join(IN, name + '.json.gz'), 'rt', encoding='utf-8') as f: return json.load(f)

LAT0 = 11.7491; LON0 = 75.4932
KX = 111320 * math.cos(math.radians(LAT0)); KY = 110574
def P(lon, lat): return ((lon - LON0) * KX, -(lat - LAT0) * KY)

BBOX = (75.4661, 11.7256, 75.5184, 11.7794)      # lon0, lat0, lon1, lat1 (the wide extent)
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
UPPER = {'KSRTC', 'KSEB', 'KVR', 'BSNL', 'SYS', 'SBI', 'HDFC', 'LIC', 'UCO', 'NCC', 'CSI', 'BEMP', 'MES', 'KMB', 'EM', 'LP', 'UP', 'HSS'}
def nice(s):
    """Tidy up names typed in ALL CAPS, all lower case or half of each."""
    s = re.sub(r'\s+', ' ', s or '').strip()
    if not s or not all(ord(c) < 128 for c in s): return s
    shout = s.isupper(); out = []
    for i, w in enumerate(s.split(' ')):
        if shout: w = w if w in UPPER else w.lower()
        if not (i and w.lower() in SMALL): w = w[:1].upper() + w[1:]
        out.append(w if w.upper() not in UPPER else w.upper())
    return ' '.join(out)
# misspelt, doubled or awkward names in the map data (in lower case) and how they should read on the site
FIX = {k.lower(): v for k, v in {
    'Tellicherry Fort': 'Thalassery Fort', "Sub Collector's Bunglaw": "Sub Collector's Bungalow", 'Muncipal park': 'Municipal Park',
    'The Apostocee Carntel Sacred Heart Church': 'Sacred Heart Church', 'Shemy Hopsital': 'Shemy Hospital', 'Holow Way Road': 'Holloway Road',
    'Kerala State Road Transport Bus Depot Thalasserry': 'KSRTC Bus Depot', 'Ksrtc Depot, Thalassery': 'KSRTC Bus Depot',
    'Kerala State Road Transport Coporation Canteen': 'KSRTC Canteen', 'Kerala State Road Transport Corporation Depot Office Thalassery': 'KSRTC Depot Office',
    'Thayilangadi Juma Majid': 'Thayalangadi Juma Masjid', 'OldNH66': 'Old NH66', 'Old NH': 'Old NH66', 'NH 66': 'NH66',
    'Urban Primary Health Centrre, Kolassery': 'Urban Primary Health Centre, Kolassery', 'Primary Health Centrre, Kolassery': 'Primary Health Centre, Kolassery',
    'Bright English School 2nd Buliding': 'Bright English School', 'Vidyaniketan Kinder Garden': 'Vidyaniketan Kindergarten', 'Kendhriya Vidyalaya Thalassery': 'Kendriya Vidyalaya Thalassery',
    'Govt. girl high school': 'Government Girls High School', 'Govt. Brennen High School': 'Government Brennen High School', 'Government Brennen HSS': 'Government Brennen Higher Secondary School',
    'Government Lower Primary School Chettamcoon': 'Government Lower Primary School Chettamkunnu', 'Dr. Hermman Gundert Foundation School': 'Dr. Hermann Gundert Foundation School',
    'Thalssery Town Hall': 'Thalassery Town Hall', 'Podujana Sevasamajam Reading Room & Libraray': 'Podujana Sevasamajam Reading Room & Library', 'Distric Court': 'District Court',
    'Thottathi Restaurent': 'Thottathi Restaurant', 'Keral Dinesh Bdidi': 'Kerala Dinesh Beedi', 'Indian': 'Indian Oil', 'Indira Gandhi Hospital Manjodi': 'Indira Gandhi Hospital, Manjodi',
    'Thalassery meat market (Mutton, Beef and chicken stalls)': 'Thalassery Meat Market', 'Mini Industrial Estate. Thalassery Municipality': 'Mini Industrial Estate',
    'Thiruvangad Temple': 'Thiruvangad Sree Ramaswami Temple', 'Thiruvangadu Temple': 'Thiruvangad Sree Ramaswami Temple', 'Thiruvangaad Sree Rama Swami Kshethra Kulam': 'Thiruvangad Temple Pond',
    'Jaghannatha Temple': 'Sree Jagannath Temple', 'Sree Jagannatha Temple': 'Sree Jagannath Temple', 'Jagannadha Kshethra Chira': 'Jagannath Temple Pond', 'Edathil Ambala Kulam': 'Edathilambalam Pond',
    'Sree naarayana Madam': 'Sree Narayana Madam', 'SreeNarayana Madam': 'Sree Narayana Madam', 'Manjulamburam 1': 'Manjulamburam', 'Masjid ul Salaam': 'Masjid-ul-Salaam',
    'Sea-view Park': 'Sea View Park', 'Thalai Fishing Harbor': 'Thalai Fishing Harbour', "Saint John's English Church": "St John's English Church",
    'Kolasserry': 'Kolassery', 'Chettamkunnu Jn': 'Chettamkunnu', 'Dharmadom': 'Dharmadam',
    'Pier Road, Thalasseri': 'Pier Road', 'Kuyali Road': 'Kuyyali Road', 'Kayath Road': 'Kayyath Road', 'Chettamconn Road': 'Chettamkunnu Road', "Overbury's Foly Road": "Overbury's Folly Road",
    'Chettamconn - Kuyyali Road': 'Chettamkunnu - Kuyyali Road', 'Chettamconn -Kuyyali Road': 'Chettamkunnu - Kuyyali Road', 'Court - Chettamcoon Road': 'Court - Chettamkunnu Road',
    'Chettamcoon Junction Road': 'Chettamkunnu Junction Road', 'Chettamcoon - Kayyath Road': 'Chettamkunnu - Kayyath Road', 'Chettamcoon Temple Road': 'Chettamkunnu Temple Road',
    'Thalassery Kolassery Road': 'Kolassery - Thalassery Road', 'Police Headquaters Road': 'Police Headquarters Road', 'NCC-New bus stand road': 'New Bus Stand Road',
    'Thalassery Railway Station Road': 'Railway Station Road', 'Thalasseri - Irikkur Road': 'Thalassery - Irikkur Road', 'Meethalapeedika Kadavath Road to Boat Jetty': 'Boat Jetty Road',
    'Makkuttam-Paraal Road': 'Makkuttam - Paral Road', 'Paraal Road': 'Paral Road', 'Dharmadam-Meloor-mamakunnu Road': 'Dharmadam - Meloor - Mamakunnu Road',
    'Dharmadam-ozhayilbagam-andalurkavu Road': 'Dharmadam - Andalurkavu Road', 'Illikunnu-Edathilambalam-Kolassery Road': 'Illikunnu - Kolassery Road', 'Thalassery-Kuttiyadi Road': 'Thalassery - Kuttiyadi Road',
    'M.G Road': 'M.G. Road', 'Kendhriya Vidyalaya': 'Kendriya Vidyalaya Thalassery', 'Government Brennen HIgher Secondary School': 'Government Brennen Higher Secondary School', 'Food Coorporation': 'Food Corporation',
    'Amrutha Shoping Complex': 'Amrutha Shopping Complex', 'Sithara Ars & Sports Club': 'Sithara Arts & Sports Club', 'City Center Thalassery': 'City Centre Thalassery', 'St.Peters Upper Primary School': "St Peter's Upper Primary School",
    "Saint John's English Church Yard": "St John's English Churchyard", "Saint John's English Church Cemetery": "St John's English Churchyard", 'St. Joseph Cathedral': 'St Joseph Cathedral',
}.items()}
# words that say what something is but not which one, and scraps nobody could recognise: no label for these
GENERIC = set('temple mosque church clinic hospital school bank kavu masjid building house shop hotel park pond institution govt mart tea rice toddy passage lotus lavanya rk thed fdg r2 s2 hi poeter'.split()) | {
    'lp school', 'govt. up school', 'juma masjid', 'jumma masjid', 'restaurent', 'restaaurent', 'restaurant', 'connecting road', 'cement and sand', 'high rise buildings', 'lawyer office', 'advocate office', 'veg market', 'link road'}
def tagname(t):
    s = nice(t.get('name:en') or t.get('name')); s = FIX.get(s.lower(), s)
    return '' if s.lower() in GENERIC else s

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

fresh = load('osm_buildings')['elements']
ORDER = os.path.join(IN, 'buildings.json.gz')
if not os.path.exists(ORDER):
    lst = []
    for e in fresh:
        t = e.get('tags', {}); g = e.get('geometry') or []
        if e['type'] != 'way' or len(g) < 4 or t.get('location') == 'underground' or str(t.get('layer', '0')).startswith('-'): continue
        r = clean_ring([P(p['lon'], p['lat']) for p in g])
        if len(r) < 3 or not 3 <= area(r) <= 60000: continue
        c = cen(r)
        if RECT[0] < c[0] < RECT[2] and RECT[1] < c[1] < RECT[3]: lst.append((math.hypot(*c), [0, 0, [v for x, z in r for v in (round(LON0 + x / KX, 7), round(LAT0 - z / KY, 7))]]))
    lst.sort(key=lambda b: b[0])           # from the town centre outwards
    with open(ORDER, 'wb') as raw, gzip.GzipFile(filename='', mode='wb', fileobj=raw, mtime=0) as f: f.write(json.dumps([b for d, b in lst], separators=(',', ':')).encode())
    print('new building list written:', len(lst))
orig = load('buildings')
B = []   # dict(pts, holes, lv, ty, nm)
for h, real, flat in orig:
    pts = [P(flat[i], flat[i + 1]) for i in range(0, len(flat), 2)]
    B.append(dict(pts=pts, holes=[], lv=(int(round(h / 3)) if real else 0), ty=0, nm=-1, c=cen(pts), a=area(pts)))
CORE = len(B)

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
    if t.get('railway') == 'station': return (3, 1, 100 if 'gate' not in t.get('name', '').lower() else 70)      # (Temple Gate is a small halt)
    if t.get('railway') == 'halt': return (3, 1, 70)
    if t.get('historic') in ('castle', 'fort'): return (11, 0, 96)
    if t.get('man_made') == 'lighthouse': return (11, 0, 76)
    if am == 'bus_station': return (3, 2, 70)
    if am == 'hospital': return (0, 0, 55)
    if am in ('college', 'university'): return (1, 1, 60)
    if am == 'school': return (1, 0, 45)
    if sh == 'mall': return (2, 1, 80)
    if sh in ('supermarket', 'department_store') or am == 'marketplace': return (2, 0, 50)
    if am == 'place_of_worship': return (4, REL.get(t.get('religion'), 0), 50)
    if to == 'hotel': return (5, 0, 42)
    if am == 'cinema': return (6, 0, 58)
    if am == 'bank': return (7, 0, 20)
    if am in ('restaurant', 'cafe', 'food_court', 'fast_food'): return (8, 1 if am == 'cafe' else 0, 14)
    if am in ('police', 'post_office', 'courthouse', 'library', 'townhall', 'planetarium'): return (9, 0, 32 if am != 'planetarium' else 60)
    if am == 'fuel': return (10, 0, 18)
    if to in ('attraction', 'museum', 'viewpoint'): return (11, 0, 72)
    if t.get('historic'): return (11, 0, 36)
    return None
KNOWN = re.compile(r'jagannath|thiruvangad|odathil|rosary|cathedral|stadium masjid', re.I)      # the town's best-known places of worship
pois = []; pseen = []
for e in sorted(q1, key=lambda e: e['type'] == 'node'):       # outlines first: they carry the better position
    t = e.get('tags', {}); pc = poi_cat(t)
    if not pc: continue
    name = tagname(t)
    if not name or len(name) < 3: continue
    if pc[0] == 3 and pc[1] == 1 and 'station' not in name.lower(): name += ' Railway Station' if pc[2] == 100 else ' Station'
    if e['type'] == 'node': x, z = P(e['lon'], e['lat'])
    else:
        g = geom(e)
        if not g: continue
        x, z = cen(g)
    if not (X0 < x < X1 and Z0 < z < Z1): continue
    cat, sub, rank = pc
    if cat == 1 and re.search(r'ground|field|court|point', name, re.I): continue
    if cat == 9 and not all(ord(ch) < 128 for ch in name): continue
    if cat == 4 and KNOWN.search(name): rank = 78
    if e['type'] != 'node': rank += 6
    key = re.sub(r'[^a-z0-9]', '', name.lower())
    # the same place is often mapped twice, as a point and as an outline, under slightly different names
    if any((k == key and math.hypot(px - x, pz - z) < 250) or (c == cat and k[:7] == key[:7] and math.hypot(px - x, pz - z) < 60) for k, px, pz, c in pseen): continue
    pseen.append((key, x, z, cat))
    pois.append([cat, nm(name), round(x), round(z), rank, sub])
    # teach the building what it is
    j = building_at(x, z)
    if j is not None:
        b = B[j]
        tymap = {0: 5, 1: 4, 2: 1, 4: 7, 5: 3, 6: 1, 7: 1, 8: 1, 9: 6, 10: 1}
        if b['ty'] == 0 and cat in tymap: b['ty'] = tymap[cat]
        if b['nm'] < 0 and cat in (0, 1, 2, 4, 5, 6, 9, 11): b['nm'] = nm(name)
# the best-known temple is mapped as its grounds; the building that carries the same name is a two-storey hall beside them
TEMPLE = 'Thiruvangad Sree Ramaswami Temple'
for b in B:
    if b['nm'] >= 0 and names[b['nm']] == TEMPLE: b['ty'], b['nm'], b['lv'] = 0, -1, 2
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
def rail_gap(x, z):
    best = 1e9
    for r in rails:
        for (ax, az), (bx, bz) in zip(r['pts'], r['pts'][1:]):
            dx = bx - ax; dz = bz - az; t = max(0, min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz or 1)))
            best = min(best, math.hypot(x - ax - dx * t, z - az - dz * t))
    return best
def buffer_line(pts, hw):
    """a ribbon of half-width hw around a line, as a closed ring"""
    left = []; right = []
    for i, (x, z) in enumerate(pts):
        a = pts[max(0, i - 1)]; b = pts[min(len(pts) - 1, i + 1)]; l = math.hypot(b[0] - a[0], b[1] - a[1]) or 1
        nx = (b[1] - a[1]) / l * hw; nz = -(b[0] - a[0]) / l * hw; left.append((x + nx, z + nz)); right.append((x - nx, z - nz))
    return left + right[::-1]
for p in plats:
    if p['closed']: continue
    gap = min(rail_gap(x, z) for x, z in p['pts'])
    p['pts'] = buffer_line(p['pts'], max(1.2, min(4.0, gap - 1.8))); p['closed'] = 1
print('rails', len(rails), 'sidings', sum(1 for r in rails if r['f'] & 2), 'platforms', len(plats))

# ================================================================ areas
AK = ['park', 'garden', 'grass', 'ground', 'pitch', 'court', 'stadium', 'wood', 'scrub', 'cemetery', 'water', 'railway', 'military', 'construction', 'nursery', 'religious', 'commercial', 'residential', 'wetland', 'beach', 'farm']
def akind(t):
    le = t.get('leisure'); lu = t.get('landuse'); na = t.get('natural')
    if na == 'water': return 'water'
    if na == 'wetland': return 'wetland'
    if na in ('beach', 'sand'): return 'beach'
    if le == 'park' or le == 'nature_reserve': return 'park'
    if le == 'garden': return 'garden'
    if le == 'pitch': return 'court' if t.get('sport') in ('tennis', 'basketball', 'badminton', 'volleyball', 'skating') else 'pitch'
    if le == 'playground': return 'ground'
    if le == 'stadium': return 'stadium'
    if lu in ('grass', 'village_green') or na == 'grassland': return 'grass'
    if lu == 'recreation_ground': return 'ground'
    if lu == 'greenfield' or na == 'scrub': return 'scrub'
    if na == 'wood' or lu == 'forest': return 'wood'
    if lu in ('cemetery', 'churchyard'): return 'cemetery'
    if lu in ('farmland', 'allotments', 'orchard', 'meadow'): return 'farm'
    if lu == 'railway': return 'railway'
    if lu == 'military': return 'military'
    if lu == 'construction': return 'construction'
    if lu == 'plant_nursery': return 'nursery'
    if lu == 'religious': return 'religious'
    if lu in ('commercial', 'retail', 'industrial', 'harbour'): return 'commercial'
    if lu == 'residential': return 'residential'
    return None
areas = []; treerows = []
def add_area(kind, name, ring, holes, src=None):
    ring = clip_poly(clean_ring(ring, 0.03), RECT)
    if len(ring) < 3 or area(ring) < 12: return
    hs = []
    for h in holes:
        h = clip_poly(clean_ring(h, 0.03), RECT)
        if len(h) >= 3 and area(h) > 6: hs.append(h)
    areas.append(dict(k=AK.index(kind), nm=nm(name), pts=ring, holes=hs, a=area(ring), src=src))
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
        add_area(kind, '' if re.search(r'road$', tagname(t), re.I) else tagname(t), g, [], ('way', e['id']))
    elif e['type'] == 'relation':
        kind = akind(t)
        if not kind: continue
        outer = [[P(p['lon'], p['lat']) for p in (m.get('geometry') or [])] for m in e.get('members', []) if m.get('role') in ('outer', '') and m.get('geometry')]
        inner = [[P(p['lon'], p['lat']) for p in (m.get('geometry') or [])] for m in e.get('members', []) if m.get('role') == 'inner' and m.get('geometry')]
        irings = join_rings(inner)
        for o in join_rings(outer):
            add_area(kind, tagname(t), o, [h for h in irings if pip(h[0][0], h[0][1], o)], ('relation', e['id']))
# water / landuse seen only in the first query
have = {(round(a['pts'][0][0]), round(a['pts'][0][1])) for a in areas}
for e in q1:
    t = e.get('tags', {})
    if e['type'] != 'way' or 'highway' in t or 'building' in t or 'railway' in t: continue
    kind = akind(t)
    g = geom(e)
    if not kind or len(g) < 4 or math.hypot(g[0][0] - g[-1][0], g[0][1] - g[-1][1]) > 0.5: continue
    n0 = len(areas); add_area(kind, tagname(t), g, [], ('way', e['id']))
    if len(areas) > n0 and (round(areas[-1]['pts'][0][0]), round(areas[-1]['pts'][0][1])) in have: areas.pop()
areas.sort(key=lambda a: -a['a'])
print('areas', len(areas), collections.Counter(AK[a['k']] for a in areas).most_common(), 'tree rows', len(treerows))

# ================================================================ rivers and the sea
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
    return 0.5 if d < 400 else min(60, 0.5 + (d - 400) / 260)
def inside_rect(r): return all(RECT[0] <= x <= RECT[2] and RECT[1] <= z <= RECT[3] for x, z in r)
rivers = []; rivpoly = []; whole = set()      # rivpoly: [outer ring, hole, ...] of water that reaches past the edge of the map
for e in q4:
    if e.get('tags', {}).get('natural') != 'water': continue
    if e['type'] == 'way': polys = [(geom(e), [])]
    else:
        side = lambda role: join_rings([[P(p['lon'], p['lat']) for p in m['geometry']] for m in e.get('members', []) if m.get('role') == role and m.get('geometry')])
        inner = side('inner'); polys = [(o, [h for h in inner if pip(h[0][0], h[0][1], o)]) for o in side('outer')]
    for o, holes in polys:
        o = simplify(clean_ring(o, 0.5), coarse) if len(o) > 3 else []
        if len(o) < 3 or area(o) < 6000 or inside_rect(o): continue
        rivpoly.append([o] + [h for h in (simplify(clean_ring(h, 0.5), coarse) for h in holes) if len(h) >= 3 and area(h) > 400]); whole.add((e['type'], e['id']))
areas = [a for a in areas if not (AK[a['k']] == 'water' and a['src'] in whole)]       # those are drawn whole, not clipped
# the coastline: pieces that follow one another (land on the left), joined into one mainland shore and the islands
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
shores.sort(key=lambda l: min(math.hypot(x, z) for x, z in l)); shore = shores[0]
if len(shores) > 1: print('other open pieces of coast ignored:', [len(l) for l in shores[1:]])
shore = simplify(shore, coarse)
islands = [r for r in (simplify(clean_ring(l, 0.3), coarse) for l in loops if len(l) > 4) if len(r) >= 3 and area(r) > (250 if math.hypot(*r[0]) < 7000 else 40000)]
print('coast: points', len(shore), 'from', [round(v / 1000, 1) for v in shore[0]], 'to', [round(v / 1000, 1) for v in shore[-1]], 'km; islands', len(islands), 'rivers reaching out', len(rivpoly))
for e in q1:
    t = e.get('tags', {})
    if e['type'] == 'way' and t.get('waterway') in ('stream', 'drain', 'canal', 'ditch'):
        if t.get('tunnel') or t.get('covered'): continue
        for part in clip_line(geom(e), RECT):
            if len(part) >= 2: rivers.append(dict(w=5 if t['waterway'] != 'canal' else 9, pts=part))
print('streams and drains', len(rivers))

# ================================================================ neighbourhoods and landmarks
PR = {'town': 0, 'suburb': 72, 'quarter': 70, 'village': 72, 'neighbourhood': 56, 'locality': 58}
locs = []
for e in q1:
    t = e.get('tags', {}); name = tagname(t); pr = PR.get(t.get('place'))
    if e['type'] != 'node' or not pr or not name or re.search(r'colony|clinic|centre', name, re.I): continue
    x, z = P(e['lon'], e['lat'])
    if X0 < x < X1 and Z0 < z < Z1: locs.append([nm(name), round(x), round(z), pr])
marks = {'fort': None, 'light': None, 'temple': None, 'mole': [], 'pier': []}      # drawn as models of their own, see src/landmarks.js
# the open court inside the fort walls (north, east, south, west corner), drawn by hand over the mapped outline: the walls
# and the two corner bastions are solid, everything within these corners is open to the sky
COURT = [(-736.2, 58.9), (-662.6, 131.8), (-700.8, 153.7), (-766.0, 86.6)]
for e in q1:
    t = e.get('tags', {}); g = geom(e)
    if t.get('historic') in ('castle', 'fort') and len(g) > 6: marks['fort'] = clean_ring(g)
    elif t.get('man_made') == 'lighthouse' and g: marks['light'] = cen(clean_ring(g))
    elif t.get('amenity') == 'place_of_worship' and 'building' not in t and tagname(t) == TEMPLE and len(clean_ring(g)) == 4:
        r = clean_ring(g); r = r if area2(r) > 0 else r[::-1]; k = min(range(4), key=lambda i: r[i][0] + r[i][1]); marks['temple'] = r[k:] + r[:k]      # corners: north-west, north-east, south-east, south-west
    elif t.get('man_made') in ('breakwater', 'pier') and len(g) > 3:
        r = clean_ring(g)
        if len(r) >= 3: marks['mole' if t['man_made'] == 'breakwater' else 'pier'].append(r)
print('neighbourhoods', len(locs), 'landmarks', {k: (len(v) if v else 0) for k, v in marks.items()})

# ================================================================ write
bx0 = min(p[0] for b in B for p in b['pts']); bx1 = max(p[0] for b in B for p in b['pts'])
bz0 = min(p[1] for b in B for p in b['pts']); bz1 = max(p[1] for b in B for p in b['pts'])
out = {
    'v': 2, 'o': [LON0, LAT0], 'k': [round(KX, 3), KY],
    'ext': [round(X0), round(Z0), round(X1), round(Z1)],
    'bext': [round(bx0), round(bz0), round(bx1), round(bz1)],
    'core': CORE,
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
    'pl': locs,
    'riv': [[r['w'], enc(r['pts'])] for r in rivers],
    'rivp': [[enc(r) for r in q] for q in rivpoly],
    'sea': {'c': enc(shore), 'i': [enc(r) for r in islands]},
    'lm': {'fort': enc(marks['fort']), 'court': enc(COURT), 'light': [round(v, 1) for v in marks['light']], 'temple': enc(marks['temple']), 'mole': [enc(r) for r in marks['mole']], 'pier': [enc(r) for r in marks['pier']]},
}
s = json.dumps(out, separators=(',', ':'), ensure_ascii=False)
open(OUT, 'w', encoding='utf-8').write(s)
print('wrote', OUT, len(s), 'bytes; names', len(names), 'building verts', sum(len(b['pts']) for b in B))
for k in ('b', 'r', 'rt', 'rail', 'a', 'p', 'pl', 'riv', 'rivp', 'sea', 'names'):
    print('  ', k, len(json.dumps(out[k], separators=(',', ':'), ensure_ascii=False)))
