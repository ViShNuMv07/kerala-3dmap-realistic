// Roads with painted lanes, pavements, flyovers with ramps and pillars, the metro viaduct, street lamps.
import { THREE, ctx, TIER, rng, L_REFLECT, L_WATER, L_FAR } from './core.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { scatter } from './tiles.js';
import { patch, surf } from './atmo.js';
import { LAYER } from './textures.js';
import { ROADS, METRO, DECK_Y, roadGrid, ribbon, disc } from './geo.js';
import { buildingAt } from './buildings.js';

const LW = 3.55;                    // width of a lane, as in geo.js
export const LAMPS = [];           // [x, y, z] of every lamp head (used by the night lighting)
export const SIDE_LIGHTS = [];     // dim lights along residential streets

const V_PARS = 'attribute vec4 aRd;attribute float aLen;varying vec4 vRd;varying float vLen;';
const V_MAIN = 'vRd=aRd;vLen=aLen;';
const F_PARS = `varying vec4 vRd;varying float vLen;
vec2 gS=vec2(0.0);float gR=0.92;
float lineAt(float lat,float p,float w,float aa){return 1.0-smoothstep(w*0.5-aa,w*0.5+aa,abs(lat-p));}`;
const F_COLOR = `{
 float s=vRd.x,d=vRd.y,cls=floor(vRd.z+0.5),hw=vRd.w,lat=s*hw;
 float cap=step(99.5,cls);cls=mod(cls,100.0);
 float aa=fwidth(lat)+0.0001,aad=fwidth(d);vec2 p=vWPos.xz;
 float cd=length(vWPos-cameraPosition),nearK=1.0-smoothstep(120.0,700.0,cd);
 vec3 c;float r_=0.93;
 if(cls==9.0){                              // the two tracks of the metro on their slab
  c=vec3(0.30,0.285,0.26)*(0.9+0.2*vn(p*0.8));float sl=step(fract(d/0.7),0.35)*step(abs(lat),1.25)*(1.0-smoothstep(0.15,0.5,aad));c=mix(c,vec3(0.17,0.165,0.155),sl*0.7+0.2*step(abs(lat),1.25));
  c=mix(c,vec3(0.42,0.42,0.43),max(lineAt(lat,0.72,0.12,aa),lineAt(lat,-0.72,0.12,aa))*(1.0-smoothstep(0.5,1.6,aa)));
 }else if(cls==20.0||cls==8.0){             // paved: sand-coloured blocks
  c=vec3(0.50,0.455,0.385)*(0.90+0.20*vn(p*0.3));
  if(nearK>0.0){vec2 uv=p/3.0;c*=mix(vec3(1.0),texC(${LAYER.paving},uv),0.85*nearK);vec3 n=texN(${LAYER.paving},uv);gS=n.xy*nearK;r_=0.9*n.z;}
  c*=1.0-0.20*smoothstep(0.86,1.0,abs(s))*step(19.5,cls);
 }else if(cls==7.0){c=vec3(0.52,0.45,0.35)*(0.85+0.3*vn(p*0.5));if(nearK>0.0){c*=mix(vec3(1.0),texC(${LAYER.sand},p/3.0),0.8*nearK);}}
 else{
  float major=step(29.5,cls),serv=step(5.5,cls)*(1.0-major);
  c=mix(vec3(0.145,0.141,0.135),vec3(0.126,0.124,0.122),major);c=mix(c,vec3(0.180,0.173,0.162),serv);
  c*=0.88+0.24*vn(p*0.21);
  if(nearK>0.0){float k2=smoothstep(0.3,0.7,vn(p*0.06));c*=mix(vec3(1.0),texC2(${LAYER.asphalt},p/3.4,k2),0.9*nearK);vec3 n=texN2(${LAYER.asphalt},p/3.4,k2);gS=n.xy*nearK;r_=0.92*n.z;}
  float endK=smoothstep(2.0,9.0,min(d,vLen-d))*(1.0-cap);
  // sand drifting in from the verge
  float edge=smoothstep(1.4,0.0,hw-abs(lat)+(vn(p*0.5)-0.5)*1.2);c=mix(c,vec3(0.44,0.36,0.25),edge*mix(0.42,0.22,major)*mix(0.35,1.0,endK)*(1.0-cap));
  if(major>0.5){
   float n=floor((cls-30.0)*0.5+0.01),two=mod(cls,2.0),x=(lat+n*${(LW / 2).toFixed(3)})/${LW.toFixed(2)},fade=(1.0-smoothstep(0.35,1.1,aa))*endK;
   // polished wheel tracks, and an oily line down the middle of each lane
   float lx=fract(x),in_=step(0.0,x)*step(x,n);c*=1.0-in_*nearK*(0.14*exp(-pow((abs(lx-0.5)-0.24)*9.0,2.0))+0.10*exp(-pow((lx-0.5)*9.0,2.0)));r_-=0.12*in_*exp(-pow((abs(lx-0.5)-0.24)*9.0,2.0))*nearK;
   float dash=step(fract(d/12.0),0.33)*(1.0-smoothstep(2.0,6.0,aad))+0.33*smoothstep(2.0,6.0,aad),ix=floor(x+0.5),in2=step(0.5,ix)*step(ix,n-0.5);
   float mid=two*step(abs(ix-n*0.5),0.1),mk=in2*(1.0-mid)*lineAt((x-ix)*${LW.toFixed(2)},0.0,0.15,aa)*dash;
   mk=max(mk,mid*max(lineAt(lat,0.16,0.13,aa),lineAt(lat,-0.16,0.13,aa)));
   float ed=lineAt(lat,n*${(LW / 2).toFixed(3)},0.16,aa),ed2=lineAt(lat,-n*${(LW / 2).toFixed(3)},0.16,aa),worn=0.62+0.38*vn(p*0.8);
   c=mix(c,vec3(0.72,0.72,0.70),max(mk,two>0.5?0.0:ed2)*fade*worn);c=mix(c,vec3(0.74,0.53,0.08),max(ed,two>0.5?ed2:0.0)*fade*worn);
  }else if(cls==5.0){float mk=lineAt(lat,0.0,0.11,aa)*step(fract(d/9.0),0.35)*(1.0-smoothstep(1.5,4.0,aad))*(1.0-smoothstep(0.3,0.8,aa))*endK*step(3.2,hw);c=mix(c,vec3(0.6),mk*0.6);}
 }
 gR=r_;diffuseColor.rgb=c;}`;

