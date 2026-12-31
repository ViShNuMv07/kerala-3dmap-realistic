#!/usr/bin/env python3
"""Fetches the pictures of the Earth for the opening and packs them for src/data/globe/.

    python3 tools/build_globe.py [CACHE_DIR]     (needs Pillow and an internet connection; then run: node build.mjs)

Source: NASA Blue Marble (shaded relief and sea floor, 500 m a pixel), public domain, from NASA's Global Imagery Browse
Services (https://www.earthdata.nasa.gov/gibs). Three views of growing sharpness lie on top of each other, so the picture
stays crisp while the camera dives: the whole Earth, Arabia with its neighbours, and the coast of the UAE.
globe.json lists them with their box: west, south, east, north, in degrees.
"""
import sys, site; sys.path.append(site.getusersitepackages())
import json, os, io, tempfile, urllib.request, concurrent.futures as cf
from PIL import Image
HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(HERE, '..', 'src', 'data', 'globe')
CACHE = sys.argv[1] if len(sys.argv) > 1 else os.path.join(tempfile.gettempdir(), 'blue-marble-cache')
WMS = 'https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap&SRS=EPSG:4326&STYLES=&FORMAT=image/jpeg&LAYERS=BlueMarble_ShadedRelief_Bathymetry'
# name, box, degrees a pixel of the source (one of the steps the service stores), size and quality of the result
VIEWS = [('world', (-180, -90, 180, 90), 0.03515625, (4096, 2048), 52),
         ('arabia', (33, 8, 77, 42), 0.017578125, (1760, 1360), 56),
         ('coast', (49.6, 20.8, 60.9, 29.6), 0.00439453125, (1536, 1196), 68)]
PIECE = 2048      # pixels a side of one request
def piece(name, res, box, x, y, w, h):
    p = os.path.join(CACHE, f'{name}_{x}_{y}.jpg')
    if not os.path.exists(p):
        west, north = box[0] + x * res, box[3] - y * res
        u = f'{WMS}&BBOX={west},{north - h * res},{west + w * res},{north}&WIDTH={w}&HEIGHT={h}'
        data = urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'asset-fetch/1.0'}), timeout=120).read()
        Image.open(io.BytesIO(data)).verify(); open(p, 'wb').write(data)
    return x, y, Image.open(p).convert('RGB')
def view(v):
    name, box, res, size, q = v; W, H = round((box[2] - box[0]) / res), round((box[3] - box[1]) / res); im = Image.new('RGB', (W, H))
    jobs = [(x, y, min(PIECE, W - x), min(PIECE, H - y)) for y in range(0, H, PIECE) for x in range(0, W, PIECE)]
    with cf.ThreadPoolExecutor(4) as ex:
        for x, y, part in ex.map(lambda j: piece(name, res, box, *j), jobs): im.paste(part, (x, y))
    im.resize(size, Image.LANCZOS).save(os.path.join(OUT, name + '.webp'), 'WEBP', quality=q, method=6)
    print(f'{name:8} {W}x{H} -> {size[0]}x{size[1]}  {os.path.getsize(os.path.join(OUT, name + ".webp")) // 1024} KB'); return dict(name=name, box=list(box))
if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True); os.makedirs(CACHE, exist_ok=True)
    json.dump([view(v) for v in VIEWS], open(os.path.join(OUT, 'globe.json'), 'w'), separators=(',', ':'))
