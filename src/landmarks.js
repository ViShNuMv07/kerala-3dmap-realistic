// What makes the town recognisable gets models of its own: the laterite fort with the lighthouse on its bastion, the
// harbour moles and the jetty, and the roofs of the churches (gable, cross), mosques (dome, minarets) and temples
// (tiers of tiles, golden flagstaff). They rise with the rest of the town. Also the boulders along the shore and the
// fishing boats, which are simply there.
import { THREE, MAP, ctx, dec, nameOf, hash1, rng, pip, clamp, TIER } from './core.js';
import { Earcut } from 'three/src/extras/Earcut.js';
import { patch, patchDepth } from './atmo.js';
import { roadGrid } from './geo.js';
import { B, nearestBuilding } from './buildings.js';
import { BEACH, wetAt, keepClear } from './ground.js';

const V_PARS = 'attribute vec3 aK;varying vec3 vK;varying vec3 vNr;';
const RISE = `{float bk=clamp((uBuildT-aK.z)/uBuildDur,0.0,1.0);float be=1.0-pow(1.0-bk,4.0);
transformed.y=(bk<=0.0)?-60.0:transformed.y*be-6.0*(1.0-be);}`;
const PLAIN = 0, LATERITE = 1, TILES = 2, RUBBLE = 3, GOLD = 4, GRASS = 5;       // surfaces
const C = (h, k = 1) => { const c = new THREE.Color(h); return [c.r * k, c.g * k, c.b * k]; };
const WHITE = C(0xece6d8), CREAM = C(0xe9dcb8), TILE = C(0x9a4d36), LAT = C(0xb08463), GREY = C(0x8d8a84), DARK = C(0x17181b), GILT = C(0xe0ae48), RED = C(0xa62a1e), GREEN = C(0x2f7a52), SOD = C(0x6f8444), COPPER = C(0x9c6a50), SAND = C(0xb7a585);

const G = { p: [], n: [], c: [], k: [] };
let col = WHITE, kind = PLAIN, flood = 0, delay = 0;
const use = (c, k = PLAIN) => { col = c; kind = k; };
const wn = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
/** one triangle of [x, y, z] corners; na..nc: smooth normals (left out: flat) */
function tri(a, b, c, na, nb, nc) {
  e1.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]); e2.set(c[0] - a[0], c[1] - a[1], c[2] - a[2]); wn.crossVectors(e1, e2); if (wn.lengthSq() < 1e-10) return; wn.normalize();
  const f = [wn.x, wn.y, wn.z]; let v = [[a, na || f], [b, nb || f], [c, nc || f]];
  if (na && na[0] * f[0] + na[1] * f[1] + na[2] * f[2] < 0) v = [v[0], v[2], v[1]];
  for (const [p, n] of v) { G.p.push(p[0], p[1], p[2]); G.n.push(n[0], n[1], n[2]); G.c.push(col[0], col[1], col[2]); G.k.push(kind, flood, delay); }
}
const quad = (a, b, c, d) => { tri(a, b, c); tri(a, c, d); };
/** a local frame: origin, unit vector along the long side */
const frame = (cx, cz, ux, uz) => (a, y, c) => [cx + a * ux - c * uz, y, cz + a * uz + c * ux];
function box(W, a, c, ha, hc, y0, y1) {
  const k = [[a - ha, c - hc], [a + ha, c - hc], [a + ha, c + hc], [a - ha, c + hc]];
  for (let i = 0; i < 4; i++) { const p = k[i], q = k[(i + 1) % 4]; quad(W(p[0], y0, p[1]), W(q[0], y0, q[1]), W(q[0], y1, q[1]), W(p[0], y1, p[1])); }
  quad(...k.map(p => W(p[0], y1, p[1])));
}
/** upright round (or many-sided) shape: rings of [radius, height] from the bottom up */
function lathe(W, a, c, rings, m, squash = 1) {
  for (let r = 0; r < rings.length - 1; r++) {
    const [r0, y0] = rings[r], [r1, y1] = rings[r + 1], l = Math.hypot(r1 - r0, y1 - y0) || 1, sl = (r0 - r1) / l, nh = (y1 - y0) / l;
    for (let i = 0; i < m; i++) {
      const t0 = i / m * 6.28319, t1 = (i + 1) / m * 6.28319, at = (rr, y, t) => W(a + Math.cos(t) * rr, y, c + Math.sin(t) * rr * squash), o = W(0, 0, 0), nr = t => { const q = W(Math.cos(t), 0, Math.sin(t)); return [(q[0] - o[0]) * nh, sl, (q[2] - o[2]) * nh]; };
      const n0 = nr(t0), n1 = nr(t1); tri(at(r0, y0, t0), at(r0, y0, t1), at(r1, y1, t1), n0, n1, n1); tri(at(r0, y0, t0), at(r1, y1, t1), at(r1, y1, t0), n0, n1, n0);
    }
  }
}
const domeRings = (r, y, tall = 1, n = 5) => Array.from({ length: n + 1 }, (_, i) => { const t = i / n * Math.PI / 2; return [Math.cos(t) * r, y + Math.sin(t) * r * tall]; });
/** hipped roof: half sizes, eaves height, rise */
function hip(W, a, c, ha, hc, y, rise) {
  const r = Math.max(0, ha - hc * 0.92), y1 = y + rise, k = [W(a - ha, y, c - hc), W(a + ha, y, c - hc), W(a + ha, y, c + hc), W(a - ha, y, c + hc)], g0 = W(a - r, y1, c), g1 = W(a + r, y1, c);
  quad(k[0], k[1], g1, g0); tri(k[1], k[2], g1); quad(k[2], k[3], g0, g1); tri(k[3], k[0], g0);
}
/** the oriented box around a building: centre, long axis, half sizes */
function around(b) {
  const r = b.ring, n = r.length / 2; let bl = 0, ux = 1, uz = 0;
  for (let i = 0; i < n; i++) { const j = (i + 1) % n, dx = r[j * 2] - r[i * 2], dz = r[j * 2 + 1] - r[i * 2 + 1], l = Math.hypot(dx, dz); if (l > bl) { bl = l; ux = dx / l; uz = dz / l; } }
  let a0 = 1e9, a1 = -1e9, c0 = 1e9, c1 = -1e9;
  for (let i = 0; i < n; i++) { const dx = r[i * 2] - b.cx, dz = r[i * 2 + 1] - b.cz, a = dx * ux + dz * uz, c = -dx * uz + dz * ux; a0 = Math.min(a0, a); a1 = Math.max(a1, a); c0 = Math.min(c0, c); c1 = Math.max(c1, c); }
  let ha = (a1 - a0) / 2, hc = (c1 - c0) / 2; const am = (a0 + a1) / 2, cm = (c0 + c1) / 2, cx = b.cx + am * ux - cm * uz, cz = b.cz + am * uz + cm * ux;
  if (hc > ha) { [ha, hc] = [hc, ha]; [ux, uz] = [-uz, ux]; }
  return { cx, cz, ux, uz, ha, hc };
}