const acc = () => ({ pos: [], att: [], idx: [], len: [] });
function finish(o, reveal, po, order) {
  if (!o.idx.length) return null;
  const g = new THREE.BufferGeometry(), n = o.pos.length / 3;
  g.setAttribute('position', new THREE.Float32BufferAttribute(o.pos, 3));
  const nr = new Float32Array(n * 3); for (let i = 1; i < nr.length; i += 3) nr[i] = 1; g.setAttribute('normal', new THREE.BufferAttribute(nr, 3));
  g.setAttribute('aRd', new THREE.Float32BufferAttribute(o.att, 4));
  g.setAttribute('aLen', new THREE.Float32BufferAttribute(o.len, 1));
  g.setIndex(o.idx);
  const m = new THREE.Mesh(g, patch(surf({ polygonOffset: true, polygonOffsetFactor: -po, polygonOffsetUnits: -po }), { reveal, noEnv: true, vPars: V_PARS, vMain: V_MAIN, fPars: F_PARS, fColor: F_COLOR, fRough: 'roughnessFactor=clamp(gR,0.4,1.0);', fNorm: 'gN=normalize(gN+vec3(gS.x,0.0,gS.y)*0.8);' }));
  m.receiveShadow = true; m.matrixAutoUpdate = false; m.frustumCulled = false; m.renderOrder = order; m.layers.enable(L_REFLECT); ctx.scene.add(m); return m;
}
const polyLen = p => { let l = 0; for (let i = 2; i < p.length; i += 2) l += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]); return l; };
function addRibbon(o, p, hw, y, cls, ys) {
  const n0 = o.pos.length / 3; ribbon(o, p, hw, y, cls, ys);
  const L = polyLen(p); for (let i = o.pos.length / 3 - n0; i > 0; i--) o.len.push(L);
}
function addDisc(o, x, z, hw, y, cls) { const n0 = o.pos.length / 3; disc(o, x, z, hw, y, cls + 100); for (let i = o.pos.length / 3 - n0; i > 0; i--) o.len.push(1); }

