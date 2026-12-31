#!/usr/bin/env python3
"""Fetches the photo-scanned surface materials the page uses and packs them for src/data/tex/.

    python3 tools/build_textures.py [CACHE_DIR]     (needs Pillow and an internet connection; then run: node build.mjs)

Source: Poly Haven (https://polyhaven.com), licence CC0 (public domain). For every material two pictures are written:
  NAME_c.webp   colour, with the soft self-shadowing (ambient occlusion) of the scan multiplied in
  NAME_n.webp   red and green: surface direction (normal map); blue: roughness
and tex.json lists them in layer order with their average colour, which the shaders divide out: they keep their own tint
and take only the structure from the scan.
"""
import sys, site; sys.path.append(site.getusersitepackages())
import json, os, io, tempfile, urllib.request, concurrent.futures as cf
from PIL import Image, ImageChops
HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(HERE, '..', 'src', 'data', 'tex')
CACHE = sys.argv[1] if len(sys.argv) > 1 else os.path.join(tempfile.gettempdir(), 'polyhaven-cache')
# layer name, scan, size in pixels, quality of the colour and of the direction picture
LAYERS = [('sand', 'dense_sand', 1024, 58, 66), ('asphalt', 'asphalt_04', 1024, 58, 62), ('paving', 'concrete_pavement', 1024, 55, 62), ('concrete', 'concrete_layers_02', 1024, 58, 66),
          ('plaster', 'painted_plaster_wall', 1024, 50, 62), ('grass', 'grass_ground', 1024, 50, 55), ('stone', 'marble_01', 1024, 66, 72), ('gravel', 'gravel_concrete_02', 1024, 50, 55)]
def get(u): return urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'asset-fetch/1.0'}), timeout=60).read()
def fetch(scan):
    out = {}; files = None
    for key, tag in (('Diffuse', 'd'), ('nor_gl', 'n'), ('Rough', 'r'), ('AO', 'a')):
        p = os.path.join(CACHE, f'{scan}_{tag}.jpg')
        if not os.path.exists(p):
            files = files or json.loads(get('https://api.polyhaven.com/files/' + scan)); open(p, 'wb').write(get(files[key]['1k']['jpg']['url']))
        out[tag] = Image.open(p).copy()
    return out
def lin(v): v /= 255; return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4
def pack(layer):
    name, scan, size, qc, qn = layer; m = fetch(scan)
    ao = m['a'].convert('L'); col = ImageChops.multiply(m['d'].convert('RGB'), Image.merge('RGB', (ao,) * 3)); nx, ny, _ = m['n'].convert('RGB').split(); nrm = Image.merge('RGB', (nx, ny, m['r'].convert('L')))
    if size != 1024: col = col.resize((size, size), Image.LANCZOS); nrm = nrm.resize((size, size), Image.LANCZOS)
    small = col.resize((64, 64), Image.BOX); px = list(small.getdata()); mean = [round(sum(lin(p[c]) for p in px) / len(px), 4) for c in range(3)]
    rough = [p[2] for p in nrm.resize((16, 16), Image.BOX).getdata()]
    sizes = []
    for im, tag, q in ((col, 'c', qc), (nrm, 'n', qn)):
        b = io.BytesIO(); im.save(b, 'WEBP', quality=q, method=6); open(os.path.join(OUT, f'{name}_{tag}.webp'), 'wb').write(b.getvalue()); sizes.append(len(b.getvalue()) // 1024)
    return dict(name=name, mean=mean, rough=round(sum(rough) / len(rough) / 255, 3)), sizes
if __name__ == '__main__':
    os.makedirs(CACHE, exist_ok=True); os.makedirs(OUT, exist_ok=True); total = 0; info = []
    with cf.ThreadPoolExecutor(8) as ex:
        for (d, s), l in zip(ex.map(pack, LAYERS), LAYERS): info.append(d); total += sum(s); print(f"{d['name']:9} {l[1]:22} colour {s[0]:4} KB  direction {s[1]:4} KB  mean {d['mean']} rough {d['rough']}")
    json.dump(dict(size=LAYERS[0][2], layers=info), open(os.path.join(OUT, 'tex.json'), 'w')); print('total', total, 'KB')
