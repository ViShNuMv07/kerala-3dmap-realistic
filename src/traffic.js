// Life on the streets: cars, autos, buses and bikes keep left along the main roads and over the flyovers,
// with head and tail lights after dark. Trains stand at the platforms of the main station.
import { THREE, MAP, U, ctx, dec, TIER, rng, clamp } from './core.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { patch } from './atmo.js';
import { ROADS, RAILS } from './geo.js';

const routes = [];
/** chained main-road polylines (also used to pick the street for the tour) */
export function getRoutes() { if (!routes.length) buildRoutes(); return routes; }
function buildRoutes() {
  if (routes.length) return;
  for (const refs of MAP.rt) {
    const xs = [], ys = [], hw = [], nm = []; let oneway = true;
    for (const ref of refs) {
      const r = ROADS[Math.abs(ref) - 1]; if (!r) continue;
      const n = r.pts.length / 2, rev = ref < 0; if (!r.oneway) oneway = false;
      for (let i = 0; i < n; i++) {
        const k = rev ? n - 1 - i : i, x = r.pts[k * 2], z = r.pts[k * 2 + 1];
        if (xs.length && Math.hypot(x - xs[xs.length - 2], z - xs[xs.length - 1]) < 0.05) continue;
        xs.push(x, z); ys.push(r.ys ? r.ys[k] : 0); hw.push(r.hw); nm.push(r.nm);
      }
    }
    const n = xs.length / 2; if (n < 2) continue;
    const cum = new Float32Array(n); for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + Math.hypot(xs[i * 2] - xs[i * 2 - 2], xs[i * 2 + 1] - xs[i * 2 - 1]);
    if (cum[n - 1] < 120) continue;
    routes.push({ p: new Float32Array(xs), y: new Float32Array(ys), hw: new Float32Array(hw), nm, cum, L: cum[n - 1], n, oneway });
  }
}

// kind: length, height, width scale of the base car, speed factor, colours, roof (left out: dark glass)
const KINDS = [
  { w: 0.36, s: [1.0, 1.0, 1.0], v: 1.0, c: [0xe9e9e6, 0xe9e9e6, 0xdcdcd8, 0xb9bcc0, 0x8d9196, 0x2a2c30, 0x8c2a22, 0x2c4f86, 0x6b5a48, 0xc9c2b0] },   // car
  { w: 0.12, s: [1.1, 1.18, 1.06], v: 1.0, c: [0xe6e6e2, 0x2b2d31, 0x9a9da2, 0x3c4a5a, 0x7a2f28] },                                                   // suv
  { w: 0.20, s: [0.62, 1.08, 0.78], v: 0.78, c: [0x191a1c, 0x191a1c, 0x191a1c, 0x24262a, 0x2f5d3a], top: 0xe0ae17 },                                  // auto rickshaw: black with a yellow hood
  { w: 0.20, s: [0.44, 0.92, 0.36], v: 1.05, c: [0x1f2023, 0x3a2a22, 0x7f1d1a, 0x26364a, 0x55585c] },                                                 // motorbike
  { w: 0.05, s: [2.45, 1.9, 1.42], v: 0.8, c: [0xb5382c, 0xe4e0d4, 0x2e5d9c, 0xd98a1f] },                                                             // bus
  { w: 0.07, s: [1.5, 1.6, 1.25], v: 0.82, c: [0xc0752a, 0x4d6a86, 0xd8d4c8, 0x8a8f7a] },                                                             // truck / tempo
];
let cars = null, im = null, lamps = null, lampPos = null, N = 0;

function carGeometry() {
  const tag = (g, part) => { const n = g.attributes.position.count, a = new Float32Array(n).fill(part); g.setAttribute('aPart', new THREE.BufferAttribute(a, 1)); g.deleteAttribute('uv'); return g; };
  return mergeGeometries([
    tag(new THREE.BoxGeometry(4.3, 0.80, 1.72).translate(0, 0.70, 0), 1),
    tag(new THREE.BoxGeometry(2.25, 0.56, 1.52).translate(-0.28, 1.38, 0), 0),
    tag(new THREE.PlaneGeometry(4.9, 2.15).rotateX(-Math.PI / 2).translate(0, 0.03, 0), -1),
  ]);
}

