// Buildings: 19,500 OpenStreetMap outlines raised to their real heights where the map knows them (towers often come as
// stacks of sections), otherwise to a height that fits the neighbourhood. One mesh per 960 m tile; the walls are drawn
// by facade.js.
import { THREE, MAP, U, ctx, dec, hash1, clamp, TIER, pip, EXT, nameOf, L_REFLECT, L_WATER, L_FAR } from './core.js';
import { Earcut } from 'three/src/extras/Earcut.js';
import { patch, patchDepth, surf } from './atmo.js';
import { mainGrid } from './geo.js';
import { LOOK, ROOF, F_SHOP, F_FLOOD, F_CROWN, VERT_PARS, VERT_MAIN, DEPTH_PARS, DEPTH_MAIN, FRAG_PARS, FRAG_COLOR, FRAG_ROUGH, FRAG_NORM, FRAG_EMIS, FRAG_LIT, GLASS_U } from './facade.js';

export const DUR = 1.4, WAVE = 10;
const PLINTH = 0.45, TS = 960;
export const B = [];                 // one record per building (or section of one)
export const groups = new Map();     // sections that belong together: number -> indices
export const tiles = [];
export let sortedDelays = [], TOT = 0;
export const winCand = { pos: null, col: null, rnd: null, del: null, n: 0 };
const GC = 32, bgrid = new Map(), GK = (cx, cz) => (cx + 2048) * 8192 + (cz + 2048);

// ---- palettes (sRGB bytes)
const hex = a => a.map(h => [(h >> 16) & 255, (h >> 8) & 255, h & 255]);
const PAL = {
  villa: hex([0xf1ebdd, 0xf4f0e8, 0xe9dcc2, 0xe6d3b1, 0xdcc49c, 0xf6f4ef, 0xe2d6c4, 0xd8c3a5, 0xefe5d0, 0xcdb898, 0xf0ece4, 0xe8ddcb]),
  flats: hex([0xe8dcc6, 0xf0ebe1, 0xd9c6a7, 0xc9b592, 0xe2d2bb, 0xd4cbbd, 0xf3f0ea, 0xcab7a0, 0xbfb3a2, 0xe6d9c9, 0xb8a488, 0xdedad2]),
  tower: hex([0xe6e2da, 0xd6d3cc, 0xbdbab3, 0xcfc4b2, 0xa9a7a2, 0xefece6, 0x8f8d89, 0xd9ccb7, 0xc4c8cb]),
  dark: hex([0x4b4c4f, 0x5b5854, 0x3d4146, 0x6a6660]),
  inst: hex([0xe9dfc9, 0xdccbaa, 0xf0eadd, 0xd3bd97, 0xe4d6bf]),
  roof: hex([0xc9c2b4, 0xb7b0a3, 0xd8d3c8, 0xa59f94, 0xe2ded5, 0x9a958c, 0xc2b8a4]),
  tile: hex([0x96634f, 0x8b5846, 0xa06f58, 0x86594b]),
  sheet: hex([0xb9bcbd, 0xa3a9ac, 0xd3d3cf, 0x8c9aa6, 0xc7bfae]),
};
const pick = (pal, r) => pal[Math.min(pal.length - 1, Math.floor(r * pal.length))];
// how the well-known ones look: [name, look, wall colour, glass, crown light]
const KNOWN = [
  [/burj khalifa/i, LOOK.steel, 0xa9adb2, 6, 0], [/emirates (towers|office)/i, LOOK.ribbon, 0xb4b8bc, 4, 0], [/address/i, LOOK.balcony, 0xe9e0d0, 1, 1], [/index tower/i, LOOK.frame, 0xc9c0b0, 6, 0],
  [/marriott marquis/i, LOOK.fins, 0xcfc3ae, 1, 1], [/za.?abeel/i, LOOK.glass, 0xd8dadb, 4, 1], [/brookfield/i, LOOK.glass, 0xc9ced2, 1, 0], [/dubai mall|souk al bahar/i, LOOK.arch, 0xd9c39a, 0, 0],
  [/opera(?! grand)/i, LOOK.glass, 0x5d5148, 6, 0], [/gate building|the gate/i, LOOK.frame, 0xd9d2c4, 6, 1], [/trade centre|sheikh rashid/i, LOOK.frame, 0xeae6dc, 6, 0], [/habtoor/i, LOOK.fins, 0xd7cbb5, 1, 1],
  [/gevora/i, LOOK.fins, 0xcaa763, 7, 1], [/rose rayhaan/i, LOOK.glass, 0xc7ccd0, 1, 1], [/al yaqoub/i, LOOK.frame, 0xd8c8a8, 1, 1], [/binghatti/i, LOOK.balcony, 0xf0eeea, 6, 1], [/il primo|forte|opera grand/i, LOOK.balcony, 0xe8e2d6, 1, 0],
];

