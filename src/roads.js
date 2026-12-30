// Roads with painted markings, footpaths, flyovers with ramps and pillars, railway tracks and platforms, street lamps.
import { THREE, MAP, ctx, dec, TIER, clamp, rng } from './core.js';
import { Earcut } from 'three/src/extras/Earcut.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { patch } from './atmo.js';
import { ROADS, RAILS, roadGrid, ribbon, disc } from './geo.js';
import { buildingAt } from './buildings.js';

export const LAMPS = [];           // [x, y, z] of every lamp head (used by the night lighting)
export const SIDE_LIGHTS = [];     // dim lights along residential streets

const V_PARS = 'attribute vec4 aRd;attribute float aLen;varying vec4 vRd;varying float vLen;';
const V_MAIN = 'vRd=aRd;vLen=aLen;';
const F_PARS = `varying vec4 vRd;varying float vLen;
float lineAt(float lat,float p,float w,float aa){return 1.0-smoothstep(w*0.5-aa,w*0.5+aa,abs(lat-p));}`;
const F_COLOR = `{
 float s=vRd.x,d=vRd.y,cls=floor(vRd.z+0.5),hw=vRd.w,lat=s*hw;
 float cap=step(99.5,cls);cls=mod(cls,100.0);
 float aa=fwidth(lat)+0.0001,aad=fwidth(d);
 float cd=length(vWPos-cameraPosition),nearK=1.0-smoothstep(40.0,300.0,cd);
 vec3 c;
 if(cls>8.5&&cls<9.5){
  c=vec3(0.20,0.18,0.155)*(0.8+0.4*vn(vWPos.xz*1.4));
  float sl=step(fract(d/0.62),0.4)*step(abs(lat),1.3)*(1.0-smoothstep(0.15,0.5,aad));
  c=mix(c,vec3(0.40,0.38,0.35),sl*0.8);
  float rl=max(lineAt(lat,0.84,0.13,aa),lineAt(lat,-0.84,0.13,aa))*(1.0-smoothstep(0.5,1.6,aa));
  c=mix(c,vec3(0.30,0.31,0.33),rl);
  c=mix(c,vec3(0.25,0.22,0.19),smoothstep(0.75,1.0,abs(s))*0.6);
 }else if(cls>19.5){
  c=vec3(0.44,0.42,0.39)*(0.88+0.24*vn(vWPos.xz*0.6));
  vec2 pv=fract(vWPos.xz*2.0);c*=1.0-0.10*step(0.9,max(pv.x,pv.y))*nearK;
  c*=1.0-0.28*smoothstep(0.80,1.0,abs(s));
 }else{
  float minor=step(4.5,cls),tiny=step(5.5,cls),pathK=step(6.5,cls);
  c=mix(vec3(0.075,0.077,0.082),vec3(0.105,0.102,0.098),minor);c=mix(c,vec3(0.15,0.145,0.135),tiny);
  c=mix(c,cls>7.5?vec3(0.30,0.28,0.26):vec3(0.34,0.29,0.22),pathK);
  c*=0.86+0.28*vn(vWPos.xz*0.35);
  c*=0.94+0.12*vn(vec2(d*0.07,lat*1.6))*nearK;
  float endK=smoothstep(2.0,9.0,min(d,vLen-d))*(1.0-cap);
  float edge=smoothstep(mix(0.72,0.5,minor),1.0,abs(s));
  c=mix(c,vec3(0.30,0.275,0.23),edge*mix(0.45,0.7,minor)*mix(0.35,1.0,endK)*(1.0-cap));
  float mk=0.0;float fade=(1.0-smoothstep(0.3,0.9,aa))*endK*(1.0-step(4.5,cls));
  float dash=step(fract(d/9.0),0.38)*(1.0-smoothstep(1.5,4.5,aad))+0.38*smoothstep(1.5,4.5,aad);
  if(cls<0.5){mk=max(lineAt(lat,0.13,0.11,aa),lineAt(lat,-0.13,0.11,aa));mk=max(mk,max(lineAt(lat,hw*0.5,0.11,aa),lineAt(lat,-hw*0.5,0.11,aa))*dash);}
  else if(cls<1.5||(cls>2.5&&cls<3.5)){mk=lineAt(lat,0.0,0.11,aa)*dash;}
  else if(cls<2.5){mk=lineAt(lat,0.0,0.12,aa)*dash;}
  else{mk=lineAt(lat,0.0,0.10,aa)*dash*0.7;}
  if(cls<3.5)mk=max(mk,max(lineAt(lat,hw-0.45,0.10,aa),lineAt(lat,-(hw-0.45),0.10,aa))*0.8);
  c=mix(c,vec3(0.62,0.62,0.58),mk*fade*(0.65+0.35*vn(vWPos.xz*0.8)));
 }
 diffuseColor.rgb=c;}`;

