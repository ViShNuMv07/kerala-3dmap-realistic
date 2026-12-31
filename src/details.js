// The small things that make a city look lived in: air-conditioning units, water tanks and dishes on the roofs, helipads
// on the towers, tower cranes over the building sites, sunshades on the beach. All of it instanced, in tiles that are only
// drawn when the camera is near enough to see them.
import { THREE, ctx, TIER, rng, hash1, clamp, pip, L_REFLECT, L_WATER, L_FAR } from './core.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { nearOnly, weld } from './tiles.js';
import { patch, patchDepth, surf } from './atmo.js';
import { B, roofSpots, buildingAt } from './buildings.js';
import { BEACH, AREAS, wetAt } from './ground.js';
import { roadGrid } from './geo.js';

export const CRANES = [];          // [x, y, z, build delay] of the warning lights (see lights.js)
const TS = 320;
/** things rise with the building they stand on: aD = build delay in seconds, aB = height of the foot */
const GROW = `{float bk=clamp((uBuildT-aD)/uBuildDur,0.0,1.0);if(bk<1.0)transformed*=0.0;}`;
const col = (g, r, gr, b) => { const n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set([r, gr, b], i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.deleteAttribute('uv'); return g.index ? g.toNonIndexed() : g; };
const bx = (w, h, d, x, y, z, c) => col(new THREE.BoxGeometry(w, h, d).translate(x, y, z), ...c), cy = (r0, r1, h, x, y, z, c, n = 12) => col(new THREE.CylinderGeometry(r0, r1, h, n).translate(x, y, z), ...c);

function kit() {
  const G = [0.62, 0.61, 0.58], D = [0.06, 0.06, 0.065], W = [0.80, 0.79, 0.76];
  return [
    // packaged air conditioner with two fans, 1 m wide
    mergeGeometries([bx(1, 0.62, 0.62, 0, 0.37, 0, G), bx(0.96, 0.42, 0.01, 0, 0.36, 0.316, D), bx(0.96, 0.42, 0.01, 0, 0.36, -0.316, D), cy(0.21, 0.21, 0.03, -0.25, 0.69, 0, D), cy(0.21, 0.21, 0.03, 0.25, 0.69, 0, D), bx(1.02, 0.06, 0.64, 0, 0.03, 0, D)]),
    // water tank
    mergeGeometries([cy(0.5, 0.5, 0.86, 0, 0.53, 0, W, 14), cy(0.14, 0.5, 0.12, 0, 1.02, 0, W, 14), bx(0.9, 0.1, 0.9, 0, 0.05, 0, G)]),
    // satellite dish
    mergeGeometries([cy(0.03, 0.03, 0.5, 0, 0.25, 0, G, 6), col(new THREE.SphereGeometry(0.62, 14, 5, 0, 6.2832, 0, 0.75).rotateX(Math.PI).translate(0, 0.62, 0).rotateX(0.0), ...W)]),
    // duct running to a fan housing
    mergeGeometries([bx(1, 0.16, 0.16, 0, 0.26, 0, [0.70, 0.70, 0.69]), bx(0.2, 0.42, 0.34, 0.5, 0.21, 0, G), bx(0.05, 0.2, 0.05, -0.3, 0.1, 0, D), bx(0.05, 0.2, 0.05, 0.1, 0.1, 0, D)]),
    // long roof light: a ridge of dark glass in a pale curb
    mergeGeometries([bx(1, 0.5, 1, 0, 0.25, 0, W), col(new THREE.CylinderGeometry(0.5, 0.5, 0.96, 3, 1).rotateZ(Math.PI / 2).rotateX(Math.PI / 6).scale(1, 0.8, 0.92).translate(0, 0.55, 0), 0.10, 0.17, 0.22), ...[-0.33, 0, 0.33].map(x => bx(0.012, 0.9, 0.95, x, 0.52, 0, W))]),
  ];
}
function crane() {            // built 1 m = 1 m, mast 46 m, jib 44 m; scaled to its site
  const Y = [0.78, 0.50, 0.06], g = [], bar = (x0, y0, z0, x1, y1, z1, t) => { const d = new THREE.Vector3(x1 - x0, y1 - y0, z1 - z0), l = d.length(), b = new THREE.BoxGeometry(t, l, t); b.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())); b.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); g.push(col(b, ...Y)); };
  const w = 0.9, H = 46, step = TIER > 1 ? 2.3 : 5.75; for (const [a, c] of [[-w, -w], [w, -w], [w, w], [-w, w]]) bar(a, 0, c, a, H, c, 0.2);
  for (let y = 0, k = 0; y < H - 0.1; y += step, k++) { const s = k % 2 ? 1 : -1; bar(-w * s, y, -w, w * s, y + step, -w, 0.1); bar(-w * s, y, w, w * s, y + step, w, 0.1); bar(-w, y, -w * s, -w, y + step, w * s, 0.1); bar(w, y, -w * s, w, y + step, w * s, 0.1); }
  for (const z of [-0.7, 0.7]) bar(-14, H + 0.5, z, 44, H + 0.5, z, 0.18); bar(0, H + 2.4, 0, 43, H + 1.4, 0, 0.18); for (let x = 0; x < 43; x += step) { bar(x, H + 0.5, -0.7, x + step / 2, H + 2.2, 0, 0.09); bar(x + step / 2, H + 2.2, 0, x + step, H + 0.5, 0.7, 0.09); }
  bar(0, H, 0, 0, H + 8, 0, 0.5); bar(0, H + 8, 0, 30, H + 2.2, 0, 0.09); bar(0, H + 8, 0, -13, H + 0.6, 0, 0.09); g.push(bx(3.4, 2.6, 1.6, -12.4, H - 0.6, 0, [0.35, 0.34, 0.32]), bx(1.7, 2.1, 1.5, 1.6, H - 0.8, 1.3, [0.75, 0.75, 0.73])); bar(26, H + 0.4, 0, 26, H - 16, 0, 0.06);
  return mergeGeometries(g);
}
/** the shaded rows of the beach clubs, and helipads: flat coloured shapes */
function shade() { return mergeGeometries([cy(0.03, 0.03, 2.3, 0, 1.15, 0, [0.7, 0.6, 0.45], 5), col(new THREE.ConeGeometry(1.45, 0.5, 8, 1, true).translate(0, 2.4, 0), 0.92, 0.89, 0.82), bx(1.9, 0.12, 0.62, 0.2, 0.32, 0.95, [0.88, 0.86, 0.82]), bx(1.9, 0.12, 0.62, 0.2, 0.32, -0.95, [0.88, 0.86, 0.82])]); }

