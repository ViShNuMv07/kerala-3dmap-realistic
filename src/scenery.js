// Trees: parks, avenue planting along the roads, and the green that fills every open compound.
// Crowns are clusters of soft lobes near the camera, a single lobe further out and a 26-triangle stand-in in the distance
// (a wide view shows some 25,000 trees at once, so the far model decides the frame rate).
import { THREE, MAP, ctx, dec, EXT, TIER, rng, hash1, lerp, clamp } from './core.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { patch, patchDepth } from './atmo.js';
import { ROADS, roadGrid, railGrid } from './geo.js';
import { B, buildingAt } from './buildings.js';
import { AREAS, areaAt, pipA } from './ground.js';

const V_PARS = 'attribute float aLeaf;varying float vLeaf;';
const V_MAIN = `vLeaf=aLeaf;
#ifdef USE_INSTANCING
{vec3 ip=instanceMatrix[3].xyz;float rv=1.0-smoothstep(uRMinor-90.0,uRMinor,length(ip.xz));transformed*=rv;
float sw=sin(uTime*1.25+ip.x*0.05+ip.z*0.07)*0.030+sin(uTime*2.1+ip.x*0.11)*0.016;
transformed.xz+=sw*max(position.y-0.7,0.0)*aLeaf*vec2(1.0,0.6);}
#endif`;
const D_MAIN = `
#ifdef USE_INSTANCING
{vec3 ip=instanceMatrix[3].xyz;transformed*=1.0-smoothstep(uRMinor-90.0,uRMinor,length(ip.xz));}
#endif`;

const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
/** crown made of displaced lobes [x, y, z, radius, squash] plus a trunk */
function tree(lobes, detail, seed, trunkH, trunkSides) {
  const P = [], N = [], L = [], A = [];
  for (const [lx, ly, lz, lr, sy] of lobes) {
    const g = new THREE.IcosahedronGeometry(1, detail), p = g.attributes.position, s = seed * 7.31 + lx * 3.1 + lz * 5.7;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const d = 1 + 0.20 * Math.sin(2.3 * x + s) * Math.cos(2.7 * z + s * 1.7) + 0.14 * Math.sin(3.6 * y + s * 0.6 + 2 * x) + 0.09 * Math.sin(6.3 * x + s) * Math.sin(5.6 * z + s * 2.1);
      P.push(lx + x * lr * d, ly + y * lr * d * (y < 0 ? sy * 0.72 : sy), lz + z * lr * d); N.push(x, y, z);
    }
    g.dispose();
  }
  const n = P.length / 3; let cy = 0, y0 = 1e9, y1 = -1e9, rm = 0;
  for (let i = 0; i < n; i++) { cy += P[i * 3 + 1]; y0 = Math.min(y0, P[i * 3 + 1]); y1 = Math.max(y1, P[i * 3 + 1]); }
  cy /= n; for (let i = 0; i < n; i++) rm = Math.max(rm, Math.hypot(P[i * 3], P[i * 3 + 1] - cy, P[i * 3 + 2]));
  for (let i = 0; i < n; i++) {
    const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
    // blend each lobe's own normal with the direction out of the whole crown: soft, cloud-like shading
    const ox = x, oy = y - (cy - 0.4), oz = z, ol = Math.hypot(ox, oy, oz) || 1, k = 0.62;
    const nx = N[i * 3] * (1 - k) + ox / ol * k, ny = N[i * 3 + 1] * (1 - k) + oy / ol * k, nz = N[i * 3 + 2] * (1 - k) + oz / ol * k;
    const nl = Math.hypot(nx, ny, nz) || 1; N[i * 3] = nx / nl; N[i * 3 + 1] = ny / nl; N[i * 3 + 2] = nz / nl;
    L.push(1); A.push((0.40 + 0.60 * sstep(0.30, 0.95, Math.hypot(x, y - cy, z) / rm)) * (0.58 + 0.42 * sstep(y0, y0 + (y1 - y0) * 0.62, y)));
  }
  const t = new THREE.CylinderGeometry(0.065, 0.12, trunkH, trunkSides, 1, true).translate(0, trunkH / 2, 0).toNonIndexed();
  const tp = t.attributes.position, tn = t.attributes.normal;
  for (let i = 0; i < tp.count; i++) { P.push(tp.getX(i), tp.getY(i), tp.getZ(i)); N.push(tn.getX(i), tn.getY(i), tn.getZ(i)); L.push(0); A.push(1); }
  t.dispose();
  return pack(P, N, L, A);
}
function pack(P, N, L, A) {
  const g = new THREE.BufferGeometry(), n = P.length / 3, col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = A[i];
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('aLeaf', new THREE.Float32BufferAttribute(L, 1)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}
function columnar(rings) {
  let c = new THREE.CylinderGeometry(0.16, 0.6, 3.0, rings > 2 ? 8 : 6, rings).translate(0, 1.95, 0);
  const p = c.attributes.position;
  for (let i = 0; i < p.count; i++) { const y = p.getY(i), k = 1 + 0.36 * Math.sin((y - 0.45) / 3.0 * Math.PI); p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); }
  c.deleteAttribute('uv'); c = mergeVertices(c); c.computeVertexNormals(); c = c.toNonIndexed();
  const P = [], N = [], L = [], A = [], cp = c.attributes.position, cn = c.attributes.normal;
  for (let i = 0; i < cp.count; i++) { P.push(cp.getX(i), cp.getY(i), cp.getZ(i)); N.push(cn.getX(i), cn.getY(i) + 0.35, cn.getZ(i)); L.push(1); A.push(0.50 + 0.50 * clamp((cp.getY(i) - 0.4) / 2.6, 0, 1)); }
  const t = new THREE.CylinderGeometry(0.06, 0.09, 0.6, 5, 1, true).translate(0, 0.3, 0).toNonIndexed(), tp = t.attributes.position, tn = t.attributes.normal;
  for (let i = 0; i < tp.count; i++) { P.push(tp.getX(i), tp.getY(i), tp.getZ(i)); N.push(tn.getX(i), tn.getY(i), tn.getZ(i)); L.push(0); A.push(1); }
  return pack(P, N, L, A);
}