/** offset a polyline sideways (positive = left of travel) */
export function offsetLine(p, off) {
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
  const cpos = [], ccol = [], cidx = [];          // concrete: flyovers and the metro viaduct
  const quad = (a, b, c2, d, col) => { const k = cpos.length / 3; cpos.push(...a, ...b, ...c2, ...d); for (let i = 0; i < 4; i++) ccol.push(col[0], col[1], col[2]); cidx.push(k, k + 1, k + 2, k, k + 2, k + 3); };
  const CON = [0.50, 0.47, 0.42], CON2 = [0.40, 0.375, 0.335];
  const rnd = rng(4242), lampList = []; let alt = 1;
  const lampStep = TIER >= 2 ? 34 : TIER === 1 ? 48 : 70;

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
    const link = r.link, round = !!(r.f & 32), cls = 30 + Math.min(8, r.ln) * 2 + (r.oneway ? 0 : 1);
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
    for (const sd of r.oneway ? [-1] : [1, -1]) {
      const o = offsetLine(p, sd * (r.hw + 1.9)); let run = [];
      const flush = () => { if (run.length >= 4) addRibbon(walk, new Float32Array(run), 1.7, 0.19, 20, null); run = []; };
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
        alt = -alt; const sd = r.oneway && !(r.ln > 3 && alt > 0) ? -1 : alt;          // wide carriageways have lamps on both sides
        const off = (r.hw + 0.85) * sd, x = ax + ux * d + lx * off, z = az + uz * d + lz * off, tx = -lx * sd, tz = -lz * sd;
        if (roadGrid.dist(x, z) > 0.5 && buildingAt(x, z) < 0) lampList.push([x, z, Math.atan2(-tz, tx), tx, tz, r.ln > 2 ? 1.35 : 1]);
        d += lampStep;
      }
      d -= L;
    }
  });
  // ---- the metro: a box girder on slender piers with two tracks
  {
    const { p, n, L } = METRO, Y = DECK_Y, sec = [[-4.7, 0.95], [-4.7, -0.55], [-2.3, -2.3], [2.3, -2.3], [4.7, -0.55], [4.7, 0.95], [4.45, 0.95], [4.45, 0], [-4.45, 0], [-4.45, 0.95]], ln = sec.map(q => offsetLine(p, -q[0])), m = sec.length;
    for (let k = 0; k < n - 1; k++) for (let q = 0; q < m; q++) { const a = q, b = (q + 1) % m, P = (i, k) => [ln[i][k * 2], Y + sec[i][1], ln[i][k * 2 + 1]]; quad(P(a, k), P(b, k), P(b, k + 1), P(a, k + 1), q === 2 || q === 1 || q === 3 ? CON2 : CON); }
    const ys = new Float32Array(n).fill(Y); for (const o of [2.05, -2.05]) addRibbon(rail, offsetLine(p, o), 1.75, 0.06, 9, ys);
    const piers = []; let since = 20;
    for (let k = 1; k < n - 1; k++) {
      since += METRO.cum[k] - METRO.cum[k - 1]; if (since < 28) continue; const x = p[k * 2], z = p[k * 2 + 1]; if (roadGrid.dist(x, z) < 0.9 && since < 60) continue; since = 0;
      piers.push([x, z, Math.atan2(-(p[k * 2 + 3] - p[k * 2 + 1]), p[k * 2 + 2] - p[k * 2])]);
    }
    const g = new THREE.LatheGeometry([[1.25, 0], [1.05, 0.4], [0.98, 5.2], [1.2, 6.4], [2.35, 8.3]].map(q => new THREE.Vector2(...q)), 16), im = new THREE.InstancedMesh(g, patch(surf({ color: 0xb9b0a2, side: THREE.DoubleSide }), { reveal: 'uRMain', fColor: 'diffuseColor.rgb*=0.88+0.24*vn(vWPos.xz*0.7+vWPos.y*0.5);' }), piers.length), o = new THREE.Object3D();
    piers.forEach((q, i) => { o.position.set(q[0], 0, q[1]); o.rotation.set(0, q[2], 0); o.updateMatrix(); im.setMatrixAt(i, o.matrix); });
    im.castShadow = im.receiveShadow = true; im.frustumCulled = false; im.matrixAutoUpdate = false; im.layers.enable(L_REFLECT); im.layers.enable(L_WATER); im.layers.enable(L_FAR); if (L > 0) ctx.scene.add(im);
  }

  finish(paths, 'uRMinor', 3, -6); finish(minor, 'uRMinor', 4, -5); finish(main, 'uRMain', 5, -4); finish(rail, 'uRMinor', 6, -3); finish(walk, 'uRMain', 7, -2);

  if (cidx.length) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(cpos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(ccol, 3)); g.setIndex(cidx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, patch(surf({ vertexColors: true, side: THREE.DoubleSide }), { reveal: 'uRMain', noEnv: true, fColor: `{diffuseColor.rgb*=0.86+0.28*vn(vWPos.xz*0.5+vWPos.y);float k=1.0-smoothstep(40.0,260.0,length(vWPos-cameraPosition));if(k>0.0)diffuseColor.rgb*=mix(vec3(1.0),texC(${LAYER.concrete},vec2(vWPos.x+vWPos.z,vWPos.y+vWPos.z*0.5)/3.5),0.7*k);}` }));
    m.castShadow = true; m.receiveShadow = true; m.matrixAutoUpdate = false; m.frustumCulled = false; m.layers.enable(L_REFLECT); m.layers.enable(L_WATER); m.layers.enable(L_FAR); ctx.scene.add(m);
  }

  // ---- lamp posts
  const cap = TIER >= 2 ? 5200 : TIER === 1 ? 2800 : 1300, n = Math.min(cap, lampList.length);
  if (n) {
    const geo = mergeGeometries([
      new THREE.CylinderGeometry(0.07, 0.13, 8, TIER > 1 ? 8 : 5).translate(0, 4, 0),
      new THREE.BoxGeometry(2.0, 0.09, 0.09).translate(1.0, 7.95, 0),
      new THREE.BoxGeometry(0.72, 0.13, 0.32).translate(1.9, 7.87, 0),
    ]);
    const im = new THREE.InstancedMesh(geo, patch(surf({ color: 0x8b8f94, roughness: 0.5 }), { reveal: 'uRMain' }), n), o = new THREE.Object3D();
    for (let i = 0; i < n; i++) { const l = lampList[i]; o.position.set(l[0], 0, l[1]); o.rotation.set(0, l[2], 0); o.scale.setScalar(l[5]); o.updateMatrix(); im.setMatrixAt(i, o.matrix); LAMPS.push(l[0] + l[3] * 1.9 * l[5], 7.78 * l[5], l[1] + l[4] * 1.9 * l[5]); }
    im.castShadow = TIER >= 2; scatter(im, 420, 1150);
  }
}