function prepare() {
  const raw = MAP.b, N = raw.length;
  // 1. decode
  for (let i = 0; i < N; i++) {
    const b = raw[i], ring = dec(b[6]), n = ring.length / 2, holes = [];
    for (let k = 7; k < b.length; k++) holes.push(dec(b[k]));
    let a2 = 0, cx = 0, cz = 0, x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
    for (let k = 0; k < n; k++) {
      const x = ring[k * 2], z = ring[k * 2 + 1], j = (k + 1) % n;
      a2 += x * ring[j * 2 + 1] - ring[j * 2] * z; cx += x; cz += z;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z;
    }
    const grp = b[5]; if (grp) { let a = groups.get(grp); if (!a) groups.set(grp, a = []); a.push(i); }
    B.push({ ring, holes, lv: b[0], ty: b[1], nm: b[2], known: b[3] / 10, y0: b[4] / 10, grp, key: grp ? 50000 + grp : i, cx: cx / n, cz: cz / n, area: Math.abs(a2) / 2, sgn: a2 > 0 ? 1 : -1, bb: [x0, z0, x1, z1], seed: 0, h: 0, nf: 1, par: 0 });
  }
  for (const b of B) b.seed = hash1(b.key * 7 + 3);
  // 2. how built-up is the neighbourhood, and how tall are the towers around?
  const DC = 45, dens = new Map(), DK = (x, z) => Math.floor(x / DC) * 4096 + Math.floor(z / DC);
  for (const b of B) { const k = DK(b.cx, b.cz); dens.set(k, (dens.get(k) || 0) + 1); }
  const densAt = (x, z) => { let s = 0; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) s += dens.get(DK(x + i * DC, z + j * DC)) || 0; return s; };
  const HC = 200, hg = new Map(), HK = (x, z) => Math.floor(x / HC) * 4096 + Math.floor(z / HC);
  for (const b of B) { const h = b.known || (b.lv ? b.lv * 3.5 : 0); if (h > 12 && h < 380 && !b.y0) {  const k = HK(b.cx, b.cz); let a = hg.get(k); if (!a) hg.set(k, a = []); a.push(b, h); } }
  const around = b => { const o = new Map(); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const a = hg.get(HK(b.cx + i * HC, b.cz + j * HC)); if (a) for (let q = 0; q < a.length; q += 2) if (Math.hypot(a[q].cx - b.cx, a[q].cz - b.cz) < 230) o.set(a[q].key, Math.max(o.get(a[q].key) || 0, a[q + 1])); } return [...o.values()].sort((x, y) => x - y); };      // every tower counts once, in however many sections it is mapped
  // where most of the bigger buildings around have a height, one without is a low one: nobody forgets the towers there
  const cg = new Map(); for (const b of B) { if (b.area < 420 || b.area > 6000 || b.y0 || b.ty > 6) continue; const k = HK(b.cx, b.cz); let a = cg.get(k); if (!a) cg.set(k, a = []); a.push(b); }
  const surveyed = b => { let yes = 0, no = 0; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const q of cg.get(HK(b.cx + i * HC, b.cz + j * HC)) || []) if (q !== b && Math.hypot(q.cx - b.cx, q.cz - b.cz) < 230) { if (q.known || q.lv) yes++; else no++; } return yes > 1 && yes >= no * 0.7; };
  // 3. a grid for "which building is here?"
  for (let i = 0; i < N; i++) {
    const b = B[i], gx0 = Math.floor(b.bb[0] / GC), gx1 = Math.floor(b.bb[2] / GC), gz0 = Math.floor(b.bb[1] / GC), gz1 = Math.floor(b.bb[3] / GC);
    for (let gx = gx0; gx <= gx1; gx++) for (let gz = gz0; gz <= gz1; gz++) { const k = GK(gx, gz); let a = bgrid.get(k); if (!a) bgrid.set(k, a = []); a.push(i); }
  }
  // 4. heights, storeys, looks and roofs
  for (let i = 0; i < N; i++) {
    const b = B[i], r = hash1(b.key * 13 + 1), r2 = hash1(b.key * 29 + 5), r3 = hash1(b.key * 43 + 17), d = densAt(b.cx, b.cz); b.dens = d;
    let FH = b.ty === 1 ? 4.0 : b.ty === 3 ? 3.6 : b.ty === 2 ? 3.35 : 3.5, h = b.known;
    if (!h && b.lv) h = b.lv * FH + (b.lv > 6 ? 2.5 : 1.1);
    if (!h) {
      const near = around(b), slim = 6.2 * Math.sqrt(b.area); let nf;
      if (b.ty === 9) h = b.area < 60 ? 3.4 : 5.5;
      else if (b.ty === 7) h = clamp(5 + Math.sqrt(b.area) * 0.22, 5, 13);
      else if (near.length >= 2 && !b.grp && b.area > 420 && b.area < 6000 && b.ty < 4 && near[near.length >> 1] > 34 && surveyed(b)) h = (1 + Math.floor(r * 2.6)) * FH + 1.4;
      else if (near.length >= 2 && !b.grp && b.area > 420 && b.area < 6000 && b.ty < 4 && near[near.length >> 1] > 34) h = clamp(near[Math.floor((0.15 + 0.6 * r) * near.length)] * (0.62 + 0.45 * r2), 14, slim);
      else {
        switch (b.ty) {
          case 1: nf = b.area > 2500 ? 1 + Math.floor(r * 2.2) : 2 + Math.floor(r * r * 4); break;
          case 2: nf = b.area < 220 ? 2 : 4 + Math.floor(r * 4); break;
          case 3: nf = 4 + Math.floor(r * 6); break;
          case 4: nf = 2 + Math.floor(r * 2); break;
          case 5: nf = 3 + Math.floor(r * 3); break;
          case 6: nf = 2 + Math.floor(r * 2); break;
          case 8: nf = 2; break;
          case 10: nf = near.length > 1 ? 6 + Math.floor(r * 14) : 2 + Math.floor(r * 3); break;
          default:                          // villas with two floors, servants' rooms with one, sheds and small blocks
            if (b.area < 60) nf = 1; else if (b.area < 900) nf = r < 0.20 ? 1 : r < 0.93 ? 2 : 3; else if (b.area > 3200) nf = 1 + Math.floor(r * 2); else nf = 2 + Math.floor(r * r2 * 6);
        }
        h = nf * FH + 0.45 + (nf > 1 ? 1.0 : 0.7);
      }
    }
    b.shop = !b.y0 && (((b.ty === 1 || b.ty === 3) && r2 < 0.75) || (b.ty < 3 && h > 9 && r2 < 0.55) || (b.ty === 0 && b.area < 1400 && mainGrid.dist(b.cx, b.cz) < 26 && r2 < 0.35));
    b.h = Math.max(h, b.y0 + 2.6); const tall = b.h, body = b.h - b.y0;
    // ---- look
    let wall, look, glass = 0, crown = 0; const nm = b.grp ? nameOf(B[groups.get(b.grp)[0]].nm) || nameOf(b.nm) : nameOf(b.nm), kn = nm ? KNOWN.find(k => k[0].test(nm)) : null;
    if (kn) { look = kn[1]; wall = [(kn[2] >> 16) & 255, (kn[2] >> 8) & 255, kn[2] & 255]; glass = kn[3]; crown = kn[4]; if (look === LOOK.balcony && tall < 40) look = LOOK.frame; }
    else if (b.ty === 10) { look = LOOK.bare; wall = [178, 174, 166]; }
    else if (b.ty === 9) { look = b.area > 90 ? LOOK.sheet : LOOK.plain; wall = pick(PAL.sheet, r3); }
    else if (b.ty === 7) { look = LOOK.arch; wall = pick(PAL.inst, r3); }
    else if (tall > 34) {
      const w = b.ty === 1 ? [0.0, 0.52, 0.74, 0.88] : b.ty === 3 ? [0.22, 0.56, 0.86, 0.90] : b.ty === 2 ? [0.62, 0.78, 0.92, 0.94] : [0.34, 0.66, 0.86, 0.91];
      look = r3 < w[0] ? LOOK.balcony : r3 < w[1] ? LOOK.glass : r3 < w[2] ? LOOK.fins : r3 < w[3] ? LOOK.ribbon : LOOK.frame;
      wall = look === LOOK.balcony ? pick(PAL.flats, r) : r > 0.86 ? pick(PAL.dark, r2) : pick(PAL.tower, r2);
      glass = look === LOOK.balcony ? (r2 < 0.5 ? 1 : 6) : [1, 1, 2, 3, 4, 4, 5, 6, 1, 2, 7, 6][Math.floor(hash1(b.key * 59 + 3) * 11.6)]; crown = hash1(b.key * 83 + 9) < 0.42 ? 1 : 0;
    } else if (b.ty === 1 && b.area > 250) { look = r3 < 0.35 ? LOOK.ribbon : r3 < 0.7 ? LOOK.frame : LOOK.glass; wall = pick(PAL.tower, r); glass = [1, 6, 4, 3][Math.floor(r2 * 4)]; }
    else if (tall > 11.5 && b.ty !== 4 && b.ty !== 5) { look = r3 < 0.62 ? LOOK.balcony : LOOK.frame; wall = pick(PAL.flats, r); glass = r2 < 0.5 ? 0 : 1; }
    else if (b.area > 2600 && b.ty === 0 && !b.lv) { look = r3 < 0.6 ? LOOK.sheet : LOOK.frame; wall = pick(look === LOOK.sheet ? PAL.sheet : PAL.inst, r); glass = 1; }
    else { look = LOOK.villa; wall = pick(b.ty >= 4 && b.ty <= 8 ? PAL.inst : PAL.villa, r); }
    b.look = look; b.wall = wall.map(v => Math.min(255, v * (0.94 + 0.08 * r2))); b.glass = glass; b.crown = crown;
    if (look === LOOK.glass || look === LOOK.fins) FH = Math.max(FH, 3.75); if (look === LOOK.steel) FH = 3.7;
    // a tiled hipped roof needs a four-cornered outline that is close to a rectangle
    b.hip = look === LOOK.villa && b.ty === 0 && b.h < 13 && b.area >= 90 && b.area < 700 && !b.known && hash1(b.key * 37 + 23) < 0.20 ? hipRoof(b) : null;
    b.par = b.hip || look === LOOK.sheet || look === LOOK.plain || b.area < 14 ? 0 : tall > 34 ? 1.5 : 0.95; if (body < 4) b.par = Math.min(b.par, 0.5);
    const pl = b.y0 < 0.5 ? PLINTH : 0; b.nf = Math.max(1, Math.round((body - b.par - pl) / FH)); b.fh = (body - b.par - pl) / b.nf;
    if (b.hip) b.top = b.h + b.hip.rise;
  }
  for (const a of groups.values()) { const t = Math.max(...a.map(i => B[i].h)); for (const i of a) B[i].top = t; }      // a section answers for its whole tower
  // 5. construction animation: a wave from the centre outward, low buildings first, towers last
  const order = B.map((b, i) => i).sort((a, b) => Math.hypot(B[a].cx, B[a].cz) - Math.hypot(B[b].cx, B[b].cz));
  const rr = new Float32Array(N); order.forEach((i, k) => { rr[i] = k / Math.max(1, N - 1); });
  let smax = 0; const sc = B.map((b, i) => { const s = 0.5 * rr[i] + 0.5 * Math.sqrt(Math.min(1, b.h / 380)); if (s > smax) smax = s; return s; });
  B.forEach((b, i) => { b.delay = sc[i] / smax * (WAVE - DUR); });
  for (const a of groups.values()) { const d = Math.min(...a.map(i => B[i].delay)); for (const i of a) B[i].delay = d; }
  sortedDelays = B.map(b => b.delay).sort((a, b) => a - b); TOT = N;
}