// smooth value noise for natural clumping
const hh = (a, b) => hash1((a * 73856093) ^ (b * 19349663));
function vnoise(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z), fx = x - xi, fz = z - zi, u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  return lerp(lerp(hh(xi, zi), hh(xi + 1, zi), u), lerp(hh(xi, zi + 1), hh(xi + 1, zi + 1), u), v);
}

export const TREES = [];            // [x, z, crown radius, height factor, type] per tree
/** decide where the trees stand (done before the ground is painted so each one gets a patch of shade) */
export function planTrees() {
  const rnd = rng(20260101), budget = TIER === 2 ? 30000 : TIER === 1 ? 17000 : 6500;
  const list = TREES; list.length = 0;
  const free = (x, z, m) => roadGrid.dist(x, z) > m && railGrid.dist(x, z) > 2.5 && buildingAt(x, z) < 0;
  const clear = (x, z, R) => { const q = R * 0.5; return buildingAt(x + q, z) < 0 && buildingAt(x - q, z) < 0 && buildingAt(x, z + q) < 0 && buildingAt(x, z - q) < 0; };
  const add = (x, z, R, hk, type) => { list.push([x, z, R, hk, type]); };
  const leafy = (x, z, s, colP) => {
    const r = rnd();
    if (r < colP) add(x, z, (1.9 + rnd() * 0.9) * s, 1.0 + rnd() * 0.5, 2);
    else if (r > 0.975 && s > 0.8) add(x, z, 7.5 + rnd() * 3, 0.8 + rnd() * 0.2, 1);       // a grand old banyan or peepal
    else add(x, z, (2.9 + rnd() * 2.7) * s, 0.92 + rnd() * 0.42, rnd() < 0.55 ? 0 : 1);
  };
  const clump = (x, z) => { const c = vnoise(x / 55, z / 55) * 0.6 + vnoise(x / 17 + 9, z / 17 + 4) * 0.4; return c * c * 2.6; };

  // 1. parks, gardens, woods
  const DENS = { wood: 1 / 30, park: 1 / 82, garden: 1 / 74, nursery: 1 / 46, cemetery: 1 / 150, scrub: 1 / 210, grass: 1 / 420, military: 1 / 250, religious: 1 / 200 };
  const plan = []; let total = 0;
  for (const a of AREAS) { const d = DENS[a.kind]; if (!d || a.area < 150) continue; const n = Math.min(5200, Math.floor(a.area * d)); total += n; plan.push([a, n]); }
  const kk = Math.min(1, budget * 0.36 / Math.max(1, total)), sports = ['pitch', 'court', 'stadium', 'water'];
  for (const [a, n0] of plan) {
    const n = Math.floor(n0 * kk); let got = 0, tries = 0; const b = a.bb;
    while (got < n && tries < n * 14) {
      tries++; const x = b[0] + rnd() * (b[2] - b[0]), z = b[1] + rnd() * (b[3] - b[1]);
      if (rnd() > clump(x, z) + 0.12) continue;
      if (!pipA(x, z, a.ring) || a.holes.some(h => pipA(x, z, h)) || !free(x, z, 1.8) || areaAt(x, z, sports)) continue;
      leafy(x, z, 0.9 + rnd() * 0.45, a.kind === 'wood' ? 0.06 : 0.16); got++;
    }
  }
  // 2. avenue trees along the roads
  let nRoad = 0; const capRoad = budget * 0.22;
  const along = (r, step, skip, size) => {
    const p = r.pts; let d = rnd() * step;
    for (let k = 0; k < p.length / 2 - 1; k++) {
      const ax = p[k * 2], az = p[k * 2 + 1], dx = p[k * 2 + 2] - ax, dz = p[k * 2 + 3] - az, L = Math.hypot(dx, dz); if (!L) continue;
      const ux = dx / L, uz = dz / L;
      while (d < L) {
        for (const sd of [1, -1]) {
          if (rnd() < skip) continue; const off = (r.hw + 3.4 + rnd() * 1.6) * sd, x = ax + ux * d + uz * off, z = az + uz * d - ux * off;
          if (free(x, z, 1.5) && clear(x, z, 3)) { leafy(x, z, size + rnd() * 0.3, 0.1); nRoad++; }
        }
        d += step * (0.8 + rnd() * 0.4);
      }
      d -= L;
    }
  };
  for (const r of ROADS) { if (r.main && !r.ys && nRoad < capRoad) along(r, 13, 0.32, 0.9); }
  for (const r of ROADS) { if (!r.main && !r.path && r.k < 6 && nRoad < capRoad) along(r, 26, 0.62, 0.75); }
  for (const tr of MAP.tr) { const p = dec(tr); for (let k = 0; k < p.length / 2 - 1; k++) { const ax = p[k * 2], az = p[k * 2 + 1], dx = p[k * 2 + 2] - ax, dz = p[k * 2 + 3] - az, L = Math.hypot(dx, dz); for (let d = 0; d < L; d += 8) add(ax + dx * d / L, az + dz * d / L, 2.6 + rnd(), 1.1, 0); } }
  // 3. everything else: compounds, backyards, verges
  const DC = 70, dens = new Map();
  for (const b of B) { const k = Math.floor(b.cx / DC) * 4096 + Math.floor(b.cz / DC); dens.set(k, (dens.get(k) || 0) + b.area); }
  let tries = 0; const noTree = ['pitch', 'court', 'stadium', 'water', 'ground', 'railway'];
  while (list.length < budget && tries < budget * 22) {
    tries++; const x = EXT[0] + rnd() * (EXT[2] - EXT[0]), z = EXT[1] + rnd() * (EXT[3] - EXT[1]);
    const cover = (dens.get(Math.floor(x / DC) * 4096 + Math.floor(z / DC)) || 0) / (DC * DC);
    const pr = (cover < 0.02 ? 0.30 : cover < 0.25 ? 1.0 : cover < 0.42 ? 0.55 : 0.16) * (0.18 + clump(x, z));
    if (rnd() > pr || !free(x, z, 1.6) || areaAt(x, z, noTree)) continue;
    const s = cover > 0.35 ? 0.62 + rnd() * 0.25 : 0.85 + rnd() * 0.45;
    if (!clear(x, z, 3.5 * s)) continue;
    leafy(x, z, s, 0.14);
  }
  return list;
}

