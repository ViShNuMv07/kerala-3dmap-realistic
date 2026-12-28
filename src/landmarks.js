// All Saints Cathedral (Patthar Girja) is the best-known building on this map, so it gets a model of its
// own on top of its mapped outline: pitched slate roofs, the lantern tower over the crossing, west-front
// turrets and buttresses along the nave. It rises with the rest of the city and is floodlit after dark.
import { THREE, ctx, nameOf } from './core.js';
import { patch, patchDepth } from './atmo.js';
import { B } from './buildings.js';

const V_PARS = 'uniform float uDelay;varying float vWall;';
const V_MAIN = `vWall=1.0-abs(normal.y);{float bk=clamp((uBuildT-uDelay)/uBuildDur,0.0,1.0);float be=1.0-pow(1.0-bk,4.0);
transformed.y=(bk<=0.0)?-60.0:transformed.y*be-6.0*(1.0-be);}`;

export function buildLandmarks() {
  const b = B.find(x => x.cathedral && /all saints/i.test(nameOf(x.nm)));
  if (!b) return;
  // the long axis of the outline, and the crossing (where the outline is widest)
  const r = b.ring, n = r.length / 2; let sxx = 0, sxz = 0, szz = 0;
  for (let i = 0; i < n; i++) { const dx = r[i * 2] - b.cx, dz = r[i * 2 + 1] - b.cz; sxx += dx * dx; sxz += dx * dz; szz += dz * dz; }
  const ang = 0.5 * Math.atan2(2 * sxz, sxx - szz); let ux = Math.cos(ang), uz = Math.sin(ang);
  const pr = []; let a0 = 1e9, a1 = -1e9, c0 = 1e9, c1 = -1e9;
  for (let i = 0; i < n; i++) { const dx = r[i * 2] - b.cx, dz = r[i * 2 + 1] - b.cz, a = dx * ux + dz * uz, c = -dx * uz + dz * ux; pr.push([a, c]); a0 = Math.min(a0, a); a1 = Math.max(a1, a); c0 = Math.min(c0, c); c1 = Math.max(c1, c); }
  const cm = (c0 + c1) / 2, half = (c1 - c0) / 2, wide = pr.filter(p => Math.abs(p[1] - cm) > half * 0.72);
  if (wide.length < 2 || a1 - a0 < 40) return;
  let aT = wide.reduce((s, p) => s + p[0], 0) / wide.length;
  if (aT - a0 < a1 - aT) { ux = -ux; uz = -uz; aT = -aT; const t = a0; a0 = -a1; a1 = -t; for (const p of pr) { p[0] = -p[0]; p[1] = -p[1]; } }      // the nave is the long arm: make it point to -a
  const cmid = (Math.min(...pr.map(p => p[1])) + Math.max(...pr.map(p => p[1]))) / 2;
  const naveEnd = pr.filter(p => p[0] < aT - 14), naveHalf = Math.min(12, naveEnd.length ? (Math.max(...naveEnd.map(p => p[1])) - Math.min(...naveEnd.map(p => p[1]))) / 2 : 10);
  const naveC = naveEnd.length ? (Math.max(...naveEnd.map(p => p[1])) + Math.min(...naveEnd.map(p => p[1]))) / 2 : cmid;
  const W = (a, c) => [b.cx + a * ux - c * uz, b.cz + a * uz + c * ux];
  const H = b.h, pos = [], col = [];
  const C = (rr, g, bb) => { const k = new THREE.Color().setRGB(rr, g, bb, THREE.SRGBColorSpace); return [k.r, k.g, k.b]; };
  const STONE = C(0.80, 0.72, 0.60), STONE2 = C(0.74, 0.65, 0.53), RED = C(0.62, 0.40, 0.31), SLATE = C(0.34, 0.33, 0.34), DARK = C(0.10, 0.10, 0.11);
  const tri = (p, q, s, c) => { for (const v of [p, q, s]) { const w = W(v[0], v[1]); pos.push(w[0], v[2], w[1]); col.push(c[0], c[1], c[2]); } };
  const quad = (p, q, s, t, c) => { tri(p, q, s, c); tri(p, s, t, c); };
  /** box in the local frame: centre (a, c), half sizes, from y0 to y1 */
  const box = (a, c, ha, hc, y0, y1, cl, top = true) => {
    const k = [[a - ha, c - hc], [a + ha, c - hc], [a + ha, c + hc], [a - ha, c + hc]];
    for (let i = 0; i < 4; i++) { const p = k[i], q = k[(i + 1) % 4]; quad([p[0], p[1], y0], [q[0], q[1], y0], [q[0], q[1], y1], [p[0], p[1], y1], cl); }
    if (top) quad([k[0][0], k[0][1], y1], [k[1][0], k[1][1], y1], [k[2][0], k[2][1], y1], [k[3][0], k[3][1], y1], cl);
  };
  const pyramid = (a, c, ha, hc, y0, y1, cl) => { const k = [[a - ha, c - hc], [a + ha, c - hc], [a + ha, c + hc], [a - ha, c + hc]]; for (let i = 0; i < 4; i++) { const p = k[i], q = k[(i + 1) % 4]; tri([p[0], p[1], y0], [q[0], q[1], y0], [a, c, y1], cl); } };
  /** pitched roof with its ridge along a (from aA to aB); gable walls at open ends, a hip where hipB is set */
  const roofA = (aA, aB, c, hc, y0, y1, hipB) => {
    const rB = hipB ? aB - hc : aB;
    quad([aA, c - hc, y0], [aB, c - hc, y0], [rB, c, y1], [aA, c, y1], SLATE); quad([aB, c + hc, y0], [aA, c + hc, y0], [aA, c, y1], [rB, c, y1], SLATE);
    tri([aA, c - hc, y0], [aA, c, y1], [aA, c + hc, y0], STONE);
    if (hipB) tri([aB, c - hc, y0], [aB, c + hc, y0], [rB, c, y1], SLATE); else tri([aB, c + hc, y0], [aB, c, y1], [aB, c - hc, y0], STONE);
  };
  const roofC = (cA, cB, a, ha, y0, y1) => {           // ridge across the building (the transepts)
    quad([a - ha, cA, y0], [a - ha, cB, y0], [a, cB, y1], [a, cA, y1], SLATE); quad([a + ha, cB, y0], [a + ha, cA, y0], [a, cA, y1], [a, cB, y1], SLATE);
    tri([a - ha, cA, y0], [a, cA, y1], [a + ha, cA, y0], STONE); tri([a + ha, cB, y0], [a, cB, y1], [a - ha, cB, y0], STONE);
  };
  const ridge = H + 7.5, tH = 6.2;                       // tower half-width
  // roofs
  roofA(a0 + 0.6, aT, naveC, naveHalf - 0.5, H, ridge, false);
  roofA(aT, a1 - 0.8, cmid, Math.min(naveHalf, 10) - 0.8, H, ridge - 1, true);
  roofC(cmid - half + 0.5, cmid + half - 0.5, aT, 7.4, H, ridge - 0.5);
  // the lantern tower over the crossing
  const tTop = H + 20;
  box(aT, cmid, tH, tH, H - 1, tTop, STONE, false);
  box(aT, cmid, tH + 0.35, tH + 0.35, tTop - 1.2, tTop + 0.9, RED);                 // parapet band
  pyramid(aT, cmid, tH - 0.6, tH - 0.6, tTop + 0.9, tTop + 9.5, SLATE);
  for (const [sa, sc] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { box(aT + sa * tH, cmid + sc * tH, 0.95, 0.95, H + 2, tTop + 3.6, STONE2); pyramid(aT + sa * tH, cmid + sc * tH, 1.15, 1.15, tTop + 3.6, tTop + 7.4, STONE2); }
  // tall belfry openings, two a side
  for (let s = 0; s < 4; s++) for (const o of [-2.5, 2.5]) {
    const e = tH + 0.06, y0 = ridge + 2.2, y1 = tTop - 2.6, w = 1.15;
    const P4 = s === 0 ? [[aT + o - w, cmid - e], [aT + o + w, cmid - e]] : s === 1 ? [[aT + e, cmid + o - w], [aT + e, cmid + o + w]] : s === 2 ? [[aT + o + w, cmid + e], [aT + o - w, cmid + e]] : [[aT - e, cmid + o + w], [aT - e, cmid + o - w]];
    quad([P4[0][0], P4[0][1], y0], [P4[1][0], P4[1][1], y0], [P4[1][0], P4[1][1], y1], [P4[0][0], P4[0][1], y1], DARK);
    tri([P4[0][0], P4[0][1], y1], [P4[1][0], P4[1][1], y1], [(P4[0][0] + P4[1][0]) / 2, (P4[0][1] + P4[1][1]) / 2, y1 + 1.5], DARK);
  }
  // west front: two turrets and a great window
  for (const sc of [-1, 1]) { box(a0 + 1.2, naveC + sc * (naveHalf - 0.4), 1.5, 1.5, 0, H + 5.5, STONE2); pyramid(a0 + 1.2, naveC + sc * (naveHalf - 0.4), 1.7, 1.7, H + 5.5, H + 10, SLATE); }
  { const e = a0 - 0.08, w = 2.6, y0 = 5.5, y1 = H - 1.5; quad([e, naveC + w, y0], [e, naveC - w, y0], [e, naveC - w, y1], [e, naveC + w, y1], DARK); tri([e, naveC + w, y1], [e, naveC - w, y1], [e, naveC, y1 + 3.4], DARK); }
  // buttresses along the nave and at the transept ends
  for (let a = a0 + 6; a < aT - 9; a += 6.2) for (const sc of [-1, 1]) { box(a, naveC + sc * (naveHalf + 0.45), 0.6, 0.9, 0, H - 2.5, STONE2); pyramid(a, naveC + sc * (naveHalf + 0.45), 0.7, 1.0, H - 2.5, H - 0.6, STONE2); }
  for (const sc of [-1, 1]) for (const sa of [-1, 1]) { box(aT + sa * 6.8, cmid + sc * (half - 0.3), 0.9, 0.9, 0, H + 3, STONE2); pyramid(aT + sa * 6.8, cmid + sc * (half - 0.3), 1.05, 1.05, H + 3, H + 6, SLATE); }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  const uDelay = { value: b.delay };
  const mat = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0, side: THREE.DoubleSide }), {
    uniforms: { uDelay }, vPars: V_PARS, vMain: V_MAIN, fPars: 'varying float vWall;',
    fColor: 'diffuseColor.rgb*=0.86+0.22*vn(vWPos.xz*0.9+vWPos.y*0.7);',
    fEmis: 'totalEmissiveRadiance+=diffuseColor.rgb*vec3(1.0,0.78,0.50)*uLamp*0.5*(0.25+0.75*vWall)*smoothstep(52.0,6.0,vWPos.y);',      // floodlights after dark
  });
  const mesh = new THREE.Mesh(g, mat);
  const dm = patchDepth('uniform float uDelay;', V_MAIN.replace('vWall=1.0-abs(normal.y);', '')), old = dm.onBeforeCompile; dm.onBeforeCompile = sh => { old(sh); sh.uniforms.uDelay = uDelay; };
  mesh.customDepthMaterial = dm;
  mesh.castShadow = true; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; mesh.frustumCulled = false;
  ctx.scene.add(mesh);
  b.top = tTop + 10;                                     // the tour keeps clear of the spire
}