export function buildDetails() {
  const rnd = rng(2468), mat = patch(surf({ vertexColors: true, roughness: 0.6, side: THREE.DoubleSide }), { tex: false, noLamp: true, vPars: 'attribute float aD;', vMain: GROW, fColor: 'diffuseColor.rgb*=0.86+0.2*vn(vWPos.xz*1.7+vWPos.y);' }), dm = patchDepth('attribute float aD;', GROW), o = new THREE.Object3D();
  /** list entries: [x, y, z, turn, sx, sy, sz, delay] */
  const place = (model, list, dist, far) => {
    const geo = weld(model), T = new Map(); for (const e of list) { const k = far ? 0 : Math.floor((e[0] + 40000) / TS) * 1000 + Math.floor((e[2] + 40000) / TS); let a = T.get(k); if (!a) T.set(k, a = []); a.push(e); }
    for (const a of T.values()) {
      const g = new THREE.BufferGeometry(); for (const k in geo.attributes) g.setAttribute(k, geo.attributes[k]); if (geo.index) g.setIndex(geo.index);
      const m = new THREE.InstancedMesh(g, mat, a.length); m.customDepthMaterial = dm; a.forEach((e, i) => { o.position.set(e[0], e[1], e[2]); o.rotation.set(0, e[3], 0); o.scale.set(e[4], e[5], e[6]); o.updateMatrix(); m.setMatrixAt(i, o.matrix); });
      g.setAttribute('aD', new THREE.InstancedBufferAttribute(new Float32Array(a.map(e => e[7] + 1.4)), 1)); m.castShadow = m.receiveShadow = true; m.matrixAutoUpdate = false; m.computeBoundingSphere(); if (far) { m.layers.enable(L_REFLECT); m.layers.enable(L_WATER); m.layers.enable(L_FAR); } ctx.scene.add(m);
      if (!far) nearOnly(m, dist);
    }
  };
  if (TIER > 0) {
    // ---- roofs: machines in short rows along the building, the odd tank and dish on the villas
    const K = [[], [], [], [], []], dens = [0, 0.5, 0.85, 1][TIER];
    for (const i of roofSpots) {
      const b = B[i], y = b.h - b.par + 0.02, a0 = Math.atan2(-b.uz, b.ux), n = b.ring.length / 2, tower = b.h > 34, m = b.mum, s = Math.sqrt(b.area);
      const ok = (x, z, r) => [[r, 0], [-r, 0], [0, r], [0, -r]].every(([p, q]) => pip(x + p, z + q, b.ring) && !b.holes.some(h => pip(x + p, z + q, h))) && (!m || Math.abs((x - m[0]) * b.ux + (z - m[1]) * b.uz) > m[2] + r || Math.abs(-(x - m[0]) * b.uz + (z - m[1]) * b.ux) > m[3] + r);
      const spot = r => { for (let t = 0; t < 7; t++) { const x = b.bb[0] + rnd() * (b.bb[2] - b.bb[0]), z = b.bb[1] + rnd() * (b.bb[3] - b.bb[1]); if (ok(x, z, r)) return [x, z]; } return null; };
      const vast = b.area > 4000 && !tower, rows = Math.min(vast ? 180 : tower ? 7 : 4, Math.ceil(b.area / (vast ? 900 : tower ? 170 : 210))) * dens; if (n < 3) continue;
      if (vast) for (let u = -9; u <= 9; u++) for (let w = -11; w <= 11; w++) {                         // malls and halls: rows of roof lights
        const x = b.cx + b.ux * u * 46 - b.uz * w * 27, z = b.cz + b.uz * u * 46 + b.ux * w * 27; if (hash1(i * 31 + u * 57 + w * 101) < 0.86 && ok(x, z, 15)) K[4].push([x, y - 0.1, z, a0, 24, 2.2, 5, b.delay]);
      }
      for (let r = 0; r < rows; r++) { const k = vast ? 2.4 + rnd() * 2.2 : tower ? 2.6 + rnd() * 1.6 : 1.1 + rnd() * 0.8, p = spot(k); if (!p) continue; const len = 1 + Math.floor(rnd() * (vast ? 6 : tower ? 4 : 3)); for (let q = 0; q < len; q++) { const x = p[0] + b.ux * q * k * 1.25, z = p[1] + b.uz * q * k * 1.25; if (ok(x, z, k * 0.6)) K[0].push([x, y, z, a0, k, k * (0.85 + rnd() * 0.3), k, b.delay]); } }
      if (rnd() < (tower ? 0.5 : 0.42) * dens) { const k = tower ? 2.4 : 1.1 + rnd() * 0.7, p = spot(k * 0.6); if (p) for (let q = 0; q < (tower ? 3 : 1); q++) { const x = p[0] + b.ux * q * k * 1.1, z = p[1] + b.uz * q * k * 1.1; if (ok(x, z, k * 0.55)) K[1].push([x, y, z, 0, k, k, k, b.delay]); } }
      if (!tower && rnd() < 0.30 * dens) { const p = spot(0.7); if (p) K[2].push([p[0], y, p[1], rnd() * 6.28, 1.1 + rnd() * 0.5, 1.2, 1.1 + rnd() * 0.5, b.delay]); }
      if (s > 16 && rnd() < 0.6 * dens) { const k = 3 + rnd() * Math.min(9, s * 0.2), p = spot(k * 0.5); if (p) K[3].push([p[0], y, p[1], a0 + (rnd() < 0.4 ? 1.5708 : 0), k, 2.2, 2.2, b.delay]); }
    }
    const G = kit(); K.forEach((l, i) => place(G[i], l, [620, 520, 300, 480, 3200][i] * [0, 0.6, 0.85, 1][TIER]));
    // ---- the beach clubs
    const S = []; for (const [ax, az, bxx, bz] of BEACH) { const dx = bxx - ax, dz = bz - az, L = Math.hypot(dx, dz); if (L < 6 || hash1(Math.floor(ax / 220) * 57 + Math.floor(az / 220)) > 0.55) continue; for (let d = 2; d < L; d += 5) for (const f of [20, 25.5, 31]) { const t = d / L, x = ax + dx * t + dz / L * f, z = az + dz * t - dx / L * f; if (wetAt(x, z) || buildingAt(x, z) >= 0 || roadGrid.dist(x, z) < 2 || rnd() < 0.15) continue; S.push([x, 0, z, Math.atan2(-dz, dx) + 1.5708, 1, 1, 1, 1]); } }
    if (S.length) place(shade(), S, 520);
  }
  // ---- cranes over the towers under construction and the larger sites
  const C = [], sites = B.map((b, i) => i).filter(i => B[i].ty === 10 && B[i].h > 20 && B[i].area > 250).sort((a, b) => B[b].h - B[a].h).slice(0, TIER > 1 ? 34 : 14);
  for (const i of sites) { const b = B[i], r = b.ring, k = Math.floor(hash1(i * 3) * r.length / 2) * 2, dx = r[k] - b.cx, dz = r[k + 1] - b.cz, l = Math.hypot(dx, dz) || 1, s = (b.h + 22) / 46; C.push([r[k] + dx / l * 2.5, 0, r[k + 1] + dz / l * 2.5, hash1(i * 5) * 6.28, clamp(s, 1, 1.5), s, clamp(s, 1, 1.5), b.delay]); }
  for (const a of AREAS) { if (a.kind !== 'construction' || a.area < 6000 || C.length > (TIER > 1 ? 60 : 24)) continue; const x = a.cx, z = a.cz; if (buildingAt(x, z) >= 0 || wetAt(x, z) || roadGrid.dist(x, z) < 4) continue; const s = 1 + hash1(Math.floor(x)) * 0.5; C.push([x, 0, z, hash1(Math.floor(z)) * 6.28, s, s, s, 3]); }
  if (C.length) { place(crane(), C, 0, true); for (const c of C) CRANES.push(c[0], 54.6 * c[5], c[2], c[7]); }
  helipads(mat, dm);
}
/** round landing pads on some of the highest flat roofs */
function helipads(mat, dm) {
  const cv = document.createElement('canvas'); cv.width = cv.height = 256; const c = cv.getContext('2d'); c.fillStyle = '#5b6b62'; c.fillRect(0, 0, 256, 256); c.strokeStyle = '#f2f0e8'; c.lineWidth = 9; c.beginPath(); c.arc(128, 128, 106, 0, 7); c.stroke(); c.strokeStyle = '#e4b22a'; c.lineWidth = 6; c.beginPath(); c.arc(128, 128, 78, 0, 7); c.stroke(); c.fillStyle = '#f2f0e8'; c.fillRect(90, 80, 18, 96); c.fillRect(148, 80, 18, 96); c.fillRect(100, 119, 56, 18);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  const at = []; for (const i of roofSpots.slice().sort((a, b) => B[b].h - B[a].h)) { const b = B[i]; if (b.h < 90 || at.length >= 16) break; if (!b.mum || b.mum[2] < 6 || b.mum[3] < 5 || hash1(i * 91) > 0.55) continue; at.push([b.mum[0], b.h - b.par + b.mum[4] + 0.9, b.mum[1], Math.min(b.mum[2], b.mum[3]) * 1.25, b.delay]); }
  if (!at.length) return; const g = new THREE.CylinderGeometry(1, 0.9, 1, 32, 1), m = new THREE.InstancedMesh(g, [patch(surf({ color: 0xa9a59c }), { tex: false, vPars: 'attribute float aD;', vMain: GROW }), patch(surf({ map: t, roughness: 0.8 }), { tex: false, vPars: 'attribute float aD;', vMain: GROW }), patch(surf({ color: 0x77736b }), { tex: false, vPars: 'attribute float aD;', vMain: GROW })], at.length), o = new THREE.Object3D();
  at.forEach((a, i) => { o.position.set(a[0], a[1], a[2]); o.scale.set(a[3], 0.7, a[3]); o.updateMatrix(); m.setMatrixAt(i, o.matrix); }); g.setAttribute('aD', new THREE.InstancedBufferAttribute(new Float32Array(at.map(a => a[4] + 1.4)), 1));
  m.customDepthMaterial = dm; m.castShadow = m.receiveShadow = true; m.frustumCulled = false; m.matrixAutoUpdate = false; ctx.scene.add(m);
}
