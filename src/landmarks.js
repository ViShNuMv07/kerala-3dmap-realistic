// What makes the city recognisable gets models of its own: the spire of the Burj Khalifa, the Museum of the Future with
// its calligraphy, the Dubai Frame, the golden shells of the metro stations, domes and minarets, the moles and jetties
// along the coast, yachts, and the Dubai Fountain. They rise with the rest of the city.
import { THREE, MAP, U, ctx, dec, nameOf, hash1, rng, clamp, TIER, L_REFLECT, L_WATER, L_FAR } from './core.js';
import { Earcut } from 'three/src/extras/Earcut.js';
import { scatter, weld } from './tiles.js';
import { patch, patchDepth, surf, ATM_PARS } from './atmo.js';
import { LAYER } from './textures.js';
import { METRO, DECK_Y } from './geo.js';
import { B, groups, nearestBuilding } from './buildings.js';
import { QUAY, wetAt, keepClear, boxOf } from './ground.js';

const V_PARS = 'attribute vec3 aK;varying vec3 vK;varying vec3 vNr;';
const RISE = `{float bk=clamp((uBuildT-aK.z)/uBuildDur,0.0,1.0);float be=1.0-pow(1.0-bk,4.0);
transformed.y=(bk<=0.0)?-60.0:transformed.y*be-6.0*(1.0-be);}`;
const PLAIN = 0, STEEL = 1, SHELL = 2, RUBBLE = 3, GOLD = 4, FRAME = 5, GRASS = 6, PANE = 7;       // surfaces
const C = (h, k = 1) => { const c = new THREE.Color(h); return [c.r * k, c.g * k, c.b * k]; };
const SANDST = C(0xe3d5b8), WHITE = C(0xf0ece2), GREY = C(0xb3ada2), ROCK = C(0x9c9184), GILT = C(0xd9a441), CHAMP = C(0xc9a565), DARK = C(0x1b1e22), LAWN = C(0x526e3d), TURQ = C(0x2f8f96), METAL = C(0xaeb3b8);

const G = { p: [], n: [], c: [], k: [] };
let col = SANDST, kind = PLAIN, flood = 0, delay = 0;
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

// ---------------------------------------------------------------- mosques
function mosque(b) {
  const { cx, cz, ux, uz, ha, hc } = around(b), W = frame(cx, cz, ux, uz), y = b.h - b.par, big = b.area > 700, r = clamp(hc * 0.40, 1.6, 9), wall = b.wall.map(v => Math.pow(v / 255, 2.2)), d = hash1(b.key * 5 + 1) < 0.25 ? TURQ : hash1(b.key * 5 + 1) < 0.6 ? wall : WHITE;
  const dome = (a, c, r) => { use(wall); lathe(W, a, c, [[r * 1.04, y], [r * 1.04, y + r * 0.5]], 16); use(d); lathe(W, a, c, [[r * 1.08, y + r * 0.5], ...domeRings(r * 1.08, y + r * 0.72, 1.12, 8)], 24); use(GILT, GOLD); lathe(W, a, c, [[0.05 * r, y + r * 1.88], [0.09 * r, y + r * 2.0], [0.02 * r, y + r * 2.12], [0.015 * r, y + r * 2.6]], 6); };
  if (b.area > 90) dome(0, 0, r); if (big) for (const [i, j] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) dome(i * ha * 0.62, j * hc * 0.62, r * 0.36);
  const mh = b.h + clamp(Math.sqrt(b.area) * 0.75, 7, 34), mr = clamp(mh * 0.032, 0.7, 1.6);
  for (const e of big ? [-1, 1] : [1]) {
    const a = (ha - mr * 1.3) * e, c = hc - mr * 1.3, h1 = mh * 0.45, h2 = mh * 0.74; use(wall);
    lathe(W, a, c, [[mr * 1.25, 0], [mr * 1.25, h1], [mr * 1.7, h1 + 0.6], [mr * 1.7, h1 + 1.5]], 8); lathe(W, a, c, [[mr * 0.95, h1 + 0.6], [mr * 0.95, h2], [mr * 1.4, h2 + 0.6], [mr * 1.4, h2 + 1.4]], 16); lathe(W, a, c, [[mr * 0.62, h2 + 0.6], [mr * 0.62, mh], [mr * 0.85, mh + 0.3]], 12);
    use(d); lathe(W, a, c, [[mr * 0.85, mh + 0.3], ...domeRings(mr * 0.85, mh + 0.5, 1.5, 5)], 12); use(GILT, GOLD); lathe(W, a, c, [[0.06, mh + 0.5 + mr * 1.25], [0.03, mh + 3 + mr * 1.3]], 5);
  }
  b.top = Math.max(y + r * 2.6, mh + 4);
}