// ---------------------------------------------------------------- places of worship
function church(b) {
  const f = around(b); let { ux, uz } = f; const { cx, cz, ha, hc } = f, h = b.h;
  // the front faces the nearer road
  if (roadGrid.dist(cx + ux * (ha + 4), cz + uz * (ha + 4)) > roadGrid.dist(cx - ux * (ha + 4), cz - uz * (ha + 4))) { ux = -ux; uz = -uz; }
  const W = frame(cx, cz, ux, uz), hw = Math.min(hc, 9), rise = hw * 0.86, big = b.area > 380, top = h + rise, wall = hash1(b.nm * 7 + 2) < 0.5 ? WHITE : CREAM;
  use(TILE, TILES); quad(W(-ha - 0.5, h - 0.4, -hw - 0.6), W(ha - 0.3, h - 0.4, -hw - 0.6), W(ha - 0.3, top, 0), W(-ha - 0.5, top, 0)); quad(W(ha - 0.3, h - 0.4, hw + 0.6), W(-ha - 0.5, h - 0.4, hw + 0.6), W(-ha - 0.5, top, 0), W(ha - 0.3, top, 0));
  use(wall); tri(W(-ha, h, -hw), W(-ha, h, hw), W(-ha, top - 0.3, 0));
  // west front: a stepped gable higher than the roof, a round window, a cross
  const t = 0.45, z = [[-hw - 0.4, h * 0.94], [-hw - 0.4, h + rise * 0.35], [-hw * 0.62, h + rise * 0.62], [-hw * 0.30, top + 0.9], [hw * 0.30, top + 0.9], [hw * 0.62, h + rise * 0.62], [hw + 0.4, h + rise * 0.35], [hw + 0.4, h * 0.94]];
  for (const o of [ha + t, ha - t]) for (let i = 1; i < z.length - 1; i++) tri(W(o, z[0][1], z[0][0]), W(o, z[i][1], z[i][0]), W(o, z[i + 1][1], z[i + 1][0]));
  for (let i = 0; i < z.length - 1; i++) quad(W(ha - t, z[i][1], z[i][0]), W(ha + t, z[i][1], z[i][0]), W(ha + t, z[i + 1][1], z[i + 1][0]), W(ha - t, z[i + 1][1], z[i + 1][0]));
  box(W, ha, 0, t, hw + 0.4, 0, h * 0.94);
  use(DARK); { const m = 10, o = ha + t + 0.05, y = h + rise * 0.30, r = Math.min(1.1, hw * 0.2); for (let i = 1; i < m - 1; i++) tri(...[0, i, i + 1].map(q => W(o, y + Math.sin(q / m * 6.2832) * r, Math.cos(q / m * 6.2832) * r))); quad(W(o, 0.4, -1.1), W(o, 0.4, 1.1), W(o, 3.4, 1.1), W(o, 3.4, -1.1)); }
  let ct = top + 0.9;
  if (big) {
    // two bell towers flank the front
    for (const s of [-1, 1]) { const w = Math.min(2.4, hw * 0.3), tc = s * (hw + 0.4 - w * 0.6), y = top + 2.6; use(wall); box(W, ha - w * 0.5, tc, w, w, 0, y); use(DARK); for (const [o, q] of [[ha + w * 0.5 + 0.05, 0]]) quad(W(o, y - 3.2, tc - w * 0.4), W(o, y - 3.2, tc + w * 0.4), W(o, y - 0.9, tc + w * 0.4), W(o, y - 0.9, tc - w * 0.4)); use(TILE, TILES); hip(W, ha - w * 0.5, tc, w + 0.3, w + 0.3, y, w * 1.7); }
  }
  use(WHITE); box(W, ha, 0, 0.14, 0.14, ct, ct + 2.2); box(W, ha, 0, 0.14, 0.75, ct + 1.25, ct + 1.52);
  b.top = ct + 3;
}
function mosque(b) {
  const { cx, cz, ux, uz, ha, hc } = around(b), W = frame(cx, cz, ux, uz), y = b.h - b.par, r = clamp(hc * 0.42, 1.5, 4.2), green = hash1(b.nm * 5 + 1) < 0.5, d = green ? GREEN : WHITE;
  use(WHITE); lathe(W, 0, 0, [[r * 1.02, y], [r * 1.02, y + r * 0.55]], 12);
  use(d); lathe(W, 0, 0, [[r * 1.06, y + r * 0.55], ...domeRings(r * 1.06, y + r * 0.75, 1.05, 6)], 14);
  use(GILT, GOLD); lathe(W, 0, 0, [[0.10, y + r * 1.8], [0.05, y + r * 1.8 + 1.5]], 5);
  const mh = b.h + clamp(hc * 0.75, 3.5, 8), mr = clamp(hc * 0.085, 0.45, 0.9);
  for (const s of [-1, 1]) { const a = (ha - mr * 1.1) * s, c = hc - mr * 1.1; use(WHITE); lathe(W, a, c, [[mr * 1.15, 0], [mr, mh], [mr * 1.5, mh + 0.25], [mr * 1.5, mh + 0.55], [mr * 0.8, mh + 0.55], [mr * 0.8, mh + 2.2]], 8); use(d); lathe(W, a, c, domeRings(mr * 0.95, mh + 2.2, 1.25, 4), 8); }
  b.top = Math.max(y + r * 1.8 + 2, mh + 4);
}
/** tiers of tiled roof over the main one: temples, and the old mosque in the Malabar style */
function tiers(b, n, mast) {
  const { cx, cz, ux, uz, ha, hc } = around(b), W = frame(cx, cz, ux, uz); let y = b.hip ? b.h + b.hip.rise * 0.52 : b.h - b.par, a = ha * (b.hip ? 0.62 : 0.6), c = hc * (b.hip ? 0.5 : 0.6);
  if (b.grand) { a = Math.min(b.hip ? a : ha * 0.72, 19); c = Math.min(b.hip ? c : hc * 0.68, 14); } else { a = Math.min(a, 9); c = Math.min(c, 6.5); }
  for (let i = 0; i < n; i++) { use(CREAM); box(W, 0, 0, a * 0.86, c * 0.86, y - 0.6, y + 1.5); use(TILE, TILES); hip(W, 0, 0, a + 0.5, c + 0.5, y + 1.3, (c + 0.5) * 0.66); y += 1.3 + (c + 0.5) * 0.34; a *= 0.62; c *= 0.62; }
  const r = Math.max(0, a / 0.62 - c / 0.62 * 0.92), top = y + c / 0.62 * 0.36; use(GILT, GOLD); for (const q of r > 1 ? [-r, 0, r] : [0]) lathe(W, q, 0, [[0.05, top - 0.3], [0.24, top + 0.15], [0.05, top + 0.55], [0.02, top + 1.0]], 6);
  if (mast) {                                // the golden flagstaff stands in front
    for (const s of [1, -1]) { const p = W(s * (ha + 7), 0, 0); if (roadGrid.dist(p[0], p[2]) < 1.5 || nearestBuilding(p[0], p[2], 5) >= 0) continue; use(GREY); box(W, s * (ha + 7), 0, 0.9, 0.9, 0, 0.8); use(GILT, GOLD); lathe(W, s * (ha + 7), 0, [[0.17, 0.8], [0.12, 11], [0.3, 11.1], [0.02, 12]], 6); break; }
  }
  b.top = top + 1.5;
}