const EAVE = 0.55, PITCH = 0.52;             // how far the roof reaches past the walls; rise per metre
/** corners and ridge of a hipped roof over a four-cornered outline, or null when it is not rectangular enough */
function hipRoof(b) {
  const r = b.ring; if (r.length !== 8 || b.holes.length) return null;
  const e = []; for (let k = 0; k < 4; k++) { const j = (k + 1) % 4, dx = r[j * 2] - r[k * 2], dz = r[j * 2 + 1] - r[k * 2 + 1], l = Math.hypot(dx, dz); if (l < 3) return null; e.push([dx / l, dz / l, l]); }
  for (let k = 0; k < 4; k++) { const q = e[(k + 1) % 4]; if (Math.abs(e[k][0] * q[0] + e[k][1] * q[1]) > 0.17) return null; }
  const s = e[0][2] + e[2][2] >= e[1][2] + e[3][2] ? 0 : 1, long = (e[s][2] + e[s + 2][2]) / 2, short = (e[(s + 1) % 4][2] + e[(s + 3) % 4][2]) / 2, u = e[s], c = [];
  if (short > 20 || long > short * 6) return null;
  const px = -u[1], pz = u[0];                // across the ridge
  for (let k = 0; k < 4; k++) { const x = r[((s + k) % 4) * 2], z = r[((s + k) % 4) * 2 + 1], a = (x - b.cx) * u[0] + (z - b.cz) * u[1] > 0 ? EAVE : -EAVE, q = (x - b.cx) * px + (z - b.cz) * pz > 0 ? EAVE : -EAVE; c.push([x + u[0] * a + px * q, z + u[1] * a + pz * q]); }
  const half = Math.max(0, (long - short * 0.92) / 2);
  return { c, r0: [b.cx - u[0] * half, b.cz - u[1] * half], r1: [b.cx + u[0] * half, b.cz + u[1] * half], rise: short / 2 * PITCH, drop: EAVE * PITCH };
}