// ---------------------------------------------------------------- the Burj Khalifa: the maps end where the pinnacle begins
export let SPIRE = null;                     // its tip: x, y, z, build delay (see lights.js)
function spire() {
  let top = null; for (const b of B) if (/burj khalifa/i.test(nameOf(b.nm)) && (!top || b.h > top.h)) top = b; if (!top) return;
  const W = frame(top.cx, top.cz, 1, 0), y = top.h, r = Math.max(1.6, Math.sqrt(top.area) * 0.30); delay = top.delay; use(METAL, STEEL);
  lathe(W, 0, 0, [[r, y - 4], [r * 0.92, y + 10], [r * 0.60, y + 11], [r * 0.52, y + 30], [r * 0.30, y + 31], [r * 0.22, y + 52], [0.22, 828]], 16);
  for (const i of groups.get(top.grp) || []) B[i].top = 828; SPIRE = [top.cx, 829, top.cz, delay];
}

// ---------------------------------------------------------------- the Dubai Frame
function dubaiFrame() {
  const r = dec(MAP.lm.frame), [cx, cz, ux, uz] = boxOf(r), W = frame(cx, cz, ux, uz), H = 150, ha = 46.5, hc = 7.4, w = 10.5, b = nearestBuilding(cx, cz, 700); delay = b < 0 ? 7 : B[b].delay + 0.6; keepClear(r);
  use(GILT, FRAME); for (const s of [-1, 1]) box(W, s * (ha - w / 2), 0, w / 2, hc, 0, H); box(W, 0, 0, ha - w, hc * 0.98, H - 11.5, H - 0.1); box(W, 0, 0, ha - w, hc * 0.98, 0, 6.5);
  const under = (y) => quad(W(-ha + w, y, -hc), W(ha - w, y, -hc), W(ha - w, y, hc), W(-ha + w, y, hc)); under(H - 11.5);
  use(DARK, PANE); for (const c of [-1, 1]) for (const [y0, y1] of [[H - 8.4, H - 3.4]]) quad(W(-ha + w + 2, y0, c * (hc * 0.98 + 0.06)), W(ha - w - 2, y0, c * (hc * 0.98 + 0.06)), W(ha - w - 2, y1, c * (hc * 0.98 + 0.06)), W(-ha + w + 2, y1, c * (hc * 0.98 + 0.06)));
  for (const s of [-1, 1]) for (const c of [-1, 1]) quad(W(s * (ha - w / 2) - 1.5, 5, c * (hc + 0.06)), W(s * (ha - w / 2) + 1.5, 5, c * (hc + 0.06)), W(s * (ha - w / 2) + 1.5, H - 14, c * (hc + 0.06)), W(s * (ha - w / 2) - 1.5, H - 14, c * (hc + 0.06)));
}

// ---------------------------------------------------------------- metro stations: a shell of golden scales over the tracks
function stations() {
  for (const st of METRO.st) {
    const W = frame(st.x, st.z, st.dx, st.dz), hl = 66, hw = 15.5, nb = nearestBuilding(st.x, st.z, 400); delay = nb < 0 ? 4 : B[nb].delay;
    const prof = t => Math.pow(Math.max(0, 1 - Math.pow(Math.abs(t), 2.6)), 0.5), at = (t, f) => { const k = prof(t), c = Math.cos(f), s = Math.sin(f); return W(t * hl, DECK_Y - 4.6 + Math.pow(Math.max(0, s), 0.8) * (17.5 * k + 1.5), c * hw * (0.42 + 0.58 * k)); };
    const N = 26, M = 14; use(CHAMP, SHELL);
    for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) { const t0 = -1 + 2 * i / N, t1 = -1 + 2 * (i + 1) / N, f0 = j / M * Math.PI, f1 = (j + 1) / M * Math.PI; quad(at(t0, f0), at(t1, f0), at(t1, f1), at(t0, f1)); }
    use(DARK, PANE); box(W, 0, 0, hl * 0.62, 9.5, DECK_Y - 6, DECK_Y - 2.4); use(GREY); box(W, 0, 0, hl * 0.45, 7.5, 0, DECK_Y - 6);
    use(DARK, PANE); for (const c of [-1, 1]) quad(W(-hl * 0.40, 0.4, c * 7.56), W(hl * 0.40, 0.4, c * 7.56), W(hl * 0.40, 3.6, c * 7.56), W(-hl * 0.40, 3.6, c * 7.56));
    keepClear([[-hl * 0.45, -8], [hl * 0.45, -8], [hl * 0.45, 8], [-hl * 0.45, 8]].flatMap(q => { const p = W(q[0], 0, q[1]); return [p[0], p[2]]; }));
  }
}