/** the Odathil Mosque: no dome and no minaret, but tier upon tier of copper roof over the whole hall, three gilt finials */
function odathil(b) {
  const r = Array.from(b.ring), n = r.length / 2, y = b.h - b.par, { ux, uz } = around(b); let A = 0, cx = 0, cz = 0;
  for (let i = 0; i < n; i++) { const j = (i + 1) % n, k = r[i * 2] * r[j * 2 + 1] - r[j * 2] * r[i * 2 + 1]; A += k; cx += (r[i * 2] + r[j * 2]) * k; cz += (r[i * 2 + 1] + r[j * 2 + 1]) * k; } cx /= 3 * A; cz /= 3 * A;
  const W = frame(cx, cz, ux, uz), e0 = grow(r, 1.0), e1 = grow(r, -5.4); use(COPPER, TILES); skirt(e0, y - 0.1, e1, y + 3.0); flat(e1, [], y + 3.0); use(DARK); skirt(e0, y - 0.35, e0, y - 0.1);
  let a = 11.6, c = 8.6, h = y + 2.9;
  for (let i = 0; i < 2; i++) { use(CREAM); box(W, 0, 0, a - 1.2, c - 1.2, h, h + 1.7); use(COPPER, TILES); const rise = i ? c * 0.72 : c * 0.40; if (i) hip(W, 0, 0, a, c, h + 1.4, rise); else { const q = (s, t, v) => [W(-a * s, v, -c * t), W(a * s, v, -c * t), W(a * s, v, c * t), W(-a * s, v, c * t)], lo = q(1, 1, h + 1.4), hi = q(0.62, 0.55, h + 1.4 + rise); for (let k = 0; k < 4; k++) quad(lo[k], lo[(k + 1) % 4], hi[(k + 1) % 4], hi[k]); quad(...hi); } h += 1.4 + rise - 0.2; a *= 0.70; c *= 0.66; }
  const q = Math.max(0, a / 0.70 - c / 0.66 * 0.92); use(GILT, GOLD); for (const o of [-q, 0, q]) lathe(W, o, 0, [[0.06, h - 0.2], [0.30, h + 0.35], [0.06, h + 0.85], [0.02, h + 1.5]], 6);
  b.top = h + 2;
}
/** the Thiruvangad Sree Ramaswami Temple. The map only has the outline of its grounds; the shrine is drawn the way such a
 *  temple is laid out: walled grounds, gatehouses, a cloister around the court, the copper-roofed sanctum in the middle */