const acc = () => ({ pos: [], att: [], idx: [], len: [] });
function finish(o, reveal, po, order) {
  if (!o.idx.length) return null;
  const g = new THREE.BufferGeometry(), n = o.pos.length / 3;
  g.setAttribute('position', new THREE.Float32BufferAttribute(o.pos, 3));
  const nr = new Float32Array(n * 3); for (let i = 1; i < nr.length; i += 3) nr[i] = 1; g.setAttribute('normal', new THREE.BufferAttribute(nr, 3));
  g.setAttribute('aRd', new THREE.Float32BufferAttribute(o.att, 4));
  g.setAttribute('aLen', new THREE.Float32BufferAttribute(o.len, 1));
  g.setIndex(o.idx);
  const m = new THREE.Mesh(g, patch(new THREE.MeshLambertMaterial({ polygonOffset: true, polygonOffsetFactor: -po, polygonOffsetUnits: -po }), { reveal, vPars: V_PARS, vMain: V_MAIN, fPars: F_PARS, fColor: F_COLOR }));
  m.receiveShadow = true; m.matrixAutoUpdate = false; m.frustumCulled = false; m.renderOrder = order; ctx.scene.add(m); return m;
}
const polyLen = p => { let l = 0; for (let i = 2; i < p.length; i += 2) l += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]); return l; };
function addRibbon(o, p, hw, y, cls, ys) {
  const n0 = o.pos.length / 3; ribbon(o, p, hw, y, cls, ys);
  const L = polyLen(p); for (let i = o.pos.length / 3 - n0; i > 0; i--) o.len.push(L);
}
function addDisc(o, x, z, hw, y, cls) { const n0 = o.pos.length / 3; disc(o, x, z, hw, y, cls + 100); for (let i = o.pos.length / 3 - n0; i > 0; i--) o.len.push(1); }

/** offset a polyline sideways (positive = left of travel) */
function offsetLine(p, off) {
  const n = p.length / 2, o = new Float32Array(p.length);
  for (let i = 0; i < n; i++) {
    let ax = 0, az = 0, bx = 0, bz = 0; const x = p[i * 2], z = p[i * 2 + 1];
    if (i > 0) { ax = x - p[i * 2 - 2]; az = z - p[i * 2 - 1]; const l = Math.hypot(ax, az) || 1; ax /= l; az /= l; }
    if (i < n - 1) { bx = p[i * 2 + 2] - x; bz = p[i * 2 + 3] - z; const l = Math.hypot(bx, bz) || 1; bx /= l; bz /= l; }
    if (i === 0) { ax = bx; az = bz; } if (i === n - 1) { bx = ax; bz = az; }
    let tx = ax + bx, tz = az + bz; const tl = Math.hypot(tx, tz); if (tl < 1e-4) { tx = ax; tz = az; } else { tx /= tl; tz /= tl; }
    const lx = tz, lz = -tx, c = Math.max(0.4, lx * az - lz * ax), m = off / c;      // left of travel = (dz, -dx)
    o[i * 2] = x + lx * m; o[i * 2 + 1] = z + lz * m;
  }
  return o;
}