// ---------------------------------------------------------------- the Museum of the Future
/** the sayings that run over the shell, white where there is glass */
function script() {
  const cv = document.createElement('canvas'); cv.width = 2048; cv.height = 1024; const c = cv.getContext('2d'); c.fillStyle = '#000'; c.fillRect(0, 0, 2048, 1024); c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.direction = 'rtl';
  const T = ['\u0627\u0644\u0645\u0633\u062a\u0642\u0628\u0644 \u0645\u0644\u0643 \u0644\u0645\u0646 \u064a\u0633\u062a\u0637\u064a\u0639 \u062a\u062e\u064a\u0644\u0647 \u0648\u062a\u0635\u0645\u064a\u0645\u0647 \u0648\u062a\u0646\u0641\u064a\u0630\u0647', '\u0627\u0644\u0645\u0633\u062a\u0642\u0628\u0644 \u0644\u0627 \u064a\u0646\u062a\u0638\u0631 \u0628\u0644 \u064a\u0645\u0643\u0646 \u062a\u0635\u0645\u064a\u0645\u0647 \u0648\u0628\u0646\u0627\u0624\u0647 \u0627\u0644\u064a\u0648\u0645', '\u0644\u0646 \u0646\u0639\u064a\u0634 \u0645\u0626\u0627\u062a \u0627\u0644\u0633\u0646\u064a\u0646 \u0648\u0644\u0643\u0646 \u064a\u0645\u0643\u0646 \u0623\u0646 \u0646\u0628\u062f\u0639 \u0634\u064a\u0626\u0627 \u064a\u0633\u062a\u0645\u0631 \u0644\u0645\u0626\u0627\u062a \u0627\u0644\u0633\u0646\u064a\u0646'];
  for (let r = 0; r < 6; r++) for (const dx of [0]) { c.save(); c.translate(1024 + dx, 86 + r * 171); let px = 128; c.font = '700 ' + px + 'px "Geeza Pro","Noto Naskh Arabic","Traditional Arabic","Segoe UI",serif'; const t = T[r % 3], w = c.measureText(t).width || 1; c.scale(2030 / w, 1.28); c.fillText(t, 0, 0); c.restore(); }
  const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t;
}
function museum() {
  const r = dec(MAP.lm.museum), [cx, cz, ux, uz] = boxOf(r), nb = nearestBuilding(cx, cz, 500), dl = nb < 0 ? 6 : B[nb].delay + 0.4, W = frame(cx, cz, ux, uz); keepClear(grow(r, 6)); delay = dl;
  use(LAWN, GRASS); lathe(W, 0, 0, [[62, 0], [54, 4.5], [44, 9], [36, 12.5], [30, 14]], 40, 0.72);
  // a ring standing on edge: thicker at the shoulders, its opening set off towards one side
  const NT = TIER > 1 ? 112 : 64, NF = TIER > 1 ? 44 : 24, pos = [], nor = [], uv = [], idx = [], P = (t, f) => {
    const ct = Math.cos(t), st = Math.sin(t), rr = 11.2 + 2.6 * Math.cos(t - 0.5), cr = Math.cos(f), sr = Math.sin(f), se = (v, e) => Math.sign(v) * Math.pow(Math.abs(v), e), k = se(cr, 0.86) * rr, a = ct * (29 + k) + 1.5, y = 45 + st * (24.5 + k), c = se(sr, 0.80) * (13.5 + 3.2 * Math.max(0, -st) + 1.5 * Math.cos(2 * t));
    return new THREE.Vector3(...W(a, y, c)); };
  const e = 1e-3, a = new THREE.Vector3(), b = new THREE.Vector3(); for (let i = 0; i <= NT; i++) for (let j = 0; j <= NF; j++) { const t = i / NT * 6.28318, f = j / NF * 6.28318 + 0.01, p = P(t, f); a.copy(P(t + e, f)).sub(P(t - e, f)); b.copy(P(t, f + e)).sub(P(t, f - e)); a.cross(b).normalize(); pos.push(p.x, p.y, p.z); nor.push(a.x, a.y, a.z); uv.push(i / NT * 2, j / NF); }
  const c0 = P(0, 0), n0 = new THREE.Vector3(nor[0], nor[1], nor[2]), out = c0.clone().sub(new THREE.Vector3(...W(0, 45, 0))); const flip = n0.dot(out) < 0; if (flip) for (let i = 0; i < nor.length; i++) nor[i] = -nor[i];
  for (let i = 0; i < NT; i++) for (let j = 0; j < NF; j++) { const p = i * (NF + 1) + j, q = p + NF + 1; if (flip) idx.push(p, q + 1, q, p, p + 1, q + 1); else idx.push(p, q, q + 1, p, q + 1, p + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('aUv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  const GR = `{float bk=clamp((uBuildT-${dl.toFixed(2)})/uBuildDur,0.0,1.0);float be=1.0-pow(1.0-bk,4.0);transformed.y=(bk<=0.0)?-90.0:transformed.y*be-6.0*(1.0-be);}`;
  const m = new THREE.Mesh(g, patch(surf({ color: 0x9da3a8, roughness: 0.24, metalness: 1, side: THREE.DoubleSide }), {
    uniforms: { uScript: { value: script() } }, vPars: 'attribute vec2 aUv;varying vec2 vUv2;', vMain: 'vUv2=aUv;' + GR, fPars: 'uniform sampler2D uScript;varying vec2 vUv2;float gW=0.0;',
    fColor: `{float w=texture2D(uScript,vec2(vUv2.x,vUv2.y)).r,fw=fwidth(vUv2.x)*600.0;gW=smoothstep(0.40,0.60,w);vec2 q=vUv2*vec2(46.0,34.0);q.x+=0.5*mod(floor(q.y),2.0);vec2 f=abs(fract(q)-0.5);float sm=max(smoothstep(0.485,0.5,f.x),smoothstep(0.48,0.5,f.y))*(1.0-smoothstep(0.02,0.12,fwidth(q.x)));
 diffuseColor.rgb*=1.0-0.35*sm;diffuseColor.rgb*=0.95+0.10*h21(floor(q));diffuseColor.rgb=mix(diffuseColor.rgb,vec3(0.02,0.026,0.032),gW);}`,
    fRough: 'roughnessFactor=mix(0.24,0.08,gW);metalnessFactor=1.0-0.85*gW;', fEmis: 'totalEmissiveRadiance+=vec3(1.0,0.93,0.80)*gW*uLamp*2.6+vec3(0.10,0.10,0.11)*(1.0-gW)*uLamp;',
  }));
  m.customDepthMaterial = patchDepth('', GR); m.castShadow = m.receiveShadow = true; m.matrixAutoUpdate = false; m.layers.enable(L_REFLECT); m.layers.enable(L_WATER); m.layers.enable(L_FAR); ctx.scene.add(m);
}

// ---------------------------------------------------------------- harbour
function harbour() {
  for (const m of MAP.lm.mole) {
    const r = Array.from(dec(m)), b = nearestBuilding(r[0], r[1], 300); delay = b < 0 ? 5 : B[b].delay;
    use(ROCK, RUBBLE); skirt(grow(r, 4.2), -1.5, r, 2.7); flat(r, [], 2.7);
  }
  for (const m of MAP.lm.pier) {
    const r = Array.from(dec(m)), b = nearestBuilding(r[0], r[1], 300); delay = b < 0 ? 5 : B[b].delay;
    use(GREY); flat(r, [], 1.55); skirt(r, 1.15, r, 1.55); for (let i = 0; i < r.length; i += 2) box(frame(r[i], r[i + 1], 1, 0), 0, 0, 0.22, 0.22, -1, 1.2);
  }
}
/** boulders on the moles and in rows along parts of the open shore */
function rocks() {
  const rnd = rng(815), at = [], k = TIER >= 2 ? 1 : TIER === 1 ? 0.6 : 0.3, put = (x, z, y, s) => at.push([x, y, z, s]);
  for (const m of MAP.lm.mole) { const r = grow(Array.from(dec(m)), 2.2), n = r.length / 2; for (let i = 0; i < n; i++) { const j = (i + 1) % n, L = Math.hypot(r[j * 2] - r[i * 2], r[j * 2 + 1] - r[i * 2 + 1]); for (let d = rnd() * 2; d < L; d += (0.9 + rnd() * 1.4) / k) { const t = d / L, o = rnd() * 4.4 - 2.2; put(r[i * 2] + (r[j * 2] - r[i * 2]) * t + o * 0.7, r[i * 2 + 1] + (r[j * 2 + 1] - r[i * 2 + 1]) * t + o * 0.7, 0.2 + rnd() * 1.6, 0.8 + rnd() * 1.1); } } }
  if (!at.length) return;
  const im = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), patch(surf({ color: 0xffffff }), { fColor: 'diffuseColor.rgb*=(0.72+0.5*vn(vWPos.xz*1.6+vWPos.y))*mix(0.55,1.0,smoothstep(0.0,0.7,vWPos.y));' }), at.length), o = new THREE.Object3D(), c = new THREE.Color();
  at.forEach((p, i) => { o.position.set(p[0], p[1], p[2]); o.rotation.set(rnd() * 6.28, rnd() * 6.28, rnd() * 6.28); o.scale.set(p[3], p[3] * (0.55 + rnd() * 0.3), p[3] * (0.7 + rnd() * 0.4)); o.updateMatrix(); im.setMatrixAt(i, o.matrix); im.setColorAt(i, c.setHex(rnd() < 0.6 ? 0xa39685 : 0x857a6c).multiplyScalar(0.75 + rnd() * 0.45)); });
  im.instanceMatrix.needsUpdate = true; im.instanceColor.needsUpdate = true; im.castShadow = TIER > 0; im.receiveShadow = true; im.layers.enable(L_WATER); scatter(im, 420, 1500);
}

// ---------------------------------------------------------------- yachts at the quays and out at sea, abras on the canal
function boats() {
  const rnd = rng(6061), at = [], far = (x, z, d) => at.every(b => Math.hypot(b[0] - x, b[1] - z) > d);
  for (const [ax, az, bx, bz] of QUAY) {
    const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz); if (L < 8) continue; const ox = -dz / L, oz = dx / L, busy = hash1(Math.floor(ax / 300) * 31 + Math.floor(az / 300)) < 0.45;
    for (let d = rnd() * 40; d < L; d += busy ? 15 + rnd() * 30 : 120 + rnd() * 200) { const t = d / L, len = busy ? 9 + rnd() * rnd() * 22 : 9 + rnd() * 4, o = 3 + len * 0.16, x = ax + dx * t + ox * o, z = az + dz * t + oz * o; if ([0, 1, 2, 3].every(k => wetAt(x + Math.cos(k * 1.57) * 5, z + Math.sin(k * 1.57) * 5) === 1) && far(x, z, len * 1.1)) at.push([x, z, Math.atan2(-dz, dx) + (rnd() < 0.5 ? Math.PI : 0), len, busy ? 0 : 1]); }
  }
  for (let t = 0; t < 900 && at.length < 420; t++) { const x = -3700 + rnd() * 4300, z = -4900 + rnd() * 6200; if (wetAt(x, z) === 1 && [0, 1, 2, 3, 4, 5].every(k => wetAt(x + Math.cos(k * 1.047) * 90, z + Math.sin(k * 1.047) * 90) !== 0) && far(x, z, 170)) at.push([x, z, rnd() * 6.28, 11 + rnd() * rnd() * 34, 0]); }
  if (!at.length) return;
  // x runs along the boat (1 long). Yacht: raked bow, two decks with dark windows, a swim platform
  const make = yacht => {
    const P = [], K = [], f = (part, ...v) => { for (let i = 1; i < v.length - 1; i++) for (const q of [v[0], v[i], v[i + 1]]) { P.push(...q); K.push(part); } };
    const st = yacht ? [[-0.5, 0.095, 0.055], [-0.25, 0.118, 0.075], [0.12, 0.112, 0.092], [0.36, 0.06, 0.106], [0.5, 0.0, 0.118]] : [[-0.5, 0.09, 0.085], [-0.2, 0.14, 0.06], [0.2, 0.14, 0.06], [0.5, 0.05, 0.095]];
    for (let i = 0; i < st.length - 1; i++) { const a = st[i], b = st[i + 1]; for (const s of [-1, 1]) { f(1, [a[0], -0.02, a[1] * 0.7 * s], [b[0] - (i === st.length - 2 ? 0.05 : 0), -0.02, b[1] * 0.6 * s], [b[0], b[2], b[1] * s], [a[0], a[2], a[1] * s]); f(2, [a[0], a[2] * 0.9, 0], [b[0], b[2] * 0.9, 0], [b[0], b[2] * 0.9, b[1] * 0.95 * s], [a[0], a[2] * 0.9, a[1] * 0.95 * s]); } }
    f(1, [-0.5, -0.02, -st[0][1] * 0.7], [-0.5, -0.02, st[0][1] * 0.7], [-0.5, st[0][2], st[0][1]], [-0.5, st[0][2], -st[0][1]]);
    const cab = (x0, x1, w, y0, y1, rk, part) => { const lo = [[x0, -w], [x1, -w], [x1, w], [x0, w]], hi = [[x0 + rk * 0.3, -w * 0.88], [x1 - rk, -w * 0.88], [x1 - rk, w * 0.88], [x0 + rk * 0.3, w * 0.88]]; for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; f(part, [lo[i][0], y0, lo[i][1]], [lo[j][0], y0, lo[j][1]], [hi[j][0], y1, hi[j][1]], [hi[i][0], y1, hi[i][1]]); } f(1, ...hi.map(q => [q[0], y1, q[1]])); };
    if (yacht) { cab(-0.34, 0.24, 0.088, 0.07, 0.125, 0.09, 3); cab(-0.38, 0.17, 0.098, 0.125, 0.135, 0.02, 1); cab(-0.22, 0.08, 0.068, 0.135, 0.175, 0.07, 3); cab(-0.26, 0.05, 0.075, 0.175, 0.183, 0.02, 1); cab(-0.12, -0.10, 0.05, 0.183, 0.23, 0.0, 1); }
    else { for (const x of [-0.26, 0.24]) for (const s of [-1, 1]) cab(x - 0.006, x + 0.006, 0.006, 0.05, 0.20, 0, 2); cab(-0.32, 0.30, 0.135, 0.20, 0.215, 0.02, 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('aPart', new THREE.Float32BufferAttribute(K, 1)); g.computeVertexNormals(); return weld(g);
  };
  const mat = patch(surf({ color: 0xffffff, side: THREE.DoubleSide, roughness: 0.3 }), {
    vPars: 'attribute float aPart;varying float vPart;', vMain: `vPart=aPart;
#ifdef USE_INSTANCING
{float ph=instanceMatrix[3].x*0.3+instanceMatrix[3].z*0.2;transformed.y+=sin(uTime*0.9+ph)*0.006+position.x*sin(uTime*0.7+ph)*0.012+position.z*sin(uTime*1.1+ph)*0.05;}
#endif`,
    fPars: 'varying float vPart;', fColor: 'if(vPart>2.5)diffuseColor.rgb=vec3(0.018,0.024,0.03);else if(vPart>1.5)diffuseColor.rgb=vec3(0.36,0.23,0.12)*(0.85+0.3*vn(vWPos.xz*2.0));',
    fEmis: 'if(vPart>2.5)totalEmissiveRadiance+=vec3(1.0,0.78,0.5)*uLamp*0.8*step(0.3,vn(vWPos.xz*0.6));',
  });
  for (const t of [0, 1]) {
    const list = at.filter(b => b[4] === t); if (!list.length) continue; const im = new THREE.InstancedMesh(make(t === 0), mat, list.length), o = new THREE.Object3D(), c = new THREE.Color(), H = t ? [0x7a4a24, 0x8a5a30, 0x5f3a1e] : [0xf4f4f2, 0xf4f4f2, 0xf4f4f2, 0xe4e6e8, 0x1c2a40];
    list.forEach((b, i) => { o.position.set(b[0], 0.12, b[1]); o.rotation.set(0, b[2], 0); o.scale.setScalar(b[3]); o.updateMatrix(); im.setMatrixAt(i, o.matrix); im.setColorAt(i, c.setHex(H[Math.floor(rnd() * H.length)])); });
    im.instanceMatrix.needsUpdate = true; im.instanceColor.needsUpdate = true; im.castShadow = im.receiveShadow = true; im.matrixAutoUpdate = false; im.frustumCulled = false; im.layers.enable(L_REFLECT); im.layers.enable(L_WATER); ctx.scene.add(im);
  }
}

// ---------------------------------------------------------------- the Dubai Fountain
let jets = null;
function fountain() {
  const at = []; (MAP.lm.jets || []).map(dec).forEach((r, ri) => { let s = 0; for (let i = 2; i < r.length; i += 2) { const dx = r[i] - r[i - 2], dz = r[i + 1] - r[i - 1], L = Math.hypot(dx, dz) || 1, st = TIER > 1 ? 2.6 : 5; for (let d = (st - s % st) % st; d < L; d += st) { const k = (s + d) / 40; at.push([r[i - 2] + dx * d / L, r[i - 1] + dz * d / L, ri, k]); } s += L; } });
  if (!at.length) return;
  const SEG = 8, P = [], I = []; for (let i = 0; i <= SEG; i++) P.push(-1, i / SEG, 0, 1, i / SEG, 0); for (let i = 0; i < SEG; i++) { const a = i * 2; I.push(a, a + 1, a + 3, a, a + 3, a + 2); }
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I); g.setAttribute('aJ', new THREE.InstancedBufferAttribute(new Float32Array(at.flat()), 4)); g.instanceCount = at.length;
  // every ring dances to its own rhythm: rows swinging, waves running round, and now and then the great shots
  const mat = mist => new THREE.ShaderMaterial({ uniforms: Object.assign({}, U), transparent: true, depthWrite: false, side: THREE.DoubleSide, defines: mist ? { MIST: 1 } : {}, vertexShader: `attribute vec4 aJ;uniform float uTime,uBuildT;varying vec2 vQ;varying float vH;varying vec3 vP;
void main(){float t=uTime*0.55,ph=aJ.w,r=aJ.z,act=smoothstep(-0.55,0.1,sin(uTime*0.045+1.2));
 float w=0.5+0.5*sin(t*1.7+ph*1.6+r*1.3),big=pow(max(0.0,sin(t*0.33+r*2.1)),10.0)*step(0.86,fract(ph*6.7+r*0.37));
 float h=act*(5.0+22.0*w*(0.4+0.6*sin(t*0.41+r)*sin(t*0.41+r))+88.0*big)*step(9.0,uBuildT)+0.01;vH=h;
 float y=position.y,sway=sin(t*1.15+ph*0.8+r*0.7)*0.30*(1.0-0.75*step(0.01,big));vec3 c=vec3(aJ.x,0.1,aJ.y);vec2 out_=normalize(vec2(sin(ph*6.2832/3.0+r),cos(ph*6.2832/3.0+r)));
 c.y+=h*(1.0-(1.0-y)*(1.0-y));c.xz+=out_*sway*h*y*y;vec3 v=normalize(cameraPosition-c);vec3 sd=normalize(cross(vec3(0.0,1.0,0.0),v));
 #ifdef MIST
 c.y+=h*0.10*y;c+=sd*position.x*(1.2+h*0.15*(0.45+y));      // the veil of spray that hangs around the jets
 #else
 c+=sd*position.x*(0.13+h*0.030*(0.18+y*1.2));
 #endif
 vQ=vec2(position.x,y);vP=c;gl_Position=projectionMatrix*viewMatrix*vec4(c,1.0);}`,
    fragmentShader: `varying vec2 vQ;varying float vH;varying vec3 vP;uniform float uLite;
#include <common>
` + ATM_PARS + `
void main(){float e=1.0-vQ.x*vQ.x,n=vn(vec2(vP.x*0.8+vP.z*0.8+vQ.x*3.0,vP.y*0.55-uTime*4.0))*0.6+vn(vec2(vP.x*2.3+vP.z*2.1,vP.y*1.7-uTime*7.0))*0.4;
 #ifdef MIST
 float a=e*e*e*smoothstep(1.0,0.35,vQ.y)*smoothstep(0.0,0.12,vQ.y)*(0.10+0.42*smoothstep(0.25,0.8,n))*0.42*smoothstep(3.0,12.0,vH);if(a<0.004)discard;
 #else
 // a solid column at the nozzle that breaks up into drops towards the top
 float a=e*mix(1.0,e,vQ.y)*smoothstep(1.02,0.5,vQ.y)*mix(0.85,smoothstep(0.30,0.85,n),smoothstep(0.05,0.8,vQ.y))*smoothstep(0.02,0.5,vH)*(0.80+0.20*uLamp);if(a<0.01)discard;
 #endif
 float back=pow(max(dot(normalize(vP-cameraPosition),uSunDir),0.0),4.0);
 vec3 c=vec3(0.80,0.86,0.90)*(uHor*0.62+uSunCol*(0.11+0.45*back))*(0.55+0.60*n)*(1.0-0.85*uNight)+vec3(1.0,0.90,0.72)*uLamp*1.25*exp(-vP.y*0.018);
 gl_FragColor=vec4(atmApply(c,vP),a);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}` });
  jets = new THREE.Mesh(g, mat(false)); jets.renderOrder = 31; jets.layers.enable(L_REFLECT); jets.layers.enable(L_WATER);
  const some = at.filter((_, i) => i % (TIER > 1 ? 4 : 5) === 0), g2 = new THREE.InstancedBufferGeometry(); g2.setAttribute('position', g.getAttribute('position')); g2.setIndex(I); g2.setAttribute('aJ', new THREE.InstancedBufferAttribute(new Float32Array(some.flat()), 4)); g2.instanceCount = some.length;
  const veil = new THREE.Mesh(g2, mat(true)); veil.renderOrder = 30;
  for (const o of [jets, veil]) { o.frustumCulled = false; o.matrixAutoUpdate = false; ctx.scene.add(o); }
}