function temple() {
  const T = MAP.lm.temple; if (!T) return; const r = Array.from(dec(T)), g = nearestBuilding(r[0], r[1], 120); delay = g < 0 ? 5 : B[g].delay; flood = 0.9;
  const cx = (r[0] + r[2] + r[4] + r[6]) / 4, cz = (r[1] + r[3] + r[5] + r[7]) / 4; let ux = (r[2] + r[4] - r[0] - r[6]) / 2, uz = (r[3] + r[5] - r[1] - r[7]) / 2; const l = Math.hypot(ux, uz); ux /= l; uz /= l;
  const W = frame(cx, cz, ux, uz), rect = (a, c, ha, hc) => [[-ha, -hc], [ha, -hc], [ha, hc], [-ha, hc]].flatMap(([p, q]) => { const v = W(a + p, 0, c + q); return [v[0], v[2]]; }), E = l / 2 - 3;
  // the wall around the grounds
  const w0 = grow(r, -1.2), w1 = grow(r, -1.8); use(LAT, LATERITE); skirt(w0, 0, w0, 2.3); skirt(w1, 0, w1, 2.3); use(TILE, TILES); { const m = grow(r, -1.5); skirt(grow(r, -0.95), 2.25, m, 2.65); skirt(grow(r, -2.05), 2.25, m, 2.65); }
  // gatehouses east and west
  for (const s of [1, -1]) { keepClear(rect(s * E, 0, 11, 11)); use(WHITE); box(W, s * E, 0, 3.4, 5.2, 0, 4.0); use(DARK); for (const o of [-3.45, 3.45]) quad(W(s * E + o, 0, -1.5), W(s * E + o, 0, 1.5), W(s * E + o, 3.0, 1.5), W(s * E + o, 3.0, -1.5)); const top = frame(cx, cz, -uz, ux); use(TILE, TILES); hip(top, 0, -s * E, 6.2, 4.4, 3.8, 1.7); use(CREAM); box(W, s * E, 0, 1.9, 3.7, 4.4, 6.3); use(TILE, TILES); hip(top, 0, -s * E, 4.7, 2.9, 6.1, 2.1); }
  // the cloister: four wings of tiled roof around the court
  const o = rect(-4, 0, 21, 17.5), i = grow(o, -7); keepClear(rect(0, 0, 30, 25)); use(SAND); flat(rect(-1, 0, 29, 22.5), [], 0.07); for (const s of [1, -1]) flat(rect(s * (E + 27) / 2, 0, (E - 27) / 2, 2.2), [], 0.065); use(WHITE); skirt(o, 0, o, 3.3); use(DARK); skirt(i, 0.6, i, 2.9); use(WHITE); skirt(grow(o, -6.9), 0, grow(o, -6.9), 0.7);
  use(TILE, TILES); { const m = grow(o, -3.5); skirt(grow(o, 0.9), 2.95, m, 5.3); skirt(grow(o, -7.9), 2.95, m, 5.3); }
  // the sanctum under two copper roofs, and the pavilion in front of it
  const copper = (a, h0, y0, h1, y1) => { const lo = rect(a, 0, h0, h0), hi = rect(a, 0, h1, h1); skirt(lo, y0, hi, y1); };
  use(WHITE); box(W, -6, 0, 4.6, 4.6, 0, 4.4); use(COPPER, TILES); copper(-6, 6.3, 3.9, 3.0, 6.7); use(CREAM); box(W, -6, 0, 3.1, 3.1, 6.2, 8.3); use(COPPER, TILES); hip(W, -6, 0, 4.5, 4.5, 8.0, 4.4); use(GILT, GOLD); lathe(W, -6, 0, [[0.08, 11.9], [0.42, 12.6], [0.08, 13.2], [0.02, 14.2]], 8);
  use(CREAM); for (const p of [-1, 1]) for (const q of [-1, 1]) box(W, 5 + p * 2.1, q * 2.1, 0.22, 0.22, 0, 3.3); use(COPPER, TILES); hip(W, 5, 0, 3.4, 3.4, 3.1, 2.6);
  // the golden flagstaff before the east gate of the cloister
  use(GREY); box(W, 25, 0, 1.3, 1.3, 0, 1.1); use(GILT, GOLD); lathe(W, 25, 0, [[0.26, 1.1], [0.17, 15], [0.42, 15.1], [0.03, 16.4]], 8);
  flood = 0;
}