const tilesT = [];
export function buildTrees() {
  const list = TREES, rnd = rng(4242);
  const hiD = TIER > 0 ? 1 : 0, sides = TIER > 0 ? 6 : 4;
  // 0 round (neem, mango), 1 spreading (banyan, rain tree), 2 columnar (ashoka)
  const LOBES = [
    [[0, 1.30, 0, 0.72, 0.95], [0.48, 1.18, 0.10, 0.52, 0.9], [-0.30, 1.15, 0.42, 0.50, 0.9], [-0.28, 1.22, -0.44, 0.52, 0.9], [0.10, 1.72, -0.05, 0.50, 0.85]],
    [[0, 1.12, 0, 0.62, 0.8], [0.62, 1.05, 0.15, 0.50, 0.72], [-0.45, 1.02, 0.52, 0.50, 0.72], [-0.42, 1.08, -0.55, 0.52, 0.72], [0.28, 1.10, -0.62, 0.46, 0.7], [0.05, 1.42, 0.05, 0.52, 0.7]],
  ];
  const hi = TIER === 0 ? null : [tree(LOBES[0], hiD, 1, 0.85, sides), tree(LOBES[1], hiD, 2, 0.8, sides), columnar(4)];
  const lo = [tree([[0, 1.36, 0, 1.0, 0.86]], hiD, 1, 0.85, 4), tree([[0, 1.14, 0, 1.12, 0.62]], hiD, 2, 0.8, 4), columnar(2)];
  const far = TIER === 0 ? null : [tree([[0, 1.36, 0, 1.0, 0.86]], 0, 1, 0.85, 3), tree([[0, 1.14, 0, 1.12, 0.62]], 0, 2, 0.8, 3), lo[2]];
  const mat = patch(new THREE.MeshLambertMaterial({ vertexColors: true }), {
    vPars: V_PARS, vMain: V_MAIN, fPars: 'varying float vLeaf;',
    fColor: `{float td=length(vWPos-cameraPosition);
 float n1=vn(vWPos.xz*1.25+vWPos.y*1.9),n2=vn(vWPos.xz*4.4+vWPos.y*5.3+7.0);
 float nz=mix(n1,n1*0.55+n2*0.45,1.0-smoothstep(50.0,260.0,td));
 vec3 lf=diffuseColor.rgb*(0.60+0.74*nz);
 lf=mix(lf,lf*vec3(1.22,1.14,0.66),smoothstep(0.60,0.90,n1)*0.45);
 diffuseColor.rgb=mix(vec3(0.085,0.062,0.045),lf,vLeaf);}`,
  });
  const dmat = patchDepth('', D_MAIN);
  const GREENS = [0x4f6a3a, 0x5a7340, 0x466238, 0x657a45, 0x52683a, 0x3f5c36, 0x6c7f48, 0x5d6f3c, 0x587a3c, 0x4a6b42].map(h => new THREE.Color(h));
  const FLOWER = [0xb8664a, 0xc9b25a, 0x9b86b4].map(h => new THREE.Color(h));
  const TS = 420, groups = new Map();
  for (const t of list) { const k = Math.floor((t[0] - EXT[0]) / TS) * 100 + Math.floor((t[1] - EXT[1]) / TS) + t[4] * 10000; let a = groups.get(k); if (!a) groups.set(k, a = []); a.push(t); }
  const o = new THREE.Object3D(), c = new THREE.Color();
  for (const [k, arr] of groups) {
    const type = Math.floor(k / 10000), im = new THREE.InstancedMesh(lo[type], mat, arr.length);
    arr.forEach((t, i) => {
      o.position.set(t[0], 0, t[1]); o.rotation.set(0, rnd() * 6.283, 0); o.scale.set(t[2], t[2] * t[3], t[2]); o.updateMatrix(); im.setMatrixAt(i, o.matrix);
      const f = rnd(); c.copy(GREENS[Math.floor(rnd() * GREENS.length)]); if (f < 0.012 && type < 2) c.lerp(FLOWER[Math.floor(rnd() * 3)], 0.5); c.multiplyScalar(0.82 + rnd() * 0.36); im.setColorAt(i, c);
    });
    im.instanceMatrix.needsUpdate = true; im.instanceColor.needsUpdate = true;
    const set = m => { m.castShadow = true; m.receiveShadow = true; m.customDepthMaterial = dmat; m.matrixAutoUpdate = false; m.computeBoundingSphere(); ctx.scene.add(m); };
    set(im);
    const tile = { lo: im, hi: null, far: null, c: im.boundingSphere.center.clone(), lod: 1 };
    const twin = g => { const h = new THREE.InstancedMesh(g, mat, arr.length); h.instanceMatrix = im.instanceMatrix; h.instanceColor = im.instanceColor; set(h); h.visible = false; return h; };
    if (hi) { tile.hi = twin(hi[type]); tile.far = twin(far[type]); }
    tilesT.push(tile);
  }
  return list.length;
}
/** pick each tile's tree model by its distance from the camera: 0 detailed, 1 single lobe, 2 distant stand-in */
export function updateTrees() {
  if (TIER === 0) return;
  const p = ctx.cam.position;
  for (const t of tilesT) {
    const d = Math.hypot(p.x - t.c.x, p.y - t.c.y, p.z - t.c.z);
    const lod = d < (t.lod === 0 ? 900 : 820) ? 0 : d < (t.lod <= 1 ? 1350 : 1250) ? 1 : 2;
    if (lod !== t.lod) { t.lod = lod; t.hi.visible = lod === 0; t.lo.visible = lod === 1; t.far.visible = lod === 2; }
  }
}
