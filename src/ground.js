// The ground: a painted "macro" map (sand, paving, irrigated green, soft contact shading around every building) with
// scanned sand, paving stone and grass laid over it near the camera; car parks, lawns, courts and building sites; and all
// the water: the Gulf with its beaches, the canal, the lakes and the pools, which mirror the city.
import { THREE, MAP, ctx, dec, EXT, TIER, rng, clamp, L_REFLECT } from './core.js';
import { Earcut } from 'three/src/extras/Earcut.js';
import { patch, surf } from './atmo.js';
import { LAYER } from './textures.js';
import { ROADS } from './geo.js';
import { B } from './buildings.js';

const AK = MAP.ak;
export const AREAS = MAP.a.map(a => ({ kind: AK[a[0]], nm: a[1], ring: dec(a[2]), holes: a.slice(3).map(dec) }));
for (const a of AREAS) {
  const r = a.ring, n = r.length / 2; let s = 0, cx = 0, cz = 0, x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; s += r[i * 2] * r[j * 2 + 1] - r[j * 2] * r[i * 2 + 1]; cx += r[i * 2]; cz += r[i * 2 + 1]; x0 = Math.min(x0, r[i * 2]); x1 = Math.max(x1, r[i * 2]); z0 = Math.min(z0, r[i * 2 + 1]); z1 = Math.max(z1, r[i * 2 + 1]); }
  a.area = Math.abs(s) / 2; a.cx = cx / n; a.cz = cz / n; a.bb = [x0, z0, x1, z1];
}
// what an area is covered with: [surface, colour]. Surfaces: 1 lawn, 2 sand, 3 asphalt car park, 4 paving, 5 sports court, 6 building site, 7 dry scrub
const COVER = { park: [1, 0x5a7344], garden: [1, 0x5f7848], grass: [1, 0x66794c], pitch: [1, 0x557a42], stadium: [1, 0x557a42], cemetery: [2, 0xd2bd94], wood: [1, 0x4f653a], scrub: [7, 0xb3a679], farm: [1, 0x687a4c], ground: [2, 0xcdb48a], sand: [2, 0xd6c096],
  beach: [2, 0xe6d6b4], construction: [6, 0xc2a77e], parking: [3, 0x8b8a88], court: [5, 0x4f7d8c], plaza: [4, 0xcfc6b6] };
const ZONE = { residential: ['#c9b590', 0.35], commercial: ['#bdb3a1', 0.85], industrial: ['#b6aa94', 0.7], religious: ['#cfc2a8', 0.9], construction: ['#c2a77e', 0], plaza: ['#cfc6b6', 1], parking: ['#9b9890', 1] };