// ---------------------------------------------------------------- the fort
export const FORT_WALL = 8.6;
const area2 = r => { let s = 0; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) s += r[j] * r[i + 1] - r[i] * r[j + 1]; return s; };
/** a closed ring moved outward by d (inward when negative) */
function grow(r, d) {
  const n = r.length / 2, s = area2(r) > 0 ? 1 : -1, o = [];
  for (let i = 0; i < n; i++) {
    const p = ((i + n - 1) % n) * 2, q = ((i + 1) % n) * 2, x = r[i * 2], z = r[i * 2 + 1]; let ax = x - r[p], az = z - r[p + 1], bx = r[q] - x, bz = r[q + 1] - z; const la = Math.hypot(ax, az) || 1, lb = Math.hypot(bx, bz) || 1; ax /= la; az /= la; bx /= lb; bz /= lb;
    let nx = (az + bz) * s, nz = -(ax + bx) * s; const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l; const k = d / Math.max(0.45, nx * az * s - nz * ax * s); o.push(x + nx * k, z + nz * k);
  }
  return o;
}
function flat(ring, holes, y) {
  const all = Array.from(ring), hi = []; for (const h of holes) { hi.push(all.length / 2); all.push(...h); }
  const t = Earcut.triangulate(all, hi, 2), v = i => [all[i * 2], y, all[i * 2 + 1]]; for (let i = 0; i < t.length; i += 3) tri(v(t[i]), v(t[i + 1]), v(t[i + 2]), [0, 1, 0], [0, 1, 0], [0, 1, 0]);
}
/** walls between two rings with the same number of corners */
function skirt(r0, y0, r1, y1) { const n = r0.length / 2; for (let i = 0; i < n; i++) { const j = (i + 1) % n; quad([r0[i * 2], y0, r0[i * 2 + 1]], [r0[j * 2], y0, r0[j * 2 + 1]], [r1[j * 2], y1, r1[j * 2 + 1]], [r1[i * 2], y1, r1[i * 2 + 1]]); } }
function fort() {
  const L = MAP.lm; if (!L.fort) return;
  const ring = Array.from(dec(L.fort)), court = Array.from(dec(L.court)), H = FORT_WALL, n = ring.length / 2; flood = 0.8;
  use(LAT, LATERITE); skirt(grow(ring, 1.3), 0, ring, H); skirt(court, 0, court, H);
  use(SOD, GRASS); flat(ring, [court], H);
  // parapet with gun openings
  use(LAT, LATERITE); const inner = grow(ring, -0.9);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, ax = ring[i * 2], az = ring[i * 2 + 1], bx = ring[j * 2], bz = ring[j * 2 + 1], cx = inner[i * 2], cz = inner[i * 2 + 1], dx = inner[j * 2], dz = inner[j * 2 + 1], l = Math.hypot(bx - ax, bz - az), m = Math.max(1, Math.round(l / 6.4));
    for (let k = 0; k < m; k++) {
      const t0 = k ? (k + 0.09) / m : 0, t1 = k < m - 1 ? (k + 0.91) / m : 1, P = (t, y, o) => (o ? [cx + (dx - cx) * t, y, cz + (dz - cz) * t] : [ax + (bx - ax) * t, y, az + (bz - az) * t]), y1 = H + 1.25;
      quad(P(t0, H, 0), P(t1, H, 0), P(t1, y1, 0), P(t0, y1, 0)); quad(P(t1, H, 1), P(t0, H, 1), P(t0, y1, 1), P(t1, y1, 1)); quad(P(t0, y1, 0), P(t1, y1, 0), P(t1, y1, 1), P(t0, y1, 1)); quad(P(t0, H, 1), P(t0, H, 0), P(t0, y1, 0), P(t0, y1, 1)); quad(P(t1, H, 0), P(t1, H, 1), P(t1, y1, 1), P(t1, y1, 0));
    }
  }
  // the gate: a taller block in the longest wall, an arch set well above the ground, steps up to it
  let gi = 0, gl = 0; for (let i = 0; i < n; i++) { const j = (i + 1) % n, l = Math.hypot(ring[j * 2] - ring[i * 2], ring[j * 2 + 1] - ring[i * 2 + 1]); if (l > gl) { gl = l; gi = i; } }
  const gj = (gi + 1) % n, ux = (ring[gj * 2] - ring[gi * 2]) / gl, uz = (ring[gj * 2 + 1] - ring[gi * 2 + 1]) / gl, s = area2(ring) > 0 ? 1 : -1, t = 0.28;
  // frame: a along the wall, c outward
  const gx = ring[gi * 2] + ux * gl * t, gz = ring[gi * 2 + 1] + uz * gl * t, W = (a, y, c) => [gx + a * ux + c * uz * s, y, gz + a * uz - c * ux * s], o = 2.62, sill = 2.4;
  use(LAT, LATERITE); box(W, 0, 0.6, 5.2, 2.0, 0, H + 2.4);
  use(CREAM); box(W, 0, 0.7, 5.5, 2.15, H + 2.4, H + 2.85); for (const q of [-1, 1]) box(W, q * 4.3, 2.62, 0.55, 0.2, 0, H + 2.4); box(W, 0, 2.62, 4.3, 0.12, H - 0.6, H - 0.1);
  const arch = (w, y0, y1, d) => { const m = 10, e = []; for (let i = 0; i <= m; i++) { const a = Math.PI * i / m; e.push([Math.cos(a) * w, y1 + Math.sin(a) * w]); } quad(W(-w, y0, d), W(w, y0, d), W(w, y1, d), W(-w, y1, d)); for (let i = 0; i < m; i++) tri(W(0, y1, d), W(e[i][0], e[i][1], d), W(e[i + 1][0], e[i + 1][1], d)); };
  use(WHITE); arch(2.15, sill, sill + 2.5, o + 0.05); use(DARK); arch(1.6, sill, sill + 2.4, o + 0.12);
  use(GREY); for (let i = 0; i < 8; i++) box(W, 0, o + 0.4 + (7 - i) * 0.55 / 1, 2.3, 0.4 + 0.01 * i, 0, sill * (i + 1) / 8);
  // the lighthouse: a round white tower of ten metres with a gallery, a glazed lantern and a red dome
  if (L.light) {
    const lx = L.light[0], lz = L.light[1], Q = frame(lx, lz, 1, 0), y = H; flood = 0.5;
    use(GREY); lathe(Q, 0, 0, [[3.5, y], [3.4, y + 0.7], [0, y + 0.7]], 8);
    use(WHITE); lathe(Q, 0, 0, [[2.45, y + 0.7], [1.95, y + 10.2], [2.3, y + 10.5], [2.75, y + 10.6], [2.75, y + 10.85], [1.45, y + 10.85], [1.45, y + 11.6]], 16);
    use(RED); lathe(Q, 0, 0, [[2.50, y + 3.6], [2.36, y + 5.4]].map(([r, h]) => [r + 0.0 - (h - y - 3.6) * 0.0, h]), 16);
    use(DARK); lathe(Q, 0, 0, [[1.32, y + 11.6], [1.32, y + 13.3]], 12); for (let i = 0; i < 10; i++) { const a = i * 0.62832; box(Q, Math.cos(a) * 2.62, Math.sin(a) * 2.62, 0.05, 0.05, y + 10.85, y + 11.85); } lathe(Q, 0, 0, [[2.66, y + 11.80], [2.66, y + 11.90], [2.58, y + 11.90]], 16);
    use(RED); lathe(Q, 0, 0, [[1.75, y + 13.2], ...domeRings(1.62, y + 13.35, 0.8, 5)], 14); lathe(Q, 0, 0, [[0.09, y + 14.6], [0.03, y + 16.2]], 5);
    LIGHT = [lx, y + 12.5, lz, delay];
  }
  flood = 0;
}
export let LIGHT = null;                     // the lamp of the lighthouse: x, y, z, build delay (see lights.js)