export function buildingAt(x, z) {
  const a = bgrid.get(GK(Math.floor(x / GC), Math.floor(z / GC))); if (!a) return -1;
  let best = -1;                       // where sections lie on top of each other, the highest one
  for (const i of a) { const b = B[i]; if (x < b.bb[0] || x > b.bb[2] || z < b.bb[1] || z > b.bb[3] || (best >= 0 && B[best].h >= b.h)) continue; if (pip(x, z, b.ring) && !b.holes.some(h => pip(x, z, h))) best = i; }
  return best;
}
export function roofAt(x, z) { const i = buildingAt(x, z); return i < 0 ? 0 : B[i].top || B[i].h; }
/** nearest building within r metres (used when importing listings by coordinates) */
export function nearestBuilding(x, z, r) {
  let best = -1, bd = r; const g = Math.ceil(r / GC), cx = Math.floor(x / GC), cz = Math.floor(z / GC);
  for (let i = -g; i <= g; i++) for (let j = -g; j <= g; j++) { const a = bgrid.get(GK(cx + i, cz + j)); if (!a) continue; for (const k of a) { const d = Math.hypot(B[k].cx - x, B[k].cz - z); if (d < bd) { bd = d; best = k; } } }
  return best;
}
function insidePoint(b, hw, hd, ux, uz) {
  // find a spot on the roof where a (2hw x 2hd) box aligned to (ux,uz) fits
  const tryAt = (x, z) => {
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const px = x + ux * hw * sx - uz * hd * sz, pz = z + uz * hw * sx + ux * hd * sz;
      if (!pip(px, pz, b.ring) || b.holes.some(h => pip(px, pz, h))) return false;
    }
    return true;
  };
  if (tryAt(b.cx, b.cz)) return [b.cx, b.cz];
  const n = b.ring.length / 2;
  for (let k = 0; k < Math.min(n, 6); k++) {
    const j = Math.floor(k * n / Math.min(n, 6)), x = b.cx + (b.ring[j * 2] - b.cx) * 0.45, z = b.cz + (b.ring[j * 2 + 1] - b.cz) * 0.45;
    if (tryAt(x, z)) return [x, z];
  }
  return null;
}