// ---------------------------------------------------------------- the sea and the shore
// The coast comes as one line running from north-east to south-west with the land on its left; closing it far out in the
// north-west gives the sea. SHORE keeps the line itself, islands follow as closed rings (the canal makes the whole Bur
// Dubai side one of them).
const FAR = 60000, SEA = (() => {
  const c = dec(MAP.sea.c), n = c.length, ring = new Float32Array(n + 6);
  ring.set(c); ring.set([-FAR, c[n - 1], -FAR, -FAR, c[0], -FAR], n);
  return { shore: c, ring, isles: MAP.sea.i.map(dec) };
})();
// Two grids over the map and a strip around it. WET: 1 = sea and canal, 2 = lake or pool (used to keep trees and beach
// sand out of the water). The other one becomes a texture for the water shader: how far it is to the beach, how open the
// water is (half at the beach, little in the canal, one far out), and how far it is to the harbour moles.
const GM = 900, GX = EXT[0] - GM, GZ = EXT[1] - GM, GW = EXT[2] - EXT[0] + 2 * GM, GH = EXT[3] - EXT[1] + 2 * GM, GN = 1536, WET = new Uint8Array(GN * GN);
function fillGrid(rings, val) {              // even-odd fill of one polygon and its holes
  const cx = GW / GN, cz = GH / GN; let z0 = 1e9, z1 = -1e9;
  for (let i = 1; i < rings[0].length; i += 2) { z0 = Math.min(z0, rings[0][i]); z1 = Math.max(z1, rings[0][i]); }
  for (let j = Math.max(0, Math.floor((z0 - GZ) / cz)); j < Math.min(GN, Math.ceil((z1 - GZ) / cz)); j++) {
    const z = GZ + (j + 0.5) * cz, xs = [];
    for (const r of rings) for (let i = 0, k = r.length - 2; i < r.length; k = i, i += 2) { const a = r[i + 1], b = r[k + 1]; if ((a > z) !== (b > z)) xs.push(r[i] + (r[k] - r[i]) * (z - a) / (b - a)); }
    xs.sort((a, b) => a - b);
    for (let q = 0; q + 1 < xs.length; q += 2) for (let i = Math.max(0, Math.ceil((xs[q] - GX) / cx - 0.5)), e = Math.min(GN - 1, Math.floor((xs[q + 1] - GX) / cx - 0.5)); i <= e; i++) WET[j * GN + i] = val;
  }
}
fillGrid([SEA.ring, ...SEA.isles], 1);
for (const a of AREAS) if (a.kind === 'water' || a.kind === 'pool') fillGrid([a.ring, ...a.holes], 2);
/** nothing may be planted inside this ring: something is built there that the list of buildings does not have */
export const keepClear = ring => fillGrid([ring], 3);
/** 0 = dry land, 1 = sea or canal, 2 = lake or pool, 3 = built over */
export function wetAt(x, z) { const i = Math.floor((x - GX) / GW * GN), j = Math.floor((z - GZ) / GH * GN); return i < 0 || j < 0 || i >= GN || j >= GN ? 0 : WET[j * GN + i]; }
/** the shore near the map in short pieces [ax, az, bx, bz]: beach where it faces the open sea, a quay everywhere else */
export const BEACH = [], QUAY = [];
for (const line of [SEA.shore, ...SEA.isles.map(r => { const c = new Float32Array(r.length + 2); c.set(r); c.set([r[0], r[1]], r.length); return c; })]) {
  for (let i = 2; i < line.length; i += 2) {
    const ax = line[i - 2], az = line[i - 1], bx = line[i], bz = line[i + 1], L = Math.hypot(bx - ax, bz - az);
    if (!L || Math.max(ax, bx) < GX || Math.min(ax, bx) > GX + GW || Math.max(az, bz) < GZ || Math.min(az, bz) > GZ + GH) continue;
    const ox = -(bz - az) / L, oz = (bx - ax) / L, open = t => { const x = ax + (bx - ax) * t, z = az + (bz - az) * t; return [60, 200, 420].every(o => { const px = x + ox * o, pz = z + oz * o; return px < GX || pz < GZ || wetAt(px, pz) === 1; }); };
    const n = Math.max(1, Math.round(L / 20)); let s = 0, was = open(0.5 / n);
    for (let k = 1; k <= n; k++) { const now = k < n ? open((k + 0.5) / n) : !was; if (now !== was) { (was ? BEACH : QUAY).push([ax + (bx - ax) * s / n, az + (bz - az) * s / n, ax + (bx - ax) * k / n, az + (bz - az) * k / n]); s = k; was = now; } }
  }
}
const SURF = 110;                            // metres from the beach over which the distance is recorded
function shoreTexture() {
  const N = TIER === 0 ? 512 : 1024, cx = GW / N, cz = GH / N, d2 = new Float32Array(N * N).fill(SURF * SURF), m2 = new Float32Array(N * N).fill(SURF * SURF);
  const mark = (d2, ax, az, bx, bz) => {
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - SURF - GX) / cx)), i1 = Math.min(N - 1, Math.ceil((Math.max(ax, bx) + SURF - GX) / cx)), j0 = Math.max(0, Math.floor((Math.min(az, bz) - SURF - GZ) / cz)), j1 = Math.min(N - 1, Math.ceil((Math.max(az, bz) + SURF - GZ) / cz));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = GX + (i + 0.5) * cx - ax, z = GZ + (j + 0.5) * cz - az, t = clamp((x * dx + z * dz) / l2, 0, 1), q = (x - dx * t) ** 2 + (z - dz * t) ** 2;
      if (q < d2[j * N + i]) d2[j * N + i] = q;
    }
  };
  for (const s of BEACH) mark(d2, ...s);
  for (const m of MAP.lm.mole) { const r = dec(m); for (let i = 0, k = r.length - 2; i < r.length; k = i, i += 2) mark(m2, r[k], r[k + 1], r[i], r[i + 1]); }
  // openness: the sea mask blurred over some 250 m (two passes of a running mean each way)
  let a = new Float32Array(N * N), b = new Float32Array(N * N); const q = GN / N, R = Math.round(62 / cx);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) a[j * N + i] = WET[Math.floor((j + 0.5) * q) * GN + Math.floor((i + 0.5) * q)] === 1 ? 1 : 0;
  const blur = (st, ln, R) => { for (let l = 0; l < N; l++) { const o = l * ln; let s = 0; for (let i = -R; i <= R; i++) s += a[o + clamp(i, 0, N - 1) * st]; for (let i = 0; i < N; i++) { b[o + i * st] = s / (2 * R + 1); s += a[o + Math.min(N - 1, i + R + 1) * st] - a[o + Math.max(0, i - R) * st]; } } const t = a; a = b; b = t; };
  for (let p = 0; p < 2; p++) { blur(1, N, R); blur(N, 1, R); }
  const open = a, px = new Uint8Array(N * N * 4), R2 = Math.max(1, Math.round(16 / cx));
  // the farther out, the more the lines of equal distance are rounded off: surf does not copy every corner of the beach
  a = d2.map(Math.sqrt); b = new Float32Array(N * N); const sharp = a.slice(); for (let p = 0; p < 2; p++) { blur(1, N, R2); blur(N, 1, R2); }
  for (let i = 0; i < N * N; i++) { const w = clamp((sharp[i] - 6) / 26, 0, 1); px[i * 4] = (sharp[i] + (a[i] - sharp[i]) * w) / SURF * 255; px[i * 4 + 1] = open[i] * 255; px[i * 4 + 2] = Math.sqrt(m2[i]) / SURF * 255; px[i * 4 + 3] = 255; }
  const t = new THREE.DataTexture(px, N, N, THREE.RGBAFormat); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
}