// ---------------------------------------------------------------- harbour
function harbour() {
  for (const m of MAP.lm.mole) {
    const r = Array.from(dec(m)), b = nearestBuilding(r[0], r[1], 300); delay = b < 0 ? 5 : B[b].delay;
    use(GREY, RUBBLE); skirt(grow(r, 4.2), -1.5, r, 2.7); flat(r, [], 2.7);
  }
  for (const m of MAP.lm.pier) {
    const r = Array.from(dec(m)), b = nearestBuilding(r[0], r[1], 300); delay = b < 0 ? 5 : B[b].delay;
    use(GREY); flat(r, [], 1.55); skirt(r, 1.15, r, 1.55); for (let i = 0; i < r.length; i += 2) box(frame(r[i], r[i + 1], 1, 0), 0, 0, 0.22, 0.22, -1, 1.2);
  }
}
/** granite boulders on the moles, on the headland below the fort and in rows along much of the open shore */
function rocks() {
  const rnd = rng(815), at = [], k = TIER === 2 ? 1 : TIER === 1 ? 0.6 : 0.3;
  const put = (x, z, y, s) => at.push([x, y, z, s]);
  for (const m of MAP.lm.mole) { const r = grow(Array.from(dec(m)), 2.2), n = r.length / 2; for (let i = 0; i < n; i++) { const j = (i + 1) % n, L = Math.hypot(r[j * 2] - r[i * 2], r[j * 2 + 1] - r[i * 2 + 1]); for (let d = rnd() * 2; d < L; d += (0.8 + rnd() * 1.3) / k) { const t = d / L, o = rnd() * 4.4 - 2.2; put(r[i * 2] + (r[j * 2] - r[i * 2]) * t + o * 0.7, r[i * 2 + 1] + (r[j * 2 + 1] - r[i * 2 + 1]) * t + o * 0.7, 0.2 + rnd() * 1.6, 0.8 + rnd() * 1.1); } } }
  const F = MAP.lm.light || [1e9, 1e9];
  for (const [ax, az, bx, bz] of BEACH) {
    const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz), mx = (ax + bx) / 2, mz = (az + bz) / 2; if (L < 0.5) continue;
    const head = Math.hypot(mx - F[0], mz - F[1]) < 420, wall = hash1(Math.floor(mx / 260) * 31 + Math.floor(mz / 260)) < 0.42; if (!head && !wall) continue;
    for (let d = rnd(); d < L; d += (head ? 0.9 + rnd() * 1.6 : 1.1 + rnd() * 1.2) / k) { const t = d / L, o = head ? rnd() * rnd() * 16 - 5 : rnd() * 5 - 1.5; put(ax + dx * t - dz / L * o, az + dz * t + dx / L * o, -0.25 + rnd() * 0.3, head ? 0.6 + rnd() * rnd() * 2.1 : 0.6 + rnd() * 0.8); }
  }
  if (!at.length) return;
  const im = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), patch(new THREE.MeshLambertMaterial({ color: 0xffffff }), { fColor: 'diffuseColor.rgb*=(0.72+0.5*vn(vWPos.xz*1.6+vWPos.y))*mix(0.55,1.0,smoothstep(0.0,0.7,vWPos.y));' }), at.length), o = new THREE.Object3D(), c = new THREE.Color();
  at.forEach((p, i) => { o.position.set(p[0], p[1], p[2]); o.rotation.set(rnd() * 6.28, rnd() * 6.28, rnd() * 6.28); o.scale.set(p[3], p[3] * (0.55 + rnd() * 0.3), p[3] * (0.7 + rnd() * 0.4)); o.updateMatrix(); im.setMatrixAt(i, o.matrix); im.setColorAt(i, c.setHex(rnd() < 0.6 ? 0x6f6a62 : 0x5b4c42).multiplyScalar(0.7 + rnd() * 0.5)); });
  im.instanceMatrix.needsUpdate = true; im.instanceColor.needsUpdate = true; im.castShadow = TIER > 0; im.receiveShadow = true; im.matrixAutoUpdate = false; im.frustumCulled = false; ctx.scene.add(im);
}
/** painted fishing boats: moored in the harbour, drawn up on the beach, a few out at sea */
function boats() {
  const rnd = rng(6061), at = [], H = MAP.lm.mole, far = (x, z, d) => at.every(b => Math.hypot(b[0] - x, b[1] - z) > d);
  if (H.length) {
    // the basin lies between the two longest moles
    const ms = H.map(m => Array.from(dec(m))).sort((a, b) => Math.abs(area2(b)) - Math.abs(area2(a))).slice(0, 2), cx = ms.reduce((s, r) => s + (r[0] + r[r.length >> 1 & ~1]) / 2, 0) / ms.length, cz = ms.reduce((s, r) => s + r[1], 0) / ms.length;
    for (let t = 0; t < 4000 && at.length < 74; t++) { const x = cx + (rnd() - 0.5) * 900, z = cz + (rnd() - 0.7) * 460; if (wetAt(x, z) !== 1 || wetAt(x + 14, z) !== 1 || wetAt(x - 14, z) !== 1 || wetAt(x, z - 14) !== 1 || ms.some(r => pip(x, z, grow(r, 9))) || !far(x, z, 9)) continue; const shore = [0, 1, 2, 3, 4, 5].some(k => wetAt(x + Math.cos(k * 1.047) * 62, z + Math.sin(k * 1.047) * 62) !== 1); if (!shore && rnd() > 0.10) continue; at.push([x, z, 0.72 + (rnd() - 0.5) * 0.35, 9 + rnd() * 5, 1]); }
  }
  for (const [ax, az, bx, bz] of BEACH) { const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz); if (L < 6 || az < 350) continue; for (let d = rnd() * 70; d < L; d += 16 + rnd() * 90) { const t = d / L, x = ax + dx * t + dz / L * 7, z = az + dz * t - dx / L * 7; if (wetAt(x, z) || nearestBuilding(x, z, 9) >= 0 || !far(x, z, 7)) continue; at.push([x, z, Math.atan2(-dz, dx) + 1.57 + (rnd() - 0.5) * 0.4, 6.5 + rnd() * 2.5, 0]); } }
  for (let t = 0; t < 26; t++) { const x = -1200 - rnd() * 2600 + t * 60, z = 500 + rnd() * 2600; if (wetAt(x, z) === 1 && far(x, z, 160)) at.push([x, z, rnd() * 6.28, 8 + rnd() * 5, 1]); }
  if (!at.length) return;
  // hull with a raised bow, a deck, and a little wheelhouse; x runs along the boat
  const P = [], K = [], f = (part, ...v) => { for (let i = 1; i < v.length - 1; i++) for (const q of [v[0], v[i], v[i + 1]]) { P.push(...q); K.push(part); } };
  const st = [[-0.5, 0.115, 0.075], [-0.2, 0.15, 0.07], [0.18, 0.13, 0.082], [0.5, 0.0, 0.135]];       // along, half width, height of the side
  for (let i = 0; i < 3; i++) { const a = st[i], b = st[i + 1]; for (const s of [-1, 1]) { f(1, [a[0], -0.03, a[1] * 0.55 * s], [b[0], -0.03, b[1] * 0.55 * s], [b[0], b[2], b[1] * s], [a[0], a[2], a[1] * s]); f(2, [a[0], a[2] * 0.72, 0], [b[0], b[2] * 0.72, 0], [b[0], b[2] * 0.72, b[1] * 0.9 * s], [a[0], a[2] * 0.72, a[1] * 0.9 * s]); } }
  f(1, [-0.5, -0.03, -0.063], [-0.5, -0.03, 0.063], [-0.5, 0.075, 0.115], [-0.5, 0.075, -0.115]);
  const bx = (x0, x1, w, y0, y1) => { const c = [[x0, -w], [x1, -w], [x1, w], [x0, w]]; for (let i = 0; i < 4; i++) { const p = c[i], q = c[(i + 1) % 4]; f(3, [p[0], y0, p[1]], [q[0], y0, q[1]], [q[0], y1, q[1]], [p[0], y1, p[1]]); } f(1, ...c.map(q => [q[0], y1, q[1]])); };
  bx(-0.36, -0.16, 0.075, 0.04, 0.19); bx(0.03, 0.045, 0.007, 0.05, 0.34);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('aPart', new THREE.Float32BufferAttribute(K, 1)); g.computeVertexNormals();
  const im = new THREE.InstancedMesh(g, patch(new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide }), {
    vPars: 'attribute float aPart;varying float vPart;', vMain: `vPart=aPart;
#ifdef USE_INSTANCING
{float s=instanceMatrix[1].x,ph=instanceMatrix[3].x*0.3+instanceMatrix[3].z*0.2;if(instanceMatrix[3].y>0.2)transformed.y+=(sin(uTime*1.1+ph)*0.018+position.x*sin(uTime*0.9+ph)*0.05+position.z*sin(uTime*1.3+ph)*0.16);}
#endif`,
    fPars: 'varying float vPart;', fColor: 'if(vPart>2.5)diffuseColor.rgb=mix(diffuseColor.rgb,vec3(0.72,0.72,0.68),0.72);else if(vPart>1.5)diffuseColor.rgb=vec3(0.20,0.145,0.095)*(0.8+0.4*vn(vWPos.xz*2.0));else diffuseColor.rgb=mix(diffuseColor.rgb,vec3(0.70),step(0.62,fract(vWPos.y*1.05+0.25))*0.5);',
  }), at.length), o = new THREE.Object3D(), c = new THREE.Color(), PAINT = [0x1f5fa8, 0x2a7fb8, 0xb8372a, 0x2f8a5b, 0xd8a628, 0x1d3f72, 0xc9602a];
  at.forEach((b, i) => { o.position.set(b[0], b[4] ? 0.3 : 0.12, b[1]); o.rotation.set(0, b[2], 0); o.scale.setScalar(b[3]); o.updateMatrix(); im.setMatrixAt(i, o.matrix); im.setColorAt(i, c.setHex(PAINT[Math.floor(rnd() * PAINT.length)])); });
  im.instanceMatrix.needsUpdate = true; im.instanceColor.needsUpdate = true; im.castShadow = true; im.receiveShadow = true; im.matrixAutoUpdate = false; im.frustumCulled = false; ctx.scene.add(im);
}