let material, depthMat;
const hotCol = { value: new THREE.Color(0xffb319) };
export const roofSpots = [];          // flat roofs with room for machinery: filled here, furnished by details.js

export function buildBuildings() {
  prepare();
  const N = B.length, T = new Map(), tx0 = EXT[0] - 200, tz0 = EXT[1] - 200;
  // ---- pass 1: per building counts, roof triangulation, the room for stairs, lifts and machines on the roof
  for (let i = 0; i < N; i++) {
    const b = B[i], n = b.ring.length / 2; let nv = n * 4, ni = n * 6, ringV = n;
    for (const h of b.holes) { nv += h.length * 2; ni += h.length * 3; ringV += h.length / 2; }
    let flat = b.ring, hi = [];
    if (b.holes.length) { const a = Array.from(b.ring); for (const h of b.holes) { hi.push(a.length / 2); for (const v of h) a.push(v); } flat = a; }
    b.tri = Earcut.triangulate(flat, hi, 2); b.flat = flat;
    if (b.hip) { nv += 14; ni += 18; } else { nv += ringV; ni += b.tri.length; }
    if (b.y0 > 2) { nv += ringV; ni += b.tri.length; }              // the underside of a bridge between towers
    b.mum = null;
    const r = hash1(i * 17 + 9), r2 = hash1(i * 31 + 2), topmost = !b.grp || b.h >= b.top - 0.5;
    let bl = 0, best = 0; for (let k = 0; k < n; k++) { const j = (k + 1) % n, l = Math.hypot(b.ring[j * 2] - b.ring[k * 2], b.ring[j * 2 + 1] - b.ring[k * 2 + 1]); if (l > bl) { bl = l; best = k; } }
    const j = (best + 1) % n; b.ux = (b.ring[j * 2] - b.ring[best * 2]) / (bl || 1); b.uz = (b.ring[j * 2 + 1] - b.ring[best * 2 + 1]) / (bl || 1);
    if (b.par > 0 && b.area >= 90 && topmost && b.look !== LOOK.steel && b.ty !== 7 && b.ty !== 10 && !/opera/i.test(nameOf(b.nm)) && (r < 0.55 || b.h > 34)) {
      const s = Math.sqrt(b.area), tall = b.h > 34; let hw = tall ? clamp(s * (0.18 + 0.12 * r), 2.4, 13) : 1.7 + r2 * 0.8, hd = tall ? hw * (0.55 + 0.35 * r2) : 2.1 + r * 0.8;
      for (let q = 0; q < 3 && !b.mum; q++) { const pt = insidePoint(b, hw + 0.8, hd + 0.8, b.ux, b.uz); if (pt) b.mum = [pt[0], pt[1], hw, hd, tall ? clamp(b.h * 0.035, 3.6, 9) : 2.7]; hw *= 0.6; hd *= 0.6; if (hw < 1.2) break; }
      if (b.mum) { nv += 20; ni += 30; }
    }
    if (b.par > 0 && b.area >= 70 && topmost && b.ty !== 7 && b.look !== LOOK.steel) roofSpots.push(i);
    b.nv = nv; b.ni = ni;
    const key = Math.floor((b.cx - tx0) / TS) * 1000 + Math.floor((b.cz - tz0) / TS);
    let t = T.get(key); if (!t) T.set(key, t = { ids: [], nv: 0, ni: 0 }); t.ids.push(i); t.nv += nv; t.ni += ni;
  }
  // ---- material
  material = patch(surf({ side: THREE.DoubleSide, roughness: 0.9 }), {
    uniforms: { uHotCol: hotCol, ...GLASS_U }, noEnv: true, vPars: VERT_PARS, vMain: VERT_MAIN, fPars: FRAG_PARS, fColor: FRAG_COLOR, fRough: FRAG_ROUGH, fNorm: TIER > 1 ? FRAG_NORM : '', fEmis: FRAG_EMIS, fLit: FRAG_LIT,
  });
  depthMat = patchDepth(DEPTH_PARS, DEPTH_MAIN);
  // window sparkle candidates (reservoir sample)
  const MAXW = [12000, 30000, 60000, 90000][TIER], wP = new Float32Array(MAXW * 3), wC = new Float32Array(MAXW * 3), wR = new Float32Array(MAXW), wD = new Float32Array(MAXW); let seen = 0;
  let sR = 12345; const rnd = () => { sR = (sR * 1664525 + 1013904223) >>> 0; return sR / 4294967296; };
  const cand = (x, y, z, delay) => {
    const k = seen < MAXW ? seen : Math.floor(rnd() * (seen + 1)); seen++;
    if (k >= MAXW) return;
    wP[k * 3] = x; wP[k * 3 + 1] = y; wP[k * 3 + 2] = z; wD[k] = delay; wR[k] = rnd();
    const t = rnd(), br = 0.75 + 0.35 * rnd(), c = t < 0.40 ? [1, 0.62, 0.32] : t < 0.72 ? [1, 0.82, 0.58] : [0.80, 0.90, 1]; for (let q = 0; q < 3; q++) wC[k * 3 + q] = br * c[q];
  };

  // ---- pass 2: fill the tiles
  for (const t of T.values()) {
    const pos = new Float32Array(t.nv * 3), nor = new Int8Array(t.nv * 4), colA = new Uint8Array(t.nv * 4), fac = new Uint16Array(t.nv * 4), geo = new Uint16Array(t.nv * 4), anim = new Uint16Array(t.nv * 2);
    const idx = t.nv > 65535 ? new Uint32Array(t.ni) : new Uint16Array(t.ni);
    let v = 0, ix = 0;
    let gA = 0, gB = 0, gC = 0, gD = 0, sd = 0, dl = 0;                    // the same for a whole building
    const vert = (x, y, z, nx, ny, nz, c, u, L, H, style) => {
      pos[v * 3] = x; pos[v * 3 + 1] = y; pos[v * 3 + 2] = z;
      nor[v * 4] = Math.round(nx * 127); nor[v * 4 + 1] = Math.round(ny * 127); nor[v * 4 + 2] = Math.round(nz * 127);
      colA[v * 4] = c[0]; colA[v * 4 + 1] = c[1]; colA[v * 4 + 2] = c[2]; colA[v * 4 + 3] = sd;
      fac[v * 4] = Math.min(65535, u * 20 + 0.5); fac[v * 4 + 1] = Math.min(65535, L * 20 + 0.5); fac[v * 4 + 2] = H * 20 + 0.5; fac[v * 4 + 3] = style;
      geo[v * 4] = gA; geo[v * 4 + 1] = gB; geo[v * 4 + 2] = gC; geo[v * 4 + 3] = gD;
      anim[v * 2] = dl;
      return v++;
    };
    /** one wall panel; seen from outside, u runs along (-nz, nx) */
    const wallQuad = (px, pz, qx, qz, nx, nz, ya, yb, c, H, style) => {
      if ((qx - px) * -nz + (qz - pz) * nx < 0) { let s = px; px = qx; qx = s; s = pz; pz = qz; qz = s; }
      const L = Math.hypot(qx - px, qz - pz) || 1e-4, a = vert(px, ya, pz, nx, 0, nz, c, 0, L, H, style); vert(qx, ya, qz, nx, 0, nz, c, L, L, H, style); vert(qx, yb, qz, nx, 0, nz, c, L, L, H, style); vert(px, yb, pz, nx, 0, nz, c, 0, L, H, style);
      idx[ix++] = a; idx[ix++] = a + 2; idx[ix++] = a + 1; idx[ix++] = a; idx[ix++] = a + 3; idx[ix++] = a + 2;
    };
    t.ids.forEach(bi => {
      const b = B[bi], H = b.h, y0 = b.y0 > 0.5 ? b.y0 : 0, wall = b.wall;
      sd = Math.floor(b.seed * 255); dl = Math.round(b.delay * 1000); gA = y0 * 20; gB = Math.min(65535, b.fh * 1000); gC = b.glass; gD = Math.round((b.hip ? 0 : b.par) * 20);
      b.tile = t; b.v0 = v;
      const rr = hash1(b.key * 67 + 1), sheet = b.look === LOOK.sheet, roofC = sheet ? wall : pick(b.hip ? PAL.tile : PAL.roof, rr), roofStyle = sheet ? ROOF.metal : b.hip ? ROOF.tiles : b.h > 34 ? ROOF.gravel : rr < 0.5 ? ROOF.membrane : rr < 0.8 ? ROOF.gravel : ROOF.paved;
      const style = b.look + (b.shop ? F_SHOP : 0) + (b.ty === 7 ? F_FLOOD : 0) + (b.crown && b.h >= (b.top || 0) - 0.5 ? F_CROWN : 0), hasWin = b.look < LOOK.bare, bw = b.look >= LOOK.glass ? 3.4 : 3.9;
      // The sections of the Burj Khalifa stand inside one another: a wall counts from the terrace it rises above (in whole
      // floors), so that the lamps on that terrace light it from there
      const steel = b.look === LOOK.steel && b.grp ? groups.get(b.grp).map(i => B[i]).filter(o => o.h < H - 0.5) : null;
      const foot = (x, z) => { let y = 0; for (const o of steel) if (o.h > y && pip(x, z, o.ring)) y = o.h; return y < 2 ? 0 : PLINTH + Math.floor((y - PLINTH) / b.fh) * b.fh; };
      // walls (outer ring, then courtyards with the facing flipped)
      [b.ring, ...b.holes].forEach((rg, ri) => {
        const n = rg.length / 2; let a2 = 0;
        if (ri === 0) a2 = b.sgn; else { for (let q = 0; q < n; q++) { const j = (q + 1) % n; a2 += rg[q * 2] * rg[j * 2 + 1] - rg[j * 2] * rg[q * 2 + 1]; } a2 = a2 > 0 ? -1 : 1; }
        for (let q = 0; q < n; q++) {
          const j = (q + 1) % n, px = rg[q * 2], pz = rg[q * 2 + 1], qx = rg[j * 2], qz = rg[j * 2 + 1], dx = qx - px, dz = qz - pz, L = Math.hypot(dx, dz) || 1e-4, nx = a2 * dz / L, nz = -a2 * dx / L;
          if (steel) gA = foot((px + qx) / 2 + nx * 1.2, (pz + qz) / 2 + nz * 1.2) * 20;
          wallQuad(px, pz, qx, qz, nx, nz, y0, H, wall, H, style);
          if (hasWin && L > 2.3 && ri === 0) {
            const nb = Math.max(1, Math.floor(L / bw + 0.5)), st = b.nf > 30 ? 2 : 1;
            for (let bb = 0; bb < nb; bb++) for (let f = 0; f < b.nf; f += st) { const tt = (bb + 0.5) / nb; cand(px + dx * tt + nx * 0.35, y0 + PLINTH + (f + 0.5) * b.fh, pz + dz * tt + nz * 0.35, b.delay); }
          }
        }
      });
      // roof, recessed behind the parapet
      const yR = H - b.par, f = b.flat, nr = f.length / 2, tr = b.tri; let up = true;
      if (tr.length) { const a = tr[0], c = tr[1], d = tr[2]; up = (f[c * 2 + 1] - f[a * 2 + 1]) * (f[d * 2] - f[a * 2]) - (f[c * 2] - f[a * 2]) * (f[d * 2 + 1] - f[a * 2 + 1]) > 0; }
      const turn = (Math.atan2(b.uz, b.ux) + 2 * Math.PI) % Math.PI * 10;      // which way the building faces, for the seams of the roof
      const cap = (y, ny, c, st) => { const r0 = v; for (let q = 0; q < nr; q++) vert(f[q * 2], y, f[q * 2 + 1], 0, ny, 0, c, turn, 0, H, st); const u = up === ny > 0; for (let q = 0; q < tr.length; q += 3) { idx[ix++] = r0 + tr[q]; idx[ix++] = r0 + tr[q + (u ? 1 : 2)]; idx[ix++] = r0 + tr[q + (u ? 2 : 1)]; } };
      if (b.hip) {                           // four slopes from the eaves up to the ridge
        const { c: q, r0: g0, r1: g1, rise, drop } = b.hip, yE = H - drop, yT = H + rise;
        for (const pts of [[q[0], q[1], g1, g0], [q[1], q[2], g1], [q[2], q[3], g0, g1], [q[3], q[0], g0]]) {
          const [a, c, d] = pts, ex = c[0] - a[0], ez = c[1] - a[1], fx = d[0] - a[0], fy = yT - yE, fz = d[1] - a[1];
          let nx = -ez * fy, ny = ez * fx - ex * fz, nz = ex * fy; const flip = ny < 0, nl = Math.hypot(nx, ny, nz) || 1, k = flip ? -1 / nl : 1 / nl; nx *= k; ny *= k; nz *= k;
          const at = pts.map((o, i) => vert(o[0], i < 2 ? yE : yT, o[1], nx, ny, nz, roofC, 0, 0, H, roofStyle));
          for (let i = 2; i < at.length; i++) { idx[ix++] = at[0]; idx[ix++] = at[flip ? i : i - 1]; idx[ix++] = at[flip ? i - 1 : i]; }
        }
      } else cap(yR, 1, roofC, roofStyle);
      if (b.y0 > 2) cap(y0, -1, wall, 0);
      if (b.mum) {                           // stairs, lifts and machines
        const [mx, mz, hw, hd, mh] = b.mum, { ux, uz } = b, y1 = yR + mh, tall = b.h > 34; gA = Math.round(yR * 20);
        const cs = [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([sx, sz]) => [mx + ux * hw * sx - uz * hd * sz, mz + uz * hw * sx + ux * hd * sz]);
        for (let q = 0; q < 4; q++) { const p = cs[q], p2 = cs[(q + 1) % 4], dx = p2[0] - p[0], dz = p2[1] - p[1], L = Math.hypot(dx, dz); let nx = dz / L, nz = -dx / L; if (nx * (p[0] + dx / 2 - mx) + nz * (p[1] + dz / 2 - mz) < 0) { nx = -nx; nz = -nz; } wallQuad(p[0], p[1], p2[0], p2[1], nx, nz, yR, y1, wall, y1, tall && b.seed < 0.6 ? LOOK.louvre : LOOK.plain); }
        const t0 = v; for (const p of cs) vert(p[0], y1, p[1], 0, 1, 0, roofC, 0, 0, H, ROOF.membrane);
        idx[ix++] = t0; idx[ix++] = t0 + 2; idx[ix++] = t0 + 1; idx[ix++] = t0; idx[ix++] = t0 + 3; idx[ix++] = t0 + 2;
      }
      b.vn = v - b.v0; b.tri = null; b.flat = null;
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 4, true));
    g.setAttribute('aCol', new THREE.BufferAttribute(colA, 4, true));
    g.setAttribute('aFac', new THREE.BufferAttribute(fac, 4, false));
    g.setAttribute('aGeo', new THREE.BufferAttribute(geo, 4, false));
    const an = new THREE.BufferAttribute(anim, 2, false); an.setUsage(THREE.DynamicDrawUsage); g.setAttribute('aAnim', an);
    g.setIndex(new THREE.BufferAttribute(ix === idx.length ? idx : idx.subarray(0, ix), 1));
    g.computeBoundingSphere(); g.boundingSphere.radius += 8;
    const mesh = new THREE.Mesh(g, material);
    mesh.customDepthMaterial = depthMat; mesh.castShadow = true; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; mesh.layers.enable(L_REFLECT); mesh.layers.enable(L_WATER); mesh.layers.enable(L_FAR);
    t.mesh = mesh; t.anim = an; mesh.userData.tile = t;
    ctx.scene.add(mesh); tiles.push(t);
  }
  winCand.n = Math.min(seen, MAXW); winCand.pos = wP; winCand.col = wC; winCand.rnd = wR; winCand.del = wD;
  return { count: N, tiles: tiles.length };
}