export function buildLandmarks() {
  for (const b of B) { if (b.ty !== 7 || b.area < 45) continue; delay = b.delay; flood = 1; mosque(b); }
  flood = 0; spire(); if (MAP.lm.frame) { flood = 1; dubaiFrame(); flood = 0; } if (MAP.lm.museum) museum(); stations(); harbour();
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(G.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(G.n, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(G.c, 3)); g.setAttribute('aK', new THREE.Float32BufferAttribute(G.k, 3));
  const mat = patch(surf({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide }), {
    vPars: V_PARS, vMain: 'vK=aK;vNr=normal;' + RISE, fPars: 'varying vec3 vK;varying vec3 vNr;float gMet=0.0,gRo=0.85;vec3 gEm=vec3(0.0);',
    fColor: `{float kd=floor(vK.x+0.5),cd=length(vWPos-cameraPosition);vec3 n=normalize(vNr);vec2 p=vWPos.xz;float up=step(0.62,abs(n.y));
 vec2 tn=vec2(-n.z,n.x)/max(length(n.xz),0.01);float u=mix(dot(p,tn),p.x,up),v=mix(vWPos.y,p.y,up),nt=1.0-smoothstep(60.0,320.0,cd);
 if(kd==1.0){gMet=0.95;gRo=0.30;diffuseColor.rgb*=0.92+0.16*step(0.5,fract(vWPos.y/3.7));gEm=vec3(1.0,0.95,0.86)*uLamp*0.8;}
 else if(kd==2.0){                             // overlapping golden scales
  vec2 q=vec2(u/2.6,v/1.7);q.x+=0.5*mod(floor(q.y),2.0);vec2 f=fract(q);float k=1.0-smoothstep(120.0,700.0,cd);diffuseColor.rgb*=mix(1.0,0.78+0.34*f.y,k);diffuseColor.rgb*=1.0-0.4*k*max(step(0.965,f.x),step(0.95,f.y));diffuseColor.rgb*=0.94+0.12*h21(floor(q));gMet=0.85;gRo=0.36;gEm=vec3(1.0,0.72,0.36)*uLamp*0.10;
 }else if(kd==3.0){
  if(up>0.5){diffuseColor.rgb=mix(vec3(0.46,0.42,0.36),vec3(0.36,0.33,0.28),vn(p*0.16))*(0.86+0.24*vn(p*1.3));}else{diffuseColor.rgb*=0.45+0.95*vn(p*0.75+vWPos.y*0.9);diffuseColor.rgb*=0.78+0.44*vn(p*2.1-vWPos.y);}}
 else if(kd==4.0){gMet=0.9;gRo=0.28;}
 else if(kd==5.0){                             // the Frame: gilded steel pressed with interlocking rings
  vec2 q=vec2(u,v)/3.0,c1=fract(q)-0.5,c2=fract(q+0.5)-0.5;float w=max(fwidth(q.x),fwidth(q.y)),k=1.0-smoothstep(0.10,0.45,w),r=min(abs(length(c1)-0.42),abs(length(c2)-0.42));r=min(r,min(abs(length(c1)-0.20),abs(length(c2)-0.20)));
  float ln=1.0-smoothstep(0.02,0.05+w,r);diffuseColor.rgb*=mix(0.82,mix(1.08,0.45,ln),k);gMet=0.92;gRo=0.27+0.2*ln*k;gEm=vec3(1.0,0.74,0.36)*uLamp*0.16*mix(0.7,1.0-ln*0.6,k);}
 else if(kd==6.0){diffuseColor.rgb*=0.80+0.4*vn(p*0.22);if(nt>0.0)diffuseColor.rgb*=mix(vec3(1.0),texC(${LAYER.grass},p/2.4),0.8*nt);}
 else if(kd==7.0){float mu=max(step(0.93,fract(u/2.4)),step(0.94,fract(v/2.4)))*(1.0-smoothstep(200.0,700.0,cd));diffuseColor.rgb=mix(vec3(0.02,0.026,0.032),vec3(0.3),mu);gRo=mix(0.08,0.5,mu);gEm=vec3(1.0,0.80,0.55)*uLamp*(1.0-mu)*(0.8+0.5*vn(vec2(u*0.3,v*0.6)));}
 else{diffuseColor.rgb*=0.92+0.14*vn(vec2(u,v)*0.55+3.0);if(nt>0.0&&up<0.5)diffuseColor.rgb*=mix(vec3(1.0),texC(${LAYER.stone},vec2(u,v)/4.0),0.6*nt);}}`,
    fRough: 'roughnessFactor=gRo;metalnessFactor=gMet;',
    fEmis: 'totalEmissiveRadiance+=gEm+diffuseColor.rgb*vec3(1.0,0.79,0.52)*uLamp*0.60*vK.y*(1.0-0.75*abs(normalize(vNr).y))*smoothstep(60.0,2.0,vWPos.y);',      // floodlights after dark
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.customDepthMaterial = patchDepth('attribute vec3 aK;', RISE);
  mesh.castShadow = true; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; mesh.frustumCulled = false; mesh.layers.enable(L_REFLECT); mesh.layers.enable(L_WATER); mesh.layers.enable(L_FAR); ctx.scene.add(mesh);
  rocks(); boats(); fountain();
  G.p = G.n = G.c = G.k = [];
}