/** two pictures from above: the colour of the ground, and what it is made of (red = paving, green = grass) */
function macroTexture(trees) {
  const S = TIER >= 2 ? 4096 : 2048, M = 300, gx0 = EXT[0] - M, gz0 = EXT[1] - M, gw = EXT[2] - EXT[0] + 2 * M, gh = EXT[3] - EXT[1] + 2 * M, rnd = rng(77);
  const cv = document.createElement('canvas'); cv.width = cv.height = S; const c = cv.getContext('2d');
  const Q = S / 2, mk = document.createElement('canvas'); mk.width = mk.height = Q; const m = mk.getContext('2d'); m.fillStyle = '#000'; m.fillRect(0, 0, Q, Q);
  const poly = (g, r, fx, fz) => { g.moveTo(fx(r[0]), fz(r[1])); for (let i = 2; i < r.length; i += 2) g.lineTo(fx(r[i]), fz(r[i + 1])); g.closePath(); };
  const X = x => (x - gx0) / gw * S, Z = z => (z - gz0) / gh * S, k = S / gw, mx = x => (x - gx0) / gw * Q, mz = z => (z - gz0) / gh * Q, kq = Q / gw;
  // --- soft layer at low resolution: sand of changing colour, paler and paved where the town is dense
  const Lr = 512, lo = document.createElement('canvas'); lo.width = lo.height = Lr; const l = lo.getContext('2d'), lx = x => (x - gx0) / gw * Lr, lz = z => (z - gz0) / gh * Lr;
  l.fillStyle = '#cbb48b'; l.fillRect(0, 0, Lr, Lr);
  for (let i = 0; i < 900; i++) {
    const x = rnd() * Lr, z = rnd() * Lr, r = 5 + rnd() * 26, g = l.createRadialGradient(x, z, 0, x, z, r), d = rnd();
    g.addColorStop(0, d < 0.4 ? 'rgba(176,142,98,0.20)' : d < 0.75 ? 'rgba(236,222,190,0.22)' : 'rgba(150,132,104,0.16)'); g.addColorStop(1, 'rgba(0,0,0,0)'); l.fillStyle = g; l.fillRect(x - r, z - r, r * 2, r * 2);
  }
  for (const a of AREAS) { const q = ZONE[a.kind]; if (!q) continue; l.beginPath(); poly(l, a.ring, lx, lz); l.fillStyle = q[0]; l.globalAlpha = 0.6; l.fill(); if (q[1]) { m.beginPath(); poly(m, a.ring, mx, mz); m.fillStyle = 'rgb(' + Math.round(q[1] * 255) + ',0,0)'; m.fill(); } }
  l.globalAlpha = 1;
  const DC = 60, dens = new Map();
  for (const b of B) { if (b.y0 > 0.5) continue; const q = Math.floor(b.cx / DC) * 4096 + Math.floor(b.cz / DC); dens.set(q, (dens.get(q) || 0) + b.area * (b.h > 34 ? 2.2 : 1)); }
  m.globalCompositeOperation = 'lighter';
  for (const [q, area] of dens) {
    const x = (Math.floor(q / 4096) + 0.5) * DC, z = ((q % 4096 + 4096) % 4096) * DC, zz = (z > 2048 * DC ? z - 4096 * DC : z) + DC / 2, a = Math.min(1, area / (DC * DC) * 1.5);
    for (const [g2, px, pz, r, col] of [[l, lx(x), lz(zz), DC * 1.5 / gw * Lr, '188,178,162'], [m, mx(x), mz(zz), DC * 1.4 * kq, '235,0,0']]) { const g = g2.createRadialGradient(px, pz, 0, px, pz, r); g.addColorStop(0, 'rgba(' + col + ',' + (a * 0.75).toFixed(3) + ')'); g.addColorStop(1, 'rgba(' + col + ',0)'); g2.fillStyle = g; g2.fillRect(px - r, pz - r, r * 2, r * 2); }
  }
  m.globalCompositeOperation = 'source-over';
  c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high'; c.drawImage(lo, 0, 0, S, S);
  c.lineCap = c.lineJoin = m.lineCap = m.lineJoin = 'round';
  // things that overlap themselves are painted solid on a layer of their own first, then laid over with one opacity
  const H = S / 2, ly = document.createElement('canvas'); ly.width = ly.height = H; const a = ly.getContext('2d'), kh = H / gw, hx = x => (x - gx0) / gw * H, hz = z => (z - gz0) / gh * H;
  a.lineCap = 'round'; a.lineJoin = 'round';
  const layer = (alpha, draw) => { a.clearRect(0, 0, H, H); draw(); c.globalAlpha = alpha; c.drawImage(ly, 0, 0, S, S); c.globalAlpha = 1; };
  const lines = (g, list, fx, fz) => { g.beginPath(); for (const s of list) { g.moveTo(fx(s[0]), fz(s[1])); g.lineTo(fx(s[2]), fz(s[3])); } g.stroke(); };
  // the beach: pale sand, wet and darker at the water's edge
  for (const [w, colr, alpha] of [[110, '#dcc9a2', 0.6], [70, '#e8dabb', 0.8], [9, '#b9a27c', 0.7]]) layer(alpha, () => { a.strokeStyle = colr; a.lineWidth = Math.max(1, w * kh); lines(a, BEACH, hx, hz); });
  m.strokeStyle = '#000'; m.lineWidth = 80 * kq; lines(m, BEACH, mx, mz);
  // the promenade along the canal
  layer(0.9, () => { a.strokeStyle = '#d2c8b6'; a.lineWidth = 26 * kh; lines(a, QUAY, hx, hz); });
  m.strokeStyle = '#f00'; m.lineWidth = 26 * kq; lines(m, QUAY, mx, mz);
  // paved margins and pavements along every street
  for (const [w, rgb] of [[9, 'rgba(196,186,168,0.75)']]) { c.strokeStyle = rgb; m.strokeStyle = 'rgba(255,0,0,0.85)'; for (const r of ROADS) { if (r.path) continue; const p = r.pts, e = r.main ? w : 3.5; for (const [g, fx, fz, kk] of [[c, X, Z, k], [m, mx, mz, kq]]) { g.beginPath(); g.moveTo(fx(p[0]), fz(p[1])); for (let i = 2; i < p.length; i += 2) g.lineTo(fx(p[i]), fz(p[i + 1])); g.lineWidth = (r.hw * 2 + e) * kk; g.stroke(); } } }
  // towers and big blocks stand on paved ground, villas and sheds on sand
  { const big = B.filter(b => b.y0 < 6 && b.ty !== 9 && b.ty !== 10 && (b.h > 26 || b.area > 1800)), ring = (g, w, fx, fz) => { g.lineWidth = w; for (let i = 0; i < big.length; i += 100) { g.beginPath(); for (let j = i; j < Math.min(big.length, i + 100); j++) poly(g, big[j].ring, fx, fz); g.stroke(); } };
    for (const [w, alpha] of [[44, 0.35], [26, 0.70]]) { layer(alpha, () => { a.strokeStyle = '#c4bbab'; ring(a, w * kh, hx, hz); }); m.strokeStyle = 'rgba(255,0,0,' + alpha + ')'; ring(m, w * kq, mx, mz); } }
  // lawns and shrubs in the compounds and around the towers
  {
    const soft = ['92,122,56', '104,132,64', '84,110,50', '122,138,76'].map(h => { const q = document.createElement('canvas'); q.width = q.height = 32; const g = q.getContext('2d'), r = g.createRadialGradient(16, 16, 0, 16, 16, 16); r.addColorStop(0, 'rgba(' + h + ',0.75)'); r.addColorStop(0.65, 'rgba(' + h + ',0.45)'); r.addColorStop(1, 'rgba(' + h + ',0)'); g.fillStyle = r; g.fillRect(0, 0, 32, 32); return q; });
    const gm = document.createElement('canvas'); gm.width = gm.height = 32; { const g = gm.getContext('2d'), r = g.createRadialGradient(16, 16, 0, 16, 16, 16); r.addColorStop(0, 'rgba(0,255,0,0.9)'); r.addColorStop(1, 'rgba(0,255,0,0)'); g.fillStyle = r; g.fillRect(0, 0, 32, 32); }
    for (let i = 0, n = TIER >= 2 ? 26000 : 12000; i < n; i++) {
      const b = B[Math.floor(rnd() * B.length)]; if (b.y0 > 0.5 || b.ty === 9 || b.ty === 10) continue; const t = rnd() * 6.283, d = Math.sqrt(b.area) * 0.6 + 2 + rnd() * 9, x = b.cx + Math.cos(t) * d, z = b.cz + Math.sin(t) * d; if (wetAt(x, z)) continue;
      const w = 1.6 + rnd() * rnd() * 6; c.drawImage(soft[i % 4], X(x) - w * k, Z(z) - w * k, w * 2 * k, w * 2 * k); m.drawImage(gm, mx(x) - w * kq, mz(z) - w * kq, w * 2 * kq, w * 2 * kq);
    }
  }
  // contact shading: every footprint casts a soft dark skirt on the ground
  a.strokeStyle = '#1a130a'; a.fillStyle = '#1a130a';
  for (const [w, alpha] of TIER >= 2 ? [[9, 0.07], [4, 0.10]] : [[13, 0.10], [7.5, 0.12], [3.5, 0.15]]) layer(alpha, () => {
    a.lineWidth = Math.max(1.2, w * kh);
    for (let i = 0; i < B.length; i += 120) { a.beginPath(); for (let j = i; j < Math.min(B.length, i + 120); j++) if (B[j].y0 < 6) poly(a, B[j].ring, hx, hz); a.stroke(); a.fill(); }
  });
  if (trees && trees.length) {              // shade and damp soil under every crown
    const sp = document.createElement('canvas'); sp.width = sp.height = 64; const sg = sp.getContext('2d'), gr = sg.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(48,50,26,0.36)'); gr.addColorStop(0.55, 'rgba(48,50,26,0.22)'); gr.addColorStop(1, 'rgba(48,50,26,0)'); sg.fillStyle = gr; sg.fillRect(0, 0, 64, 64);
    for (const t of trees) { const r = Math.max(1.5, t[2] * 1.1 * k); c.drawImage(sp, X(t[0]) - r, Z(t[1]) - r, r * 2, r * 2); }
  }
  const tex = (cv, srgb) => { const t = new THREE.CanvasTexture(cv); t.flipY = false; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = Math.min(TIER === 3 ? 16 : 8, ctx.renderer.capabilities.getMaxAnisotropy()); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t; };
  return { t: tex(cv, true), m: tex(mk, false), org: new THREE.Vector2(gx0, gz0), size: new THREE.Vector2(gw, gh) };
}