/** 0 = normal, 1 = listed (gold), 2 = selected */
export function setHot(bi, val) {
  const b0 = B[bi]; if (!b0 || !b0.tile) return;
  for (const i of b0.grp ? groups.get(b0.grp) : [bi]) {        // all sections of a tower together
    const b = B[i], a = b.tile.anim.array; for (let k = 0; k < b.vn; k++) a[(b.v0 + k) * 2 + 1] = val;
    b.tile.anim.needsUpdate = true;
  }
}
// ---- the first wall or roof a ray meets, found by walking along the grid cells under it
const stamp = { n: 0, a: null }, HTOP = 780;
/** the ray starts at (ox, oy, oz) and runs along the unit vector (dx, dy, dz) for at most max metres; skip: key of a building it may pass through. -> { bi, d } or null */
export function rayHit(ox, oy, oz, dx, dy, dz, max = 2e4, skip = -1) {
  if (!stamp.a) stamp.a = new Uint32Array(B.length); const run = ++stamp.n;
  let t0 = 0, t1 = max; if (oy > HTOP) { if (dy >= 0) return null; t0 = (HTOP - oy) / dy; } if (dy < 0) t1 = Math.min(t1, -oy / dy); else if (dy > 0) t1 = Math.min(t1, (HTOP - oy) / dy);
  for (const [o, d, lo, hi] of [[ox, dx, EXT[0] - 200, EXT[2] + 200], [oz, dz, EXT[1] - 200, EXT[3] + 200]]) { if (Math.abs(d) < 1e-9) { if (o < lo || o > hi) return null; continue; } const a = (lo - o) / d, b = (hi - o) / d; t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b)); }
  let gx = Math.floor((ox + dx * t0) / GC), gz = Math.floor((oz + dz * t0) / GC), t = t0, best = -1, bt = t1;
  const sx = dx > 0 ? 1 : -1, sz = dz > 0 ? 1 : -1, ix = Math.abs(dx) < 1e-9 ? 1e12 : GC / Math.abs(dx), iz = Math.abs(dz) < 1e-9 ? 1e12 : GC / Math.abs(dz);
  let nx = Math.abs(dx) < 1e-9 ? 1e12 : ((gx + (dx > 0 ? 1 : 0)) * GC - ox) / dx, nz = Math.abs(dz) < 1e-9 ? 1e12 : ((gz + (dz > 0 ? 1 : 0)) * GC - oz) / dz;
  while (t <= bt) {
    const cell = bgrid.get(GK(gx, gz));
    if (cell) for (const i of cell) {
      if (stamp.a[i] === run) continue; stamp.a[i] = run; const b = B[i]; if (b.key === skip) continue;
      const inside = (x, z) => pip(x, z, b.ring) && !b.holes.some(h => pip(x, z, h));
      const tr = dy < 0 ? (b.h - b.par - oy) / dy : b.y0 > 2 && dy > 0 ? (b.y0 - oy) / dy : -1; if (tr >= 0 && tr < bt && inside(ox + dx * tr, oz + dz * tr)) { bt = tr; best = i; }
      for (const r of [b.ring, ...b.holes]) for (let k = 0, j = r.length - 2; k < r.length; j = k, k += 2) {
        const ex = r[k] - r[j], ez = r[k + 1] - r[j + 1], den = dx * ez - dz * ex; if (Math.abs(den) < 1e-9) continue;
        const wx = r[j] - ox, wz = r[j + 1] - oz, tw = (wx * ez - wz * ex) / den, s = (wx * dz - wz * dx) / den; if (tw < 0 || tw >= bt || s < 0 || s > 1) continue;
        const y = oy + dy * tw; if (y >= b.y0 && y <= b.h) { bt = tw; best = i; }
      }
    }
    if (nx < nz) { t = nx; nx += ix; gx += sx; } else { t = nz; nz += iz; gz += sz; }
  }
  return best < 0 ? null : { bi: best, d: bt };
}
const rayc = new THREE.Raycaster(), ndc = new THREE.Vector2();
/** what is under this screen point? -> {bi, x, z, d: how far away} (bi = -1 for bare ground) or null */
export function pickAt(clientX, clientY) {
  const r = ctx.renderer.domElement.getBoundingClientRect();
  ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
  rayc.setFromCamera(ndc, ctx.cam); const o = rayc.ray.origin, d = rayc.ray.direction, hit = rayHit(o.x, o.y, o.z, d.x, d.y, d.z);
  if (hit) return { bi: hit.bi, x: o.x + d.x * hit.d, z: o.z + d.z * hit.d, d: hit.d };
  if (d.y >= -1e-5) return null; const t = -o.y / d.y; return { bi: -1, x: o.x + d.x * t, z: o.z + d.z * t, d: t };
}