export function buildTraffic() {
  buildRoutes(); if (!routes.length) return;
  N = TIER === 2 ? 950 : TIER === 1 ? 520 : 220;
  const rnd = rng(7007), total = routes.reduce((a, r) => a + r.L * (r.oneway ? 1 : 2), 0);
  cars = [];
  const col = new THREE.Color(), tops = new Float32Array(N * 3), carG = carGeometry(); carG.setAttribute('aTop', new THREE.InstancedBufferAttribute(tops, 3));
  im = new THREE.InstancedMesh(carG, patch(new THREE.MeshLambertMaterial({ color: 0xffffff }), {
    vPars: 'attribute float aPart;attribute vec3 aTop;varying float vPart;varying vec3 vTop;', vMain: 'vPart=aPart;vTop=aTop;', fPars: 'varying float vPart;varying vec3 vTop;',
    fColor: 'if(vPart<-0.5)diffuseColor.rgb=vec3(0.012);else if(vPart<0.5)diffuseColor.rgb=vTop;',
  }), N);
  for (const [ri, R] of routes.entries()) {
    for (const dir of R.oneway ? [1] : [1, -1]) {
      const share = R.L / total * N, n = Math.floor(share) + (rnd() < share % 1 ? 1 : 0), v = 8.5 + rnd() * 4.5;
      for (let q = 0; q < n && cars.length < N; q++) {
        let t = rnd(), ki = 0; while (ki < KINDS.length - 1 && t > KINDS[ki].w) { t -= KINDS[ki].w; ki++; }
        const K = KINDS[ki];
        col.setHex(K.c[Math.floor(rnd() * K.c.length)]); im.setColorAt(cars.length, col); if (K.top) col.setHex(K.top); else col.setRGB(0.035, 0.045, 0.055); col.toArray(tops, cars.length * 3);
        cars.push({ ri, dir, s: (q + rnd() * 0.7) / n * R.L, v: v * K.v * (0.94 + rnd() * 0.12), lane: R.oneway ? (rnd() < 0.5 ? -0.42 : 0.42) : (rnd() < 0.42 ? 0.72 : 0.36), sx: K.s[0], sy: K.s[1], sz: K.s[2], seg: 0, hx: 1, hz: 0 });
      }
    }
  }
  N = cars.length; im.count = N;
  im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); if (im.instanceColor) im.instanceColor.needsUpdate = true;
  im.frustumCulled = false; im.castShadow = false; im.receiveShadow = true; im.matrixAutoUpdate = false; im.visible = false; ctx.scene.add(im);
  // head and tail lights: two points per vehicle
  lampPos = new Float32Array(N * 6);
  const lc = new Float32Array(N * 6);
  for (let i = 0; i < N; i++) { lc[i * 6] = 1.0; lc[i * 6 + 1] = 0.92; lc[i * 6 + 2] = 0.74; lc[i * 6 + 3] = 1.0; lc[i * 6 + 4] = 0.07; lc[i * 6 + 5] = 0.04; }
  const g = new THREE.BufferGeometry();
  const pa = new THREE.BufferAttribute(lampPos, 3); pa.setUsage(THREE.DynamicDrawUsage); g.setAttribute('position', pa); g.setAttribute('aCol', new THREE.BufferAttribute(lc, 3));
  lamps = new THREE.Points(g, new THREE.ShaderMaterial({
    uniforms: { uPx: U.uPx, uLamp: U.uLamp, uFogDensity: U.uFogDensity },
    vertexShader: `attribute vec3 aCol;uniform float uPx,uLamp,uFogDensity;varying vec3 vC;
void main(){vec4 mv=modelViewMatrix*vec4(position,1.0);float d=max(-mv.z,0.1);float want=1.5*uPx/d,px=clamp(want,1.4,34.0);
 vC=aCol*uLamp*3.0*exp(-d*uFogDensity*1.4)*min(1.0,want/px);gl_PointSize=position.y>-50.0?px:0.0;gl_Position=projectionMatrix*mv;}`,
    fragmentShader: `varying vec3 vC;void main(){vec2 q=gl_PointCoord-0.5;float r=clamp(1.0-length(q)*2.0,0.0,1.0);gl_FragColor=vec4(vC*(r*r*(0.35+2.2*r*r)),1.0);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  lamps.frustumCulled = false; lamps.matrixAutoUpdate = false; lamps.renderOrder = 21; lamps.visible = false; ctx.scene.add(lamps);
  updateTraffic(0);
}

let shownT = 0;
export function updateTraffic(dt) {
  if (!im) return;
  const show = ctx.state === 'done' && !ctx.introOn && ctx.trafficOn !== false;
  shownT = clamp(shownT + (show ? dt : -dt * 3) / 1.2, 0, 1);
  if (im.visible !== shownT > 0) im.visible = shownT > 0;
  const night = U.uLamp.value > 0.02 && shownT > 0;
  if (lamps.visible !== night) lamps.visible = night;
  if (!im.visible) return;
  const a = im.instanceMatrix.array, k = Math.min(1, dt * 7);
  for (let i = 0; i < N; i++) {
    const c = cars[i], R = routes[c.ri];
    c.s += c.v * dt; if (c.s >= R.L) { c.s -= R.L; c.seg = c.dir > 0 ? 0 : R.n - 2; }
    const dist = c.dir > 0 ? c.s : R.L - c.s, cum = R.cum; let j = c.seg;
    while (j < R.n - 2 && cum[j + 1] < dist) j++;
    while (j > 0 && cum[j] > dist) j--;
    c.seg = j;
    const p = R.p, x0 = p[j * 2], z0 = p[j * 2 + 1], x1 = p[j * 2 + 2], z1 = p[j * 2 + 3], sl = cum[j + 1] - cum[j] || 1, t = (dist - cum[j]) / sl;
    let dx = (x1 - x0) / sl * c.dir, dz = (z1 - z0) / sl * c.dir;
    c.hx += (dx - c.hx) * k; c.hz += (dz - c.hz) * k; const hl = Math.hypot(c.hx, c.hz) || 1; dx = c.hx / hl; dz = c.hz / hl;
    const hw = R.hw[j] + (R.hw[j + 1] - R.hw[j]) * t, off = c.lane * hw;                      // left of travel = (dz, -dx)
    const f = clamp(Math.min(c.s, R.L - c.s) / 16, 0, 1) * shownT, sx = c.sx * f, sy = c.sy * f, sz = c.sz * f;
    const x = x0 + (x1 - x0) * t + dz * off, z = z0 + (z1 - z0) * t - dx * off, y = R.y[j] + (R.y[j + 1] - R.y[j]) * t + 0.12, o = i * 16;
    a[o] = dx * sx; a[o + 1] = 0; a[o + 2] = dz * sx; a[o + 3] = 0;
    a[o + 4] = 0; a[o + 5] = sy; a[o + 6] = 0; a[o + 7] = 0;
    a[o + 8] = -dz * sz; a[o + 9] = 0; a[o + 10] = dx * sz; a[o + 11] = 0;
    a[o + 12] = x; a[o + 13] = y; a[o + 14] = z; a[o + 15] = 1;
    if (night) {
      const q = i * 6, hl2 = 2.2 * c.sx, hy = f > 0.5 ? y + 0.75 * c.sy : -100;
      lampPos[q] = x + dx * hl2; lampPos[q + 1] = hy; lampPos[q + 2] = z + dz * hl2;
      lampPos[q + 3] = x - dx * hl2; lampPos[q + 4] = hy; lampPos[q + 5] = z - dz * hl2;
    }
  }
  im.instanceMatrix.needsUpdate = true;
  if (night) lamps.geometry.attributes.position.needsUpdate = true;
}

/** rakes of coaches standing at the station platforms */
export function buildTrains() {
  const plats = MAP.plat.map(pl => dec(pl[1])).filter(p => p.length >= 4);
  if (!plats.length) return;
  const near = (x, z) => { let b = 1e9; for (const p of plats) for (let i = 2; i < p.length; i += 2) { const ax = p[i - 2], az = p[i - 1], dx = p[i] - ax, dz = p[i + 1] - az, l2 = dx * dx + dz * dz || 1, t = clamp(((x - ax) * dx + (z - az) * dz) / l2, 0, 1), d = Math.hypot(x - ax - dx * t, z - az - dz * t); if (d < b) b = d; } return b; };
  const rnd = rng(1853), list = [];           // coaches: x, z, heading x, heading z, length, kind
  const LIV = [[0xa83228, 0x7d2a22], [0x35598f, 0x27406b], [0xb9b4a6, 0x35598f], [0x7a4a2c, 0x5b3a26]];
  let rakes = 0;
  for (const r of RAILS) {
    if (rakes >= (TIER === 0 ? 4 : 9)) break;
    const p = r.pts, n = p.length / 2; let L = 0; const cum = [0];
    for (let i = 1; i < n; i++) { L += Math.hypot(p[i * 2] - p[i * 2 - 2], p[i * 2 + 1] - p[i * 2 - 1]); cum.push(L); }
    if (L < 300) continue;
    // where along this track does it run beside a platform?
    let best = -1, bd = 9; for (let i = 0; i < n; i++) { const d = near(p[i * 2], p[i * 2 + 1]); if (d < bd) { bd = d; best = i; } }
    if (best < 0 || rnd() < 0.3) continue;
    const nc = 12 + Math.floor(rnd() * 9), CL = 22.2, GAP = 0.9, len = nc * (CL + GAP), liv = Math.floor(rnd() * LIV.length);
    let s0 = clamp(cum[best] - len / 2 + (rnd() - 0.5) * 60, 4, Math.max(4, L - len - 4)), j = 0;
    if (L < len + 8) continue;
    const at = s => { while (j < n - 2 && cum[j + 1] < s) j++; const t = (s - cum[j]) / ((cum[j + 1] - cum[j]) || 1); return [p[j * 2] + (p[j * 2 + 2] - p[j * 2]) * t, p[j * 2 + 1] + (p[j * 2 + 3] - p[j * 2 + 1]) * t]; };
    for (let c = 0; c < nc; c++) {
      const a = at(s0 + c * (CL + GAP)), b = at(s0 + c * (CL + GAP) + CL), dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1;
      list.push([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, dx / l, dz / l, c === 0 ? 20 : CL, c === 0 ? 1 : 0, LIV[liv][c === 0 ? 1 : 0], rnd()]);
    }
    rakes++;
  }
  if (!list.length) return;
  const geo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const mat = patch(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55, metalness: 0.1 }), {
    vPars: 'varying vec3 vLoc;varying vec3 vSc;', vMain: `vLoc=position;
#ifdef USE_INSTANCING
vSc=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
#endif`, fPars: 'varying vec3 vLoc;varying vec3 vSc;float gTrainWin=0.0;',
    fColor: `{float yy=vLoc.y*vSc.y,xx=(vLoc.x+0.5)*vSc.x,side=step(0.49,abs(vLoc.z));
 float band=step(1.55,yy)*step(yy,2.35)*side;
 float win=band*step(0.22,fract(xx/1.55))*step(1.2,xx)*step(xx,vSc.x-1.2);
 diffuseColor.rgb*=0.86+0.2*vn(vWPos.xz*0.8+vWPos.y);
 diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*0.62,step(yy,0.55));
 diffuseColor.rgb=mix(diffuseColor.rgb,vec3(0.56,0.55,0.52),step(3.35,yy));
 diffuseColor.rgb=mix(diffuseColor.rgb,vec3(0.03,0.04,0.05),win);gTrainWin=win;}`,
    fEmis: 'totalEmissiveRadiance+=vec3(1.0,0.86,0.62)*gTrainWin*uLamp*0.9;',
    reveal: 'uRMinor',
  });
  const im2 = new THREE.InstancedMesh(geo, mat, list.length), o = new THREE.Object3D(), c = new THREE.Color();
  list.forEach((t, i) => {
    o.position.set(t[0], 0.42, t[1]); o.rotation.set(0, Math.atan2(-t[3], t[2]), 0); o.scale.set(t[4], t[5] ? 4.0 : 3.75, 3.05); o.updateMatrix(); im2.setMatrixAt(i, o.matrix);
    im2.setColorAt(i, c.setHex(t[6]).multiplyScalar(0.9 + t[7] * 0.2));
  });
  im2.instanceMatrix.needsUpdate = true; im2.instanceColor.needsUpdate = true;
  im2.castShadow = true; im2.receiveShadow = true; im2.matrixAutoUpdate = false; im2.computeBoundingSphere(); ctx.scene.add(im2);
}