export function buildRoads() {
  const main = acc(), minor = acc(), paths = acc(), rail = acc(), walk = acc();
  const cpos = [], ccol = [], cidx = [];          // concrete: flyover structure and platforms
  const quad = (a, b, c2, d, col) => { const k = cpos.length / 3; cpos.push(...a, ...b, ...c2, ...d); for (let i = 0; i < 4; i++) ccol.push(col[0], col[1], col[2]); cidx.push(k, k + 1, k + 2, k, k + 2, k + 3); };
  const CON = [0.36, 0.35, 0.33], CON2 = [0.27, 0.26, 0.245], PLT = [0.42, 0.40, 0.37];
  const rnd = rng(4242), lampList = []; let alt = 1;
  const lampStep = TIER === 2 ? 36 : TIER === 1 ? 48 : 70;

  ROADS.forEach((r, i) => {
    const p = r.pts, n = p.length / 2, yj = (i % 12) * 0.003;
    if (r.path) { addRibbon(paths, p, r.hw, 0.07 + yj, r.k === 8 || r.k === 11 ? 8 : 7, null); return; }
    if (!r.main) {
      const cls = r.k === 6 || r.k === 7 ? 6 : 5;
      addRibbon(minor, p, r.hw, 0.09 + yj, cls, null);
      addDisc(minor, p[0], p[1], r.hw, 0.088 + yj, cls); addDisc(minor, p[n * 2 - 2], p[n * 2 - 1], r.hw, 0.088 + yj, cls);
      // a sparse string of dim lights so the lanes read at night
      if (r.k <= 5) { let d = rnd() * 40; for (let k = 1; k < n; k++) { const ax = p[k * 2 - 2], az = p[k * 2 - 1], bx = p[k * 2], bz = p[k * 2 + 1], L = Math.hypot(bx - ax, bz - az); while (d < L) { const t = d / L; SIDE_LIGHTS.push(ax + (bx - ax) * t, 5.5, az + (bz - az) * t); d += 46 + rnd() * 30; } d -= L; } }
      return;
    }
    const link = !!(r.f & 8), round = !!(r.f & 32);
    const cls = r.oneway || link ? (r.k <= 1 ? 1 : 3) : r.k <= 1 ? 0 : r.k === 2 ? 2 : 4;
    addRibbon(main, p, r.hw, 0.11 + yj, cls, r.ys);
    if (!r.ys) { addDisc(main, p[0], p[1], r.hw, 0.108 + yj, cls); addDisc(main, p[n * 2 - 2], p[n * 2 - 1], r.hw, 0.108 + yj, cls); }
    // ---- flyover structure
    if (r.ys) {
      const L = offsetLine(p, r.hw), R = offsetLine(p, -r.hw), L2 = offsetLine(p, r.hw + 0.28), R2 = offsetLine(p, -r.hw - 0.28);
      let since = 14;
      for (let k = 0; k < n - 1; k++) {
        const y0 = r.ys[k] + 0.11, y1 = r.ys[k + 1] + 0.11, b0 = Math.max(0, y0 - 1.15), b1 = Math.max(0, y1 - 1.15), j = k + 1;
        for (const [I, O, flip] of [[L, L2, false], [R, R2, true]]) {
          const i0 = [I[k * 2], y0, I[k * 2 + 1]], i1 = [I[j * 2], y1, I[j * 2 + 1]], o0 = [O[k * 2], y0, O[k * 2 + 1]], o1 = [O[j * 2], y1, O[j * 2 + 1]];
          const up = (v, h) => [v[0], v[1] + h, v[2]], dn = (v, b) => [v[0], b, v[2]];
          const q = (a, b, c2, d, col) => (flip ? quad(d, c2, b, a, col) : quad(a, b, c2, d, col));
          q(dn(o0, b0), dn(o1, b1), up(o1, 0.95), up(o0, 0.95), CON);          // outer face of the parapet and deck edge
          q(up(i0, 0.95), up(i1, 0.95), i1, i0, CON);                           // inner face
          q(up(o0, 0.95), up(o1, 0.95), up(i1, 0.95), up(i0, 0.95), CON);       // top
        }
        if (y0 > 1.4) quad([L2[k * 2], b0, L2[k * 2 + 1]], [L2[j * 2], b1, L2[j * 2 + 1]], [R2[j * 2], b1, R2[j * 2 + 1]], [R2[k * 2], b0, R2[k * 2 + 1]], CON2);   // underside
        since += Math.hypot(p[j * 2] - p[k * 2], p[j * 2 + 1] - p[k * 2 + 1]);
        if (since > 26 && y0 > 3) {                                               // pier
          since = 0; const x = p[k * 2], z = p[k * 2 + 1], s = 0.75, t = b0;
          const cs = [[x - s, z - s], [x + s, z - s], [x + s, z + s], [x - s, z + s]];
          for (let c2 = 0; c2 < 4; c2++) { const a = cs[c2], b = cs[(c2 + 1) % 4]; quad([b[0], 0, b[1]], [a[0], 0, a[1]], [a[0], t, a[1]], [b[0], t, b[1]], CON2); }
        }
      }
      return;
    }
    if (link || round) return;
    // ---- footpaths on both sides, left out wherever a side street joins
    for (const sd of r.oneway ? [1] : [1, -1]) {
      const o = offsetLine(p, sd * (r.hw + 1.3)); let run = [];
      const flush = () => { if (run.length >= 4) addRibbon(walk, new Float32Array(run), 1.1, 0.19, 20, null); run = []; };
      for (let k = 0; k < n - 1; k++) {
        const ax = o[k * 2], az = o[k * 2 + 1], bx = o[k * 2 + 2], bz = o[k * 2 + 3], L = Math.hypot(bx - ax, bz - az), m = Math.max(1, Math.ceil(L / 7));
        for (let q = 0; q < m; q++) {
          const t0 = q / m, t1 = (q + 1) / m, mx = ax + (bx - ax) * (t0 + t1) / 2, mz = az + (bz - az) * (t0 + t1) / 2;
          if (roadGrid.dist(mx, mz) < 0.7) { flush(); continue; }
          if (!run.length) run.push(ax + (bx - ax) * t0, az + (bz - az) * t0);
          run.push(ax + (bx - ax) * t1, az + (bz - az) * t1);
        }
      }
      flush();
    }
    // ---- street lamps
    let d = rnd() * lampStep;
    for (let k = 0; k < n - 1; k++) {
      const ax = p[k * 2], az = p[k * 2 + 1], dx = p[k * 2 + 2] - ax, dz = p[k * 2 + 3] - az, L = Math.hypot(dx, dz); if (!L) continue;
      const ux = dx / L, uz = dz / L, lx = uz, lz = -ux;
      while (d < L) {
        const sd = r.oneway ? 1 : alt; alt = -alt;
        const off = (r.hw + 0.85) * sd, x = ax + ux * d + lx * off, z = az + uz * d + lz * off, tx = -lx * sd, tz = -lz * sd;
        if (roadGrid.dist(x, z) > 0.5 && buildingAt(x, z) < 0) lampList.push([x, z, Math.atan2(-tz, tx), tx, tz]);
        d += lampStep;
      }
      d -= L;
    }
  });
  for (const r of RAILS) {
    addRibbon(rail, r.pts, 1.9, 0.13, 9, null);
    if (!(r.f & 1)) continue;                // railway bridge: plate girders along both sides, piers in the water
    const n = r.pts.length / 2; let since = 6;
    for (const s of [1, -1]) { const a = offsetLine(r.pts, s * 2.45), b = offsetLine(r.pts, s * 2.75); for (let k = 0; k < n - 1; k++) { const j = k + 1, p = (q, i, y) => [q[i * 2], y, q[i * 2 + 1]]; quad(p(b, k, -0.6), p(b, j, -0.6), p(b, j, 1.35), p(b, k, 1.35), CON2); quad(p(a, j, 0), p(a, k, 0), p(a, k, 1.35), p(a, j, 1.35), CON2); quad(p(b, k, 1.35), p(b, j, 1.35), p(a, j, 1.35), p(a, k, 1.35), CON); } }
  }

  finish(paths, 'uRMinor', 3, -6); finish(minor, 'uRMinor', 4, -5); finish(main, 'uRMain', 5, -4); finish(rail, 'uRMinor', 6, -3); finish(walk, 'uRMain', 7, -2);

  // ---- platforms: raised slabs
  for (const pl of MAP.plat) {
    const r = dec(pl[1]); if (!pl[0] || r.length < 6) continue;
    const n = r.length / 2, tr = Earcut.triangulate(r, [], 2), k = cpos.length / 3, H = 1.0;
    for (let i = 0; i < n; i++) { cpos.push(r[i * 2], H, r[i * 2 + 1]); ccol.push(PLT[0], PLT[1], PLT[2]); }
    if (tr.length) {
      const a = tr[0], b = tr[1], d = tr[2], up = (r[b * 2 + 1] - r[a * 2 + 1]) * (r[d * 2] - r[a * 2]) - (r[b * 2] - r[a * 2]) * (r[d * 2 + 1] - r[a * 2 + 1]) > 0;
      for (let i = 0; i < tr.length; i += 3) cidx.push(k + tr[i], k + tr[i + (up ? 1 : 2)], k + tr[i + (up ? 2 : 1)]);
    }
    let a2 = 0; for (let i = 0; i < n; i++) { const j = (i + 1) % n; a2 += r[i * 2] * r[j * 2 + 1] - r[j * 2] * r[i * 2 + 1]; }
    for (let i = 0; i < n; i++) { const j = (i + 1) % n, A = [r[i * 2], 0, r[i * 2 + 1]], Bq = [r[j * 2], 0, r[j * 2 + 1]], C = [r[j * 2], H, r[j * 2 + 1]], D = [r[i * 2], H, r[i * 2 + 1]]; if (a2 > 0) quad(Bq, A, D, C, CON2); else quad(A, Bq, C, D, CON2); }
  }
  if (cidx.length) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(cpos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(ccol, 3)); g.setIndex(cidx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, patch(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), { reveal: 'uRMain', fColor: 'diffuseColor.rgb*=0.86+0.28*vn(vWPos.xz*0.5+vWPos.y);' }));
    m.castShadow = true; m.receiveShadow = true; m.matrixAutoUpdate = false; m.frustumCulled = false; ctx.scene.add(m);
  }

  // ---- lamp posts
  const cap = TIER === 2 ? 4200 : TIER === 1 ? 2800 : 1300, n = Math.min(cap, lampList.length);
  if (n) {
    const geo = mergeGeometries([
      new THREE.CylinderGeometry(0.07, 0.12, 8, 6).translate(0, 4, 0),
      new THREE.BoxGeometry(2.0, 0.09, 0.09).translate(1.0, 7.95, 0),
      new THREE.BoxGeometry(0.72, 0.13, 0.32).translate(1.9, 7.87, 0),
    ]);
    const im = new THREE.InstancedMesh(geo, patch(new THREE.MeshLambertMaterial({ color: 0x5a5f66 }), { reveal: 'uRMain' }), n), o = new THREE.Object3D();
    for (let i = 0; i < n; i++) { const l = lampList[i]; o.position.set(l[0], 0, l[1]); o.rotation.set(0, l[2], 0); o.updateMatrix(); im.setMatrixAt(i, o.matrix); LAMPS.push(l[0] + l[3] * 1.9, 7.78, l[1] + l[4] * 1.9); }
    im.instanceMatrix.needsUpdate = true; im.frustumCulled = false; im.castShadow = TIER === 2; ctx.scene.add(im);
  }
}