export let waterMesh = null;           // the sea, the canal, lakes and pools
/** car parks for traffic.js to fill: centre, direction of the rows, half sizes */
export const PARKS = [];
/** the box around a ring, turned to its longest side: [cx, cz, ux, uz, half length, half depth] */
export function boxOf(r) {
  const n = r.length / 2; let bl = 0, ux = 1, uz = 0; for (let i = 0; i < n; i++) { const j = (i + 1) % n, dx = r[j * 2] - r[i * 2], dz = r[j * 2 + 1] - r[i * 2 + 1], l = Math.hypot(dx, dz); if (l > bl) { bl = l; ux = dx / l; uz = dz / l; } }
  let a0 = 1e9, a1 = -1e9, c0 = 1e9, c1 = -1e9; for (let i = 0; i < n; i++) { const a = r[i * 2] * ux + r[i * 2 + 1] * uz, c = -r[i * 2] * uz + r[i * 2 + 1] * ux; a0 = Math.min(a0, a); a1 = Math.max(a1, a); c0 = Math.min(c0, c); c1 = Math.max(c1, c); }
  const a = (a0 + a1) / 2, c = (c0 + c1) / 2; return [a * ux - c * uz, a * uz + c * ux, ux, uz, (a1 - a0) / 2, (c1 - c0) / 2];
}
export const BAY = { w: 2.6, d: 5.2, aisle: 6.4 };          // parking bays: width, depth, and the lane between two rows