export function buildLandmarks() {
  // places of worship: the map says which faith, the outline is an ordinary building
  for (const b of B) {
    if (b.ty !== 7) continue; delay = b.delay; flood = b.grand ? 1 : 0; const nm = nameOf(b.nm);
    if (/odathil/i.test(nm)) odathil(b); else if (b.own) church(b); else if (b.faith === 2 && b.area > 60) mosque(b); else if (b.faith === 1) tiers(b, b.area > 260 ? 2 : 1, b.area > 110);
  }
  flood = 0;
  if (MAP.lm.fort) { const r = dec(MAP.lm.court), i = nearestBuilding((r[0] + r[4]) / 2, (r[1] + r[5]) / 2, 90); delay = i < 0 ? 4 : B[i].delay; fort(); }
  temple(); harbour();
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(G.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(G.n, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(G.c, 3)); g.setAttribute('aK', new THREE.Float32BufferAttribute(G.k, 3));
  const mat = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, side: THREE.DoubleSide }), {
    vPars: V_PARS, vMain: 'vK=aK;vNr=normal;' + RISE, fPars: 'varying vec3 vK;varying vec3 vNr;float gMet=0.0;',
    fColor: `{float kd=floor(vK.x+0.5),cd=length(vWPos-cameraPosition);vec3 n=normalize(vNr);vec2 p=vWPos.xz;float up=step(0.62,abs(n.y));
 vec2 tn=vec2(-n.z,n.x)/max(length(n.xz),0.01);float u=mix(dot(p,tn),p.x,up),v=mix(vWPos.y,p.y,up);
 diffuseColor.rgb*=0.88+0.20*vn(vec2(u,v)*0.55+3.0);
 if(kd==1.0){                                  // laterite: big pitted blocks, black with age under the parapet
  vec2 bp=vec2(u/0.70,v/0.36);bp.x+=0.5*mod(floor(bp.y),2.0);vec2 bf=fract(bp);float nb=1.0-smoothstep(30.0,170.0,cd);
  diffuseColor.rgb*=mix(1.0,0.78+0.44*h21(floor(bp)),nb);diffuseColor.rgb*=1.0-0.42*(1.0-step(0.06,bf.x)*step(0.10,bf.y))*nb;
  diffuseColor.rgb*=0.74+0.52*vn(vec2(u*0.22,v*0.5));
  diffuseColor.rgb=mix(diffuseColor.rgb,vec3(0.085,0.075,0.062),smoothstep(0.40,0.80,vn(vec2(u*0.45,v*0.10+5.0)))*0.60);
  diffuseColor.rgb=mix(diffuseColor.rgb,vec3(0.110,0.135,0.055),smoothstep(0.60,0.82,vn(vec2(u*0.16+20.0,v*0.35)))*0.45);
 }else if(kd==2.0){
  vec2 dn=length(n.xz)>0.1?normalize(n.xz):vec2(1.0,0.0),tc=vec2(dot(p,vec2(-dn.y,dn.x))/0.24,dot(p,dn)/0.30);float nt=1.0-smoothstep(16.0,130.0,cd);
  diffuseColor.rgb*=mix(1.0,(0.70+0.34*smoothstep(0.0,0.4,fract(tc.y)))*(0.86+0.18*cos(tc.x*6.2832)),nt)*(0.80+0.36*vn(p*0.42));
 }else if(kd==3.0){
  if(up>0.5){vec2 q=vec2(dot(p,vec2(0.91,0.41)),dot(p,vec2(-0.41,0.91)));float nc=1.0-smoothstep(40.0,260.0,cd);     // slabs of concrete, worn and stained
   diffuseColor.rgb=mix(vec3(0.42,0.40,0.36),vec3(0.30,0.28,0.25),vn(p*0.16))*(0.86+0.24*vn(p*1.3));diffuseColor.rgb*=1.0-0.30*nc*max(step(0.97,fract(q.x/5.0)),step(0.97,fract(q.y/5.0)));}
  else{diffuseColor.rgb*=0.45+0.95*vn(p*0.75+vWPos.y*0.9);diffuseColor.rgb*=0.78+0.44*vn(p*2.1-vWPos.y);}}
 else if(kd==4.0)gMet=1.0;
 else if(kd==5.0){diffuseColor.rgb*=0.75+0.5*vn(p*0.22);diffuseColor.rgb=mix(diffuseColor.rgb,vec3(0.30,0.20,0.12),smoothstep(0.55,0.75,vn(p*0.13+9.0))*0.7);}
 else diffuseColor.rgb*=1.0-0.10*vn(vec2(u*1.7,vWPos.y*0.18));}`,
    fRough: 'roughnessFactor=mix(roughnessFactor,0.36,gMet);metalnessFactor=gMet*0.35;',
    fEmis: 'totalEmissiveRadiance+=diffuseColor.rgb*vec3(1.0,0.79,0.52)*uLamp*0.55*vK.y*(1.0-0.75*abs(normalize(vNr).y))*smoothstep(34.0,2.0,vWPos.y);',      // floodlights after dark
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.customDepthMaterial = patchDepth('attribute vec3 aK;', RISE);
  mesh.castShadow = true; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; mesh.frustumCulled = false; ctx.scene.add(mesh);
  rocks(); boats();
  G.p = G.n = G.c = G.k = [];
}