export function buildGround(trees) {
  const mac = macroTexture(trees), PER = 2 * BAY.d + BAY.aisle;
  const gm = patch(surf({ color: 0xffffff }), {
    uniforms: { uMacro: { value: mac.t }, uMask: { value: mac.m }, uMOrg: { value: mac.org }, uMSize: { value: mac.size } }, noEnv: true,
    fPars: `uniform sampler2D uMacro,uMask;uniform vec2 uMOrg,uMSize;
float gFarLit=0.0,gIns=1.0,gR=1.0;vec2 gS=vec2(0.0);
float fbox(vec2 p,vec2 lo,vec2 hi,float w){vec2 a=smoothstep(lo-w,lo+w,p)*(1.0-smoothstep(hi-w,hi+w,p));return a.x*a.y;}
// beyond the mapped streets the city carries on as painted villa quarters, wide roads and open desert
vec3 farLand(vec2 p){
 float dens=smoothstep(0.40,0.62,fbm3(p*0.00042+3.1))*(1.0-smoothstep(9000.0,17000.0,length(p)));
 vec3 sand=mix(vec3(0.50,0.36,0.20),vec3(0.62,0.48,0.30),vn(p*0.0023))*(0.86+0.28*vn(p*0.013+3.0));
 float dune=vn(vec2(p.x*0.0035+p.y*0.0016,p.y*0.0011-p.x*0.0004)*3.0);sand*=0.86+0.26*dune;
 mat2 R=mat2(0.70,-0.714,0.714,0.70);vec2 pr=R*p,q=pr/26.0,bl=pr/vec2(210.0,130.0),bf=abs(fract(bl)-0.5);
 vec2 sdr=R*uSunDir.xz;float fw=max(fwidth(q.x),fwidth(q.y)),fb=max(fwidth(bl.x),fwidth(bl.y));
 float road=max(smoothstep(0.462-fb,0.462+fb,bf.x),smoothstep(0.445-fb,0.445+fb,bf.y));road=mix(road,0.17,clamp(fb*4.0-0.6,0.0,1.0));
 float green=smoothstep(0.62,0.80,vn(p*0.021+11.0))*dens;
 vec3 c=mix(sand,vec3(0.42,0.36,0.28),dens*0.6);c=mix(c,vec3(0.10,0.15,0.045),green*0.55);
 vec3 flat_=mix(c,vec3(0.60,0.54,0.45),dens*0.30);flat_=mix(flat_,vec3(0.27,0.24,0.20),road*dens*0.75);
 float vis=clamp(1.15-fw*1.6,0.0,1.0),avg=dens*0.34;if(vis<=0.0){gFarLit=avg*0.03;return flat_;}
 vec2 ci=floor(q),cf=fract(q);float r1=h21(ci),r2=h21(ci+19.7);
 vec2 lo=vec2(0.12+0.18*r2,0.12+0.18*fract(r2*7.3)),hi=vec2(0.90-0.18*fract(r1*5.1),0.90-0.18*fract(r1*9.7));
 float has=step(1.0-dens*0.86,r1)*(1.0-step(0.5,road)),inb=fbox(cf,lo,hi,fw);
 vec2 so=clamp(sdr/max(uSunDir.y,0.25)*0.22,-0.3,0.3);float shd=fbox(cf+so,lo,hi,fw)*(1.0-inb);
 vec3 roof=mix(vec3(0.62,0.56,0.47),vec3(0.78,0.75,0.69),fract(r1*13.7));if(r2>0.9)roof=vec3(0.42,0.17,0.10);
 vec3 cn=mix(c,vec3(0.27,0.24,0.20),road*dens*0.75)*(1.0-0.5*shd*has);cn=mix(cn,roof,has*inb);
 float dot_=smoothstep(0.16,0.05,length(cf-vec2(0.3+0.4*r2,0.3+0.4*fract(r1*3.7))))*step(0.35,fract(r1*31.7))*has;
 gFarLit=mix(avg*0.03,dot_*0.6,vis);return mix(flat_,cn,vis);
}`,
    fEmis: 'totalEmissiveRadiance+=vec3(1.0,0.72,0.42)*gFarLit*(1.0-gIns)*uLamp*1.8;',
    fColor: `{vec2 muv=(vWPos.xz-uMOrg)/uMSize,p=vWPos.xz;vec3 mc=texture2D(uMacro,clamp(muv,0.0,1.0)).rgb;vec2 mk=texture2D(uMask,clamp(muv,0.0,1.0)).rg;
 float ins=smoothstep(0.0,0.07,min(min(muv.x,1.0-muv.x),min(muv.y,1.0-muv.y)));gIns=ins;vec3 g=ins<0.999?mix(farLand(p),mc,ins):mc;
 float d=length(vWPos-cameraPosition),nk=1.0-smoothstep(90.0,620.0,d);float patchy=vn(p*0.035)*0.6+vn(p*0.11)*0.4;g*=0.90+0.20*patchy;
 if(nk>0.0){float pv=mk.r*ins,gr=mk.g*ins,k2=smoothstep(0.3,0.7,vn(p*0.05+4.0));
  vec3 t=texC2(${LAYER.sand},p/3.1,k2);vec3 n=texN2(${LAYER.sand},p/3.1,k2);
  if(pv>0.02){float e=smoothstep(0.30,0.62,pv+(t.r-1.0)*0.25);t=mix(t,texC(${LAYER.paving},p/3.6),e);n=mix(n,texN(${LAYER.paving},p/3.6),e);}
  if(gr>0.02){float e=smoothstep(0.25,0.60,gr+(t.g-1.0)*0.2);t=mix(t,texC2(${LAYER.grass},p/2.4,k2),e);n=mix(n,texN2(${LAYER.grass},p/2.4,k2),e);}
  g*=mix(vec3(1.0),t,0.85*nk);gS=n.xy*nk;gR=n.z;}
 diffuseColor.rgb=g;}`,
    fRough: 'roughnessFactor=clamp(0.94*gR,0.5,1.0);', fNorm: 'gN=normalize(gN+vec3(gS.x,0.0,gS.y)*0.9);',
  });
  const reflect = m => { m.layers.enable(L_REFLECT); return m; };
  const ground = reflect(new THREE.Mesh(new THREE.PlaneGeometry(90000, 90000).rotateX(-Math.PI / 2), gm));
  ground.receiveShadow = true; ground.matrixAutoUpdate = false; ground.renderOrder = -10; ctx.scene.add(ground);

  // ---- areas with a surface of their own
  const pos = [], col = [], cov = [], idx = [], wpos = [], widx = [], sea = [], c = new THREE.Color();
  const addPoly = (ring, holes, y, P, I, each) => {
    let flat = ring; const hi = [];
    if (holes.length) { flat = Array.from(ring); for (const h of holes) { hi.push(flat.length / 2); for (const v of h) flat.push(v); } }
    const tr = Earcut.triangulate(flat, hi, 2), base = P.length / 3; if (!tr.length) return;
    for (let i = 0; i < flat.length; i += 2) { P.push(flat[i], y, flat[i + 1]); if (each) each(flat[i], flat[i + 1]); }
    const a = tr[0], b = tr[1], d = tr[2];
    const up = (flat[b * 2 + 1] - flat[a * 2 + 1]) * (flat[d * 2] - flat[a * 2]) - (flat[b * 2] - flat[a * 2]) * (flat[d * 2 + 1] - flat[a * 2 + 1]) > 0;
    for (let i = 0; i < tr.length; i += 3) I.push(base + tr[i], base + tr[i + (up ? 1 : 2)], base + tr[i + (up ? 2 : 1)]);
  };
  // the sea and the canal first, then lakes and pools: one mesh, told apart by the attribute aSea
  const kind = v => () => sea.push(v);
  addPoly(SEA.ring, SEA.isles, 0.05, wpos, widx, kind(1));
  for (const a of AREAS) {
    if (a.kind === 'water' || a.kind === 'pool') { addPoly(a.ring, a.holes, 0.06, wpos, widx, kind(a.kind === 'pool' || a.area < 900 ? 2 : 0)); continue; }
    const g = COVER[a.kind]; if (!g) continue; c.setHex(g[1]); const f = boxOf(a.ring), x0 = f[0] - f[2] * f[4] + f[3] * f[5], z0 = f[1] - f[3] * f[4] - f[2] * f[5];
    if (g[0] === 3) PARKS.push({ f, a });
    addPoly(a.ring, a.holes, g[0] === 2 || g[0] === 6 || g[0] === 7 ? 0.02 : 0.04, pos, idx, (x, z) => { col.push(c.r, c.g, c.b); const dx = x - x0, dz = z - z0; cov.push(g[0], dx * f[2] + dz * f[3], -dx * f[3] + dz * f[2]); });
  }
  const mk = (P, I, mat, attr) => {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    for (const k in attr) g.setAttribute(k, new THREE.Float32BufferAttribute(attr[k][0], attr[k][1]));
    const n = new Float32Array(P.length); for (let i = 1; i < n.length; i += 3) n[i] = 1; g.setAttribute('normal', new THREE.BufferAttribute(n, 3));
    g.setIndex(I); const m = new THREE.Mesh(g, mat); m.receiveShadow = true; m.matrixAutoUpdate = false; m.frustumCulled = false; ctx.scene.add(m); return m;
  };
  const areaMat = patch(surf({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), {
    reveal: 'uRMinor', noEnv: true, vPars: 'attribute vec3 aCov;varying vec3 vCov;', vMain: 'vCov=aCov;',
    fPars: 'varying vec3 vCov;vec2 gS=vec2(0.0);float gR=1.0;float ln(float x,float w,float a){return 1.0-smoothstep(w*0.5-a,w*0.5+a,abs(x));}',
    fColor: `{float d=length(vWPos-cameraPosition),nk=1.0-smoothstep(90.0,620.0,d),cl=floor(vCov.x+0.5);vec2 p=vWPos.xz,q=vCov.yz;vec3 g=diffuseColor.rgb;float k2=smoothstep(0.3,0.7,vn(p*0.05+4.0));
 g*=0.86+0.28*vn(p*0.045);
 int l=cl==1.0||cl==7.0?${LAYER.grass}:cl==3.0?${LAYER.asphalt}:cl==4.0?${LAYER.paving}:cl==5.0?${LAYER.concrete}:${LAYER.sand};float sc=cl==3.0?4.0:cl==1.0?2.4:3.3;
 if(cl==1.0)g=mix(g,g*vec3(1.16,1.04,0.70),smoothstep(0.52,0.85,vn(p*0.03+31.0))*0.5);
 if(cl==3.0)g*=0.56;
 if(cl==6.0){float w=vn(p*0.12)*0.6+vn(p*0.4)*0.4;g=mix(g,g*0.62,smoothstep(0.5,0.75,w)*0.6);}
 if(nk>0.0){g*=mix(vec3(1.0),texC2(l,p/sc,k2),0.85*nk);vec3 n=texN2(l,p/sc,k2);gS=n.xy*nk;gR=n.z;}
 vec2 aw=fwidth(q);float a=max(aw.x,aw.y);
 if(cl==3.0&&a<1.2){float y=mod(q.y,${PER.toFixed(2)}),r=min(y,${PER.toFixed(2)}-y),k=1.0-smoothstep(0.25,1.2,a);          // bays on both sides of a lane
  float b=ln(abs(fract(q.x/${BAY.w.toFixed(2)}+0.5)-0.5)*${BAY.w.toFixed(2)},0.11,a*0.7)*step(r,${BAY.d.toFixed(2)});b=max(b,ln(r,0.13,a*0.7));g=mix(g,vec3(0.62),b*k*0.75);
  g*=1.0-0.35*smoothstep(0.55,0.8,vn(p*vec2(0.9,0.9)))*step(r,${BAY.d.toFixed(2)})*0.6;}
 if(cl==5.0)g=mix(g,vec3(0.75),0.0);
 diffuseColor.rgb=g;}`,
    fRough: 'roughnessFactor=clamp(0.92*gR,0.45,1.0);', fNorm: 'gN=normalize(gN+vec3(gS.x,0.0,gS.y)*0.9);',
  });
  reflect(mk(pos, idx, areaMat, { color: [col, 3], aCov: [cov, 3] })).renderOrder = -8;

  // Water is always there: unlike the town it does not appear with the building animation. It is drawn before the
  // ground, so the ground underneath costs nothing.
  const waterMat = patch(new THREE.MeshLambertMaterial({ color: 0xffffff, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), {
    uniforms: { uShore: { value: shoreTexture() }, uShoreRect: { value: new THREE.Vector4(GX, GZ, GW, GH) } }, tex: false,
    vPars: 'attribute float aSea;varying float vSea;', vMain: 'vSea=aSea;',
    fPars: 'uniform sampler2D uShore;uniform vec4 uShoreRect;varying float vSea;uniform sampler2D uMirror;uniform float uMirrorOn;uniform vec2 uRes;uniform float uLite;float gFoam=0.0,gOpen=0.0,gPool=0.0;',
    fColor: `{vec2 p=vWPos.xz,uv=(p-uShoreRect.xy)/uShoreRect.zw,ed=min(uv,1.0-uv);float ins=smoothstep(0.0,0.05,min(ed.x,ed.y)),isSea=step(0.5,vSea)*step(vSea,1.5);gPool=step(1.5,vSea);
 vec3 sh=texture2D(uShore,clamp(uv,0.0,1.0)).rgb;gOpen=mix(isSea,sh.g,ins)*isSea;float dist=sh.r*${SURF.toFixed(1)},mole=sh.b*${SURF.toFixed(1)},aa=max(fwidth(p.x),fwidth(p.y));
 vec3 w=mix(vec3(0.026,0.100,0.105),vec3(0.055,0.270,0.265),smoothstep(0.25,0.60,gOpen));          // canal, turquoise over the white sand,
 w=mix(w,vec3(0.010,0.085,0.135),smoothstep(0.62,1.0,gOpen));                                       // deep blue farther out
 if(vSea<0.5)w=vec3(0.030,0.190,0.215);                                                             // the lake at the foot of the tower
 w*=0.84+0.32*vn(p*vec2(0.0021,0.0013)+7.0);
 if(gPool>0.5){float ca=pow(1.0-abs(vn(p*1.6+uTime*0.35)-vn(p*1.7-uTime*0.3+5.0))*2.2,6.0);w=vec3(0.06,0.42,0.52)*(0.85+0.5*max(ca,0.0)*(1.0-smoothstep(0.1,0.6,aa)));}
 if(ins>0.0&&isSea>0.5&&min(dist,mole+80.0)<${(SURF - 1).toFixed(1)}){
  // low waves running up the beach: each has a sharp front and a ragged tail, and breaks up along the shore
  float n=vn(p*0.013),ph=(dist+uTime*1.5)/15.0+n*0.85+vn(p*0.05)*0.16,s=fract(ph),row=floor(ph);
  float cr=smoothstep(0.0,0.06,s)*(1.0-smoothstep(0.06,0.42,s))*smoothstep(0.42,0.70,vn(p*0.014+row*3.7));
  float rag=0.35+0.65*smoothstep(0.30,0.70,vn(p*0.55+uTime*0.22)*0.6+vn(p*1.7-uTime*0.35)*0.4);
  float f=mix(cr*rag,0.10,smoothstep(2.5,8.0,aa))*(1.0-smoothstep(5.0,30.0,dist+n*12.0));
  f=max(f,(1.0-smoothstep(1.0,4.5+1.8*sin(uTime*0.55+n*9.0),dist))*(0.55+0.45*rag));
  f=max(f,(1.0-smoothstep(3.5,6.5+2.0*sin(uTime*0.8+vn(p*0.06)*12.0),mole))*(0.25+0.75*rag)*smoothstep(0.55,0.85,gOpen));
  gFoam=clamp(f*ins,0.0,1.0);w=mix(w,vec3(0.78,0.82,0.80),gFoam*0.85);
 }
 diffuseColor.rgb=w;}`,
    fEmis: 'totalEmissiveRadiance+=vec3(0.05,0.42,0.55)*gPool*uLamp*0.7+vec3(0.01,0.05,0.07)*(1.0-step(0.5,vSea))*uLamp*0.6;',
    fLit: `{vec3 vdir=normalize(vWPos-cameraPosition);vec2 wp=vWPos.xz;float t=uTime,isSea=step(0.5,vSea)*step(vSea,1.5);
 // long-crested waves of five sizes running in from the north-west; each size fades out before it gets smaller than a pixel
 vec2 q=vec2(wp.x*0.71+wp.y*0.70,(wp.x*-0.70+wp.y*0.71)*0.36);q.x+=(vn(wp*0.021)-0.5)*9.0;
 float fw=max(fwidth(wp.x),fwidth(wp.y)),op=smoothstep(0.35,0.85,gOpen),wa=clamp(1.3-fw*0.75,0.0,1.0),calm=mix(0.34,1.0,op)*mix(1.0,0.6,gPool);
 float s1=(vn(q*0.95-vec2(t*1.2,3.0))-0.5)*0.20*wa,s2=(vn(q*0.46-vec2(t*0.80,9.0))-0.5)*0.22*clamp(1.3-fw*0.42,0.0,1.0);
 float s3=(vn(q*0.22-vec2(t*0.52,-t*0.05))-0.5)*0.14*clamp(1.3-fw*0.20,0.0,1.0),s4=(vn(q*0.095-vec2(t*0.33,-7.0))-0.5)*0.055*clamp(1.3-fw*0.09,0.0,1.0),s5=(vn(q*0.040-vec2(t*0.17,5.0))-0.5)*0.022*clamp(1.3-fw*0.035,0.0,1.0);
 float gust=0.55+0.9*vn(wp*0.0043+vec2(t*0.010,0.0));
 float sl=(s1+s2)*calm+(s3+s4+s5)*op*gust,sx=(vn(wp*0.55+vec2(t*0.5,-t*0.4))-0.5)*0.16*wa*calm+(vn(wp*0.21+vec2(-t*0.2,t*0.3))-0.5)*0.12*op*clamp(1.3-fw*0.20,0.0,1.0);
 vec3 wn=normalize(vec3(0.71*sl-0.70*sx,1.0,0.70*sl+0.71*sx));
 vec3 rv=reflect(vdir,wn);rv.y=max(abs(rv.y),0.04+0.08*op);rv=normalize(rv);
 float rough=op*(1.0-wa),fres=0.022+0.978*pow(1.0-max(dot(-vdir,wn),0.0),5.0);fres*=1.0-0.40*rough;
 float sd=max(dot(normalize(reflect(vdir,wn)),uSunDir),0.0);
 vec3 spec=uSunCol*(pow(sd,mix(420.0,110.0,rough))*mix(2.2,0.6,rough)+pow(sd,20.0)*0.03);
 vec3 rc=atmSky(rv);${TIER > 1 ? `if(uMirrorOn>0.004&&uLite<0.5){vec2 mu=vec2(1.0-gl_FragCoord.x/uRes.x,gl_FragCoord.y/uRes.y);float md=length(vWPos-cameraPosition);vec2 of=(viewMatrix*vec4(wn.x,0.0,wn.z,0.0)).xy;mu+=vec2(-of.x*0.22,abs(of.y)*0.10+of.y*0.25)*(0.35+0.65*smoothstep(900.0,60.0,md));vec3 mr=vec3(0.0);for(int i=0;i<4;i++){vec2 o=vec2(0.0,(float(i)-1.5)*0.0022*(1.0+3.0*rough+2.0*op));mr+=texture2D(uMirror,clamp(mu+o,0.002,0.998)).rgb;}rc=mix(rc,mr*0.25,(1.0-0.15*op)*uMirrorOn);}` : ''}
 outgoingLight=mix(outgoingLight,rc,clamp(fres+0.03,0.0,1.0)*(1.0-0.8*gFoam))+spec*(1.0-gFoam);}`,
  });
  waterMesh = mk(wpos, widx, waterMat, { aSea: [sea, 1] }); waterMesh.renderOrder = -12;
}
/** the area of one of these kinds at this point, or null */
export function areaAt(x, z, kinds) {
  for (const a of AREAS) { if (!kinds.includes(a.kind)) continue; const b = a.bb; if (x < b[0] || x > b[2] || z < b[1] || z > b[3]) continue; if (pipA(x, z, a.ring)) return a; }
  return null;
}
export function pipA(x, z, r) {
  let c = false; const n = r.length;
  for (let i = 0, j = n - 2; i < n; j = i, i += 2) { const az = r[i + 1], bz = r[j + 1]; if ((az > z) !== (bz > z) && x < (r[j] - r[i]) * (z - az) / (bz - az) + r[i]) c = !c; }
  return c;
}
