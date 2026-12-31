// Life in the streets: cars, taxis, vans and buses keep right, each in a lane of its own, over bridges and ramps; the
// metro shuttles along its viaduct and stops at the stations; the car parks and the villa streets are full of parked
// cars. After dark every vehicle has lights, and head lamps throw their beams on the road.
import { THREE, U, ctx, MAP, TIER, rng, clamp, sm, L_REFLECT, L_WATER } from './core.js';
import { patch, surf } from './atmo.js';
import { weld } from './tiles.js';
import { ROADS, METRO, DECK_Y, deckAt, roadGrid } from './geo.js';
import { PARKS, BAY, pipA, wetAt } from './ground.js';
import { buildingAt } from './buildings.js';

const LW = 3.55, routes = [];
/** chained main-road polylines (also used to pick the street for the tour) */
export function getRoutes() { if (!routes.length) buildRoutes(); return routes; }
function buildRoutes() {
  if (routes.length) return;
  for (const refs of MAP.rt) {
    const xs = [], ys = [], hw = [], nm = [], ln = []; let oneway = true, fast = 0, tot = 0;
    for (const ref of refs) {
      const r = ROADS[Math.abs(ref) - 1]; if (!r) continue;
      const n = r.pts.length / 2, rev = ref < 0; if (!r.oneway) oneway = false;
      for (let i = 0; i < n; i++) {
        const k = rev ? n - 1 - i : i, x = r.pts[k * 2], z = r.pts[k * 2 + 1];
        if (xs.length && Math.hypot(x - xs[xs.length - 2], z - xs[xs.length - 1]) < 0.05) continue;
        xs.push(x, z); ys.push(r.ys ? r.ys[k] : 0); hw.push(r.hw); nm.push(r.nm); ln.push(r.ln); tot++; fast += r.link ? 1.5 : r.k === 0 ? 0 : r.k;
      }
    }
    const n = xs.length / 2; if (n < 2) continue;
    const cum = new Float32Array(n); for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + Math.hypot(xs[i * 2] - xs[i * 2 - 2], xs[i * 2 + 1] - xs[i * 2 - 1]);
    if (cum[n - 1] < 120) continue;
    const cls = fast / tot; let most = 1; for (const l of ln) most = Math.max(most, l);
    routes.push({ p: new Float32Array(xs), y: new Float32Array(ys), hw: new Float32Array(hw), ln: new Uint8Array(ln), nm, cum, L: cum[n - 1], n, oneway, most, v: cls < 0.6 ? 23 : cls < 1.4 ? 16 : 11.5 });
  }
}

// ---------------------------------------------------------------- vehicles
// parts: 0 glass, 1 paint, 2 trim, 3 tyre, 4 head lamp, 5 tail lamp, 6 roof (taxis: another colour), 7 rim
const SHAPES = [
  // length, width, waist, height, bonnet end, front of the roof, back of the roof, end of the back window, front overhang (axle), rear axle, wheel radius
  { L: 4.7, W: 1.84, y: 0.92, H: 1.45, hood: 1.18, r1: 0.34, r0: -0.98, back: -1.78, ax: 1.42, bx: -1.40, r: 0.33, nose: 0.70, tail: 0.98 },       // saloon
  { L: 4.9, W: 1.96, y: 1.12, H: 1.82, hood: 1.30, r1: 0.62, r0: -2.02, back: -2.30, ax: 1.46, bx: -1.46, r: 0.39, nose: 0.96, tail: 1.10 },       // off-roader
  { L: 5.4, W: 2.00, y: 1.15, H: 2.25, hood: 1.95, r1: 1.38, r0: -2.60, back: -2.66, ax: 1.72, bx: -1.62, r: 0.36, nose: 1.02, tail: 1.13 },       // van
  { L: 12.0, W: 2.55, y: 1.25, H: 3.15, hood: 5.98, r1: 5.86, r0: -5.90, back: -5.98, ax: 3.6, bx: -3.2, r: 0.50, nose: 1.22, tail: 1.22 },          // bus
  { L: 7.4, W: 2.35, y: 1.30, H: 2.35, hood: 3.55, r1: 3.10, r0: 1.72, back: 1.60, ax: 2.5, bx: -2.2, r: 0.48, nose: 1.22, tail: 0.95, box: 3.2 },     // lorry
];
function vehicle(S, fine) {
  const P = [], K = [], tri = (k, a, b, c) => { P.push(...a, ...b, ...c); K.push(k, k, k); }, quad = (k, a, b, c, d) => { tri(k, a, b, c); tri(k, a, c, d); };
  const w = S.W / 2, h = S.L / 2, y0 = 0.30, sh = w * 0.95, st = [[-h, S.tail * 0.88], [-h + 0.14, S.tail], [S.back, S.y], [S.hood, S.y], [h - 0.35, S.nose + 0.06], [h, S.nose * 0.86]];
  for (let i = 0; i < st.length - 1; i++) {           // lower body: flanks with a shoulder, bonnet and boot
    const [xa, ya] = st[i], [xb, yb] = st[i + 1], ma = ya * 0.72, mb = yb * 0.72;
    for (const s of [1, -1]) { quad(1, [xa, y0, s * w * 0.97], [xb, y0, s * w * 0.97], [xb, mb, s * w], [xa, ma, s * w]); quad(1, [xa, ma, s * w], [xb, mb, s * w], [xb, yb, s * sh], [xa, ya, s * sh]); }
    quad(1, [xa, ya, sh], [xb, yb, sh], [xb, yb, -sh], [xa, ya, -sh]);
  }
  for (const [x, y] of [[h, S.nose * 0.86], [-h, S.tail * 0.88]]) quad(1, [x, y0, -w * 0.97], [x, y0, w * 0.97], [x, y, sh], [x, y, -sh]);
  quad(2, [-h, y0, -w * 0.9], [h, y0, -w * 0.9], [h, y0, w * 0.9], [-h, y0, w * 0.9]);
  // cabin: pillars in the colour of the car, panes set just outside them
  const t = w * (S.H > 2 ? 0.93 : 0.76), cb = [[S.hood, S.y, sh * 0.97], [S.back, S.y, sh * 0.97]], ct = [[S.r1, S.H, t], [S.r0, S.H, t]], e = 0.012, at = (s, u, v) => { const a = [cb[1][0] + (cb[0][0] - cb[1][0]) * u, S.y, cb[0][2]], b = [ct[1][0] + (ct[0][0] - ct[1][0]) * u, S.H, t]; return [a[0] + (b[0] - a[0]) * v, a[1] + (b[1] - a[1]) * v, s * (a[2] + (b[2] - a[2]) * v + e)]; };
  for (const s of [1, -1]) {
    quad(1, [cb[1][0], S.y, s * cb[1][2]], [cb[0][0], S.y, s * cb[0][2]], [S.r1, S.H, s * t], [S.r0, S.H, s * t]);
    const n = S.L > 10 ? 6 : S.box ? 1 : 2; for (let i = 0; i < n; i++) { const g = 0.03, u0 = 0.07 + 0.88 * i / n + (i ? g : 0), u1 = 0.07 + 0.88 * (i + 1) / n - (i < n - 1 ? 0 : 0.02); quad(0, at(s, u0, 0.08), at(s, u1, 0.08), at(s, u1, 0.88), at(s, u0, 0.88)); }
  }
  const pane = (a, b, o) => { quad(1, [a[0], a[1], a[2]], [a[0], a[1], -a[2]], [b[0], b[1], -b[2]], [b[0], b[1], b[2]]); const q = (v, z) => [a[0] + (b[0] - a[0]) * v + o, a[1] + (b[1] - a[1]) * v + 0.008, z * (a[2] + (b[2] - a[2]) * v) * 0.93]; quad(0, q(0.07, 1), q(0.07, -1), q(0.92, -1), q(0.92, 1)); };
  pane(cb[0], ct[0], e); pane(cb[1], ct[1], -e); quad(6, [S.r1, S.H, t], [S.r1, S.H, -t], [S.r0, S.H, -t], [S.r0, S.H, t]);
  if (S.box) { const x1 = 1.40, x0 = -h, z = w, b0 = 0.95, b1 = S.box; const c = [[x0, -z], [x1, -z], [x1, z], [x0, z]]; for (let i = 0; i < 4; i++) { const p = c[i], q = c[(i + 1) % 4]; quad(6, [p[0], b0, p[1]], [q[0], b0, q[1]], [q[0], b1, q[1]], [p[0], b1, p[1]]); } quad(6, ...c.map(p => [p[0], b1, p[1]])); }
  // lamps, grille, bumpers
  for (const s of [1, -1]) { const y = S.nose * 0.86; quad(4, [h + 0.01, y - 0.20, s * w * 0.58], [h + 0.01, y - 0.20, s * w * 0.92], [h + 0.005, y - 0.05, s * w * 0.92], [h + 0.005, y - 0.05, s * w * 0.58]); const q = S.tail * 0.88; quad(5, [-h - 0.01, q - 0.20, s * w * 0.55], [-h - 0.01, q - 0.20, s * w * 0.93], [-h - 0.005, q - 0.05, s * w * 0.93], [-h - 0.005, q - 0.05, s * w * 0.55]); }
  quad(2, [h + 0.012, 0.34, -w * 0.5], [h + 0.012, 0.34, w * 0.5], [h + 0.012, S.nose * 0.62, w * 0.5], [h + 0.012, S.nose * 0.62, -w * 0.5]); quad(2, [-h - 0.012, 0.32, -w * 0.8], [-h - 0.012, 0.32, w * 0.8], [-h - 0.012, 0.44, w * 0.8], [-h - 0.012, 0.44, -w * 0.8]);
  if (fine) for (const x of [S.ax, S.bx]) for (const s of [1, -1]) {       // wheels in dark arches
    const m = 12, z = s * (w - 0.02), zi = s * (w - 0.24); for (let i = 0; i < m; i++) { const a = i / m * 6.2832, b = (i + 1) / m * 6.2832, q = (t, r, zz) => [x + Math.cos(t) * r, S.r + Math.sin(t) * r, zz]; tri(2, q(a, S.r * 1.16, s * (w + 0.004)), q(b, S.r * 1.16, s * (w + 0.004)), [x, S.r, s * (w + 0.004)]); quad(3, q(a, S.r, z + s * 0.03), q(b, S.r, z + s * 0.03), q(b, S.r, zi), q(a, S.r, zi)); tri(3, q(a, S.r, z + s * 0.03), q(b, S.r, z + s * 0.03), [x, S.r, z + s * 0.03]); tri(7, q(a, S.r * 0.62, z + s * 0.036), q(b, S.r * 0.62, z + s * 0.036), [x, S.r, z + s * 0.02]); }
  }
  // every face looks away from the middle of the vehicle
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < P.length; i += 9) { a.set(P[i], P[i + 1], P[i + 2]); b.set(P[i + 3], P[i + 4], P[i + 5]); c.set(P[i + 6], P[i + 7], P[i + 8]); const m = a.clone().add(b).add(c).divideScalar(3), n = b.clone().sub(a).cross(c.clone().sub(a)); m.x *= 0.35; m.y -= S.H * 0.45; if (n.dot(m) < 0) for (let q = 0; q < 3; q++) { const t = P[i + 3 + q]; P[i + 3 + q] = P[i + 6 + q]; P[i + 6 + q] = t; } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('aPart', new THREE.Float32BufferAttribute(K, 1)); g.computeVertexNormals(); return weld(g);
}
/** a car as seen from far away: two boxes and a dark patch under them */
function farCar() {
  const P = [], K = [], box = (k, x0, x1, y0, y1, z0, z1, top) => { const c = [[x0, z0], [x1, z0], [x1, z0 * -1 === z1 ? z1 : z1], [x0, z1]], q = (k, a, b, c, d) => { P.push(...a, ...b, ...c, ...a, ...c, ...d); for (let i = 0; i < 6; i++) K.push(k); }; for (let i = 0; i < 4; i++) { const a = c[i], b = c[(i + 1) % 4]; q(k, [b[0], y0, b[1]], [a[0], y0, a[1]], [a[0], y1, a[1]], [b[0], y1, b[1]]); } q(top, [c[0][0], y1, c[0][1]], [c[3][0], y1, c[3][1]], [c[2][0], y1, c[2][1]], [c[1][0], y1, c[1][1]]); };
  box(1, -0.5, 0.5, 0.20, 0.64, -0.5, 0.5, 1); box(0, -0.33, 0.20, 0.64, 1.0, -0.43, 0.43, 6);
  const g = new THREE.BufferGeometry(); P.push(-0.53, 0.02, -0.58, -0.53, 0.02, 0.58, 0.53, 0.02, 0.58, -0.53, 0.02, -0.58, 0.53, 0.02, 0.58, 0.53, 0.02, -0.58); for (let i = 0; i < 6; i++) K.push(2);
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('aPart', new THREE.Float32BufferAttribute(K, 1)); g.computeVertexNormals(); return weld(g);
}
const WHITES = [0xf3f3f1, 0xf3f3f1, 0xf3f3f1, 0xf3f3f1, 0xecebe6];
const KINDS = [       // share, shape, scale (length, height, width), colours, colours of the roof
  { w: 0.33, g: 0, s: [1, 1, 1], c: [...WHITES, 0xc9ccd0, 0x8f9398, 0x2a2c30, 0x17181b, 0x7a1e22, 0x24406b, 0xc2ab84] },
  { w: 0.31, g: 1, s: [1, 1, 1], c: [...WHITES, ...WHITES, 0x141518, 0x26282c, 0xb9bcc0, 0xb7a27c, 0x4a3b30] },
  { w: 0.14, g: 0, s: [1.02, 1.03, 1], c: [0xe8dab4], top: [0xb81f2a, 0xb81f2a, 0xb81f2a, 0x1f4f9c, 0x2f8a4a, 0xe08a1e] },            // taxis: cream with a coloured roof
  { w: 0.09, g: 2, s: [1, 1, 1], c: [...WHITES, 0xd8c79c, 0x9aa0a6] },
  { w: 0.04, g: 3, s: [1, 1, 1], c: [0xb5202b, 0xb5202b, 0xe9e9e6], top: [0xe9e9e6] },
  { w: 0.05, g: 4, s: [1, 1, 1], c: [0xf3f3f1, 0xd9a21f, 0x2f5fa0], top: [0xf3f3f1, 0xd9dbdc, 0xc9c4b6] },
  { w: 0.04, g: 0, s: [0.98, 0.84, 1.06], c: [0xf2b705, 0xd01818, 0xe8590c, 0x0f5fbf, 0xf3f3f1, 0x111214] },                       // something fast
];
const pickKind = (rnd, n = KINDS.length) => { let t = rnd(), k = 0; while (k < n - 1 && t > KINDS[k].w) { t -= KINDS[k].w; k++; } return k; };
const PAINT = {
  vPars: 'attribute float aPart;attribute vec3 aTop;varying float vPart;varying vec3 vTop;', vMain: 'vPart=aPart;vTop=aTop;', fPars: 'varying float vPart;varying vec3 vTop;float gP=0.0;',
  fColor: `gP=floor(vPart+0.5);if(gP==0.0)diffuseColor.rgb=vec3(0.012,0.016,0.020);else if(gP==2.0)diffuseColor.rgb=vec3(0.020);else if(gP==3.0)diffuseColor.rgb=vec3(0.013);else if(gP==4.0)diffuseColor.rgb=vec3(0.75);else if(gP==5.0)diffuseColor.rgb=vec3(0.30,0.012,0.010);else if(gP==6.0)diffuseColor.rgb=vTop;else if(gP==7.0)diffuseColor.rgb=vec3(0.36);`,
  fRough: 'roughnessFactor=gP==0.0?0.06:gP==1.0||gP==6.0?0.24:gP==7.0?0.35:gP>3.5&&gP<5.5?0.12:0.8;metalnessFactor=gP==7.0?0.8:0.0;',
  fEmis: 'if(gP==4.0)totalEmissiveRadiance+=vec3(1.0,0.95,0.84)*(uLamp*6.0*step(0.5,uDrive)+0.0);if(gP==5.0)totalEmissiveRadiance+=vec3(1.0,0.05,0.03)*uLamp*2.6*step(0.5,uDrive);if(gP==0.0)totalEmissiveRadiance+=vec3(0.010,0.009,0.008)*uLamp;',
};
const paint = drive => patch(surf({ color: 0xffffff, roughness: 0.3, side: THREE.DoubleSide }), Object.assign({}, PAINT, { tex: false, reveal: 'uRMinor', uniforms: { uDrive: { value: drive ? 1 : 0 } }, fPars: PAINT.fPars + 'uniform float uDrive;' }));

let cars = null, far = null, near = [], beams = null, shades = null, lamps = null, lampPos = null, N = 0;
const NEAR = [0, 170, 330, 460][TIER], CAP = [0, 70, 170, 260][TIER];

export function buildTraffic() {
  buildRoutes(); if (!routes.length) return;
  N = [240, 700, 1700, 2600][TIER];
  const rnd = rng(7007), col = new THREE.Color(), lanes = [];
  for (const [ri, R] of routes.entries()) for (const dir of R.oneway ? [1] : [1, -1]) {
    const n = R.oneway ? R.most : Math.max(1, R.most >> 1), busy = R.v > 20 ? 1.5 : R.v > 14 ? 1.1 : 0.8;
    for (let li = 0; li < n; li++) lanes.push({ ri, dir, li, n, w: R.L * busy, v: R.v * (1.12 - 0.20 * (li + 0.5) / n) * (0.95 + rnd() * 0.1) });
  }
  const total = lanes.reduce((a, l) => a + l.w, 0); cars = [];
  for (const l of lanes) {
    const share = l.w / total * N, n = Math.min(Math.floor(routes[l.ri].L / 14), Math.floor(share) + (rnd() < share % 1 ? 1 : 0));
    for (let q = 0; q < n && cars.length < N; q++) {
      let k = pickKind(rnd); if ((k === 4 || k === 5) && l.n > 2 && l.li < l.n - 2) k = 1;            // heavy vehicles stay on the right
      const K = KINDS[k], c = K.c[Math.floor(rnd() * K.c.length)], S = SHAPES[K.g];
      cars.push({ ri: l.ri, dir: l.dir, li: l.li, s: (q + 0.15 + rnd() * 0.6) / n * routes[l.ri].L, v: l.v, g: K.g, sx: K.s[0], sy: K.s[1], sz: K.s[2], L: S.L * K.s[0], W: S.W * K.s[2], H: S.H * K.s[1], c: col.setHex(c).toArray(), t: col.setHex(K.top ? K.top[Math.floor(rnd() * K.top.length)] : c).toArray(), seg: 0, hx: 1, hz: 0, lat: null });
    }
  }
  N = cars.length;
  const inst = (g, mat, n, tops) => { const m = new THREE.InstancedMesh(g, mat, n); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.frustumCulled = false; m.receiveShadow = true; m.matrixAutoUpdate = false; m.visible = false; ctx.scene.add(m); if (tops) { m.setColorAt(0, col); m.instanceColor.setUsage(THREE.DynamicDrawUsage); const a = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute('aTop', a); m.tops = a; } return m; };
  const mat = paint(true); far = inst(farCar(), mat, N, true);
  cars.forEach((c, i) => { far.instanceColor.array.set(c.c, i * 3); far.tops.array.set(c.t, i * 3); });
  if (TIER > 0) near = SHAPES.map(S => inst(vehicle(S, true), mat, CAP, true));
  if (TIER > 1) {
    // sunlit cars throw a shadow of their own (the big shadow map only holds what stands still): the outline of the car
    // drawn out along the light, softer the farther it falls
    const q = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2); q.setAttribute('aSz', new THREE.InstancedBufferAttribute(new Float32Array(CAP * 5 * 3), 3));
    shades = inst(q, patch(new THREE.MeshLambertMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -14, polygonOffsetUnits: -14 }), {
      tex: false, noLamp: true, noEnv: true, vPars: 'attribute vec3 aSz;varying vec3 vSz;varying vec2 vQ;varying vec2 vS;uniform vec3 uSunDir;', vMain: `vSz=aSz;{vec2 ax=normalize(instanceMatrix[0].xz),s=-uSunDir.xz/max(uSunDir.y,0.12);s*=min(1.0,3.6/max(length(s),0.001));vS=vec2(dot(s,ax),dot(s,vec2(-ax.y,ax.x)))*aSz.y;vec2 e=vec2(aSz.x,aSz.z)*0.5+abs(vS)*0.5+0.35;vQ=position.xz*2.0*e+vS*0.5;transformed=vec3(vQ.x,0.0,vQ.y);}`,
      fPars: 'varying vec3 vSz;varying vec2 vQ;varying vec2 vS;',
      fLit: `{float a=0.0;for(int i=0;i<6;i++){float t=float(i)/5.0;vec2 q=abs(vQ-vS*t*0.86)-vec2(vSz.x,vSz.z)*0.5*(1.0-0.22*t)+0.12;float d=length(max(q,0.0))+min(max(q.x,q.y),0.0)-0.12;a=max(a,1.0-smoothstep(-0.04-0.10*t,0.06+0.16*t,d));}
 float g=1.0-smoothstep(-0.5,0.35,max(abs(vQ.x)-vSz.x*0.5,abs(vQ.y)-vSz.z*0.5));outgoingLight=vec3(0.0);diffuseColor.a=max(a*0.66*gVis*(1.0-0.75*uNight),g*0.42);}`,
    }), CAP * 5); shades.szs = q.attributes.aSz; shades.szs.setUsage(THREE.DynamicDrawUsage); shades.renderOrder = 6;
    // the beams of the head lamps on the road
    const p = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0.5, 0, 0);
    beams = inst(p, new THREE.ShaderMaterial({ uniforms: { uLamp: U.uLamp }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -15, polygonOffsetUnits: -15,
      vertexShader: 'varying vec2 vQ;void main(){vQ=vec2(position.x,position.z*2.0);gl_Position=projectionMatrix*viewMatrix*instanceMatrix*vec4(position,1.0);}',
      fragmentShader: 'varying vec2 vQ;uniform float uLamp;void main(){float w=0.25+0.75*vQ.x,a=smoothstep(1.0,0.2,abs(vQ.y)/w)*smoothstep(0.0,0.12,vQ.x)*pow(1.0-vQ.x,1.7);gl_FragColor=vec4(vec3(1.0,0.93,0.80)*a*uLamp*0.30,1.0);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}' }), CAP * 5); beams.renderOrder = 7;
  }
  // head and tail lights as points: what one sees of a car from far away
  lampPos = new Float32Array(N * 6);
  const lc = new Float32Array(N * 6); for (let i = 0; i < N; i++) lc.set([1, 0.93, 0.78, 1, 0.07, 0.04], i * 6);
  const g = new THREE.BufferGeometry(), pa = new THREE.BufferAttribute(lampPos, 3); pa.setUsage(THREE.DynamicDrawUsage); g.setAttribute('position', pa); g.setAttribute('aCol', new THREE.BufferAttribute(lc, 3));
  lamps = new THREE.Points(g, new THREE.ShaderMaterial({
    uniforms: { uPx: U.uPx, uLamp: U.uLamp, uFogDensity: U.uFogDensity },
    vertexShader: `attribute vec3 aCol;uniform float uPx,uLamp,uFogDensity;varying vec3 vC;
void main(){vec4 mv=modelViewMatrix*vec4(position,1.0);float d=max(-mv.z,0.1);float want=1.5*uPx/d,px=clamp(want,1.4,30.0);
 vC=aCol*uLamp*3.0*exp(-d*uFogDensity)*min(1.0,want/px);gl_PointSize=position.y>-50.0?px:0.0;gl_Position=projectionMatrix*mv;}`,
    fragmentShader: `varying vec3 vC;void main(){vec2 q=gl_PointCoord-0.5;float r=clamp(1.0-length(q)*2.0,0.0,1.0);gl_FragColor=vec4(vC*(r*r*(0.35+2.2*r*r)),1.0);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  lamps.frustumCulled = false; lamps.matrixAutoUpdate = false; lamps.renderOrder = 21; lamps.visible = false; lamps.layers.enable(L_REFLECT); ctx.scene.add(lamps);
  updateTraffic(0);
}

let shownT = 0;
const put = (a, o, dx, dz, sx, sy, sz, x, y, z) => { a[o] = dx * sx; a[o + 1] = 0; a[o + 2] = dz * sx; a[o + 3] = 0; a[o + 4] = 0; a[o + 5] = sy; a[o + 6] = 0; a[o + 7] = 0; a[o + 8] = -dz * sz; a[o + 9] = 0; a[o + 10] = dx * sz; a[o + 11] = 0; a[o + 12] = x; a[o + 13] = y; a[o + 14] = z; a[o + 15] = 1; };
export function updateTraffic(dt) {
  moveTrains(); cullParked();
  if (!far) return;
  const show = ctx.state === 'done' && !ctx.introOn && ctx.trafficOn !== false;
  shownT = clamp(shownT + (show ? dt : -dt * 3) / 1.2, 0, 1);
  const vis = shownT > 0, night = U.uLamp.value > 0.02 && vis;
  if (far.visible !== vis) { far.visible = vis; for (const m of near) m.visible = vis; if (shades) shades.visible = vis; }
  if (lamps.visible !== night) lamps.visible = night; if (beams) beams.visible = night;
  if (!vis) return;
  const a = far.instanceMatrix.array, k = Math.min(1, dt * 6), kl = Math.min(1, dt * 0.9), cp = ctx.cam.position, cnt = near.map(() => 0), ND = NEAR * NEAR; let ns = 0;
  for (let i = 0; i < N; i++) {
    const c = cars[i], R = routes[c.ri];
    c.s += c.v * dt; if (c.s >= R.L) { c.s -= R.L; c.seg = c.dir > 0 ? 0 : R.n - 2; c.lat = null; }
    const dist = c.dir > 0 ? c.s : R.L - c.s, cum = R.cum; let j = c.seg;
    while (j < R.n - 2 && cum[j + 1] < dist) j++;
    while (j > 0 && cum[j] > dist) j--;
    c.seg = j;
    const p = R.p, x0 = p[j * 2], z0 = p[j * 2 + 1], x1 = p[j * 2 + 2], z1 = p[j * 2 + 3], sl = cum[j + 1] - cum[j] || 1, t = (dist - cum[j]) / sl;
    let dx = (x1 - x0) / sl * c.dir, dz = (z1 - z0) / sl * c.dir;
    if (c.lat === null) { c.hx = dx; c.hz = dz; } c.hx += (dx - c.hx) * k; c.hz += (dz - c.hz) * k; const hl = Math.hypot(c.hx, c.hz) || 1; dx = c.hx / hl; dz = c.hz / hl;
    // the middle of its lane, measured to the right of the line of the road; lanes come and go along the way
    const nl = R.oneway ? R.ln[j] : Math.max(1, R.ln[j] >> 1), li = Math.min(c.li, nl - 1), want = R.oneway ? (li + 0.5 - nl / 2) * LW : (li + 0.5) * LW;
    c.lat = c.lat === null ? want : c.lat + (want - c.lat) * kl;
    const f = clamp(Math.min(c.s, R.L - c.s) / 16, 0, 1) * shownT, y = R.y[j] + (R.y[j + 1] - R.y[j]) * t + 0.12, x = x0 + (x1 - x0) * t - dz * c.lat, z = z0 + (z1 - z0) * t + dx * c.lat, o = i * 16;
    const ex = x - cp.x, ey = y - cp.y, ez = z - cp.z, m = near[c.g];
    if (m && ex * ex + ey * ey + ez * ez < ND && cnt[c.g] < CAP) {
      const q = cnt[c.g]++; put(m.instanceMatrix.array, q * 16, dx, dz, c.sx * f, c.sy * f, c.sz * f, x, y, z); m.instanceColor.array.set(c.c, q * 3); m.tops.array.set(c.t, q * 3); put(a, o, 1, 0, 0, 0, 0, x, y, z);
      if (shades) { put(shades.instanceMatrix.array, ns * 16, dx, dz, 1, 1, 1, x, y + 0.02, z); shades.szs.array.set([c.L * f, c.H * f, c.W * f], ns * 3); if (night) put(beams.instanceMatrix.array, ns * 16, dx, dz, 17, 1, 7.5, x + dx * c.L * 0.5, y + 0.03, z + dz * c.L * 0.5); ns++; }
    } else put(a, o, dx, dz, c.L * f, c.H * f, c.W * f, x, y, z);
    if (night) {
      const q = i * 6, hl2 = c.L * 0.5, hy = f > 0.5 ? y + 0.7 : -100;
      lampPos[q] = x + dx * hl2; lampPos[q + 1] = hy; lampPos[q + 2] = z + dz * hl2; lampPos[q + 3] = x - dx * hl2; lampPos[q + 4] = hy + 0.1; lampPos[q + 5] = z - dz * hl2;
    }
  }
  far.instanceMatrix.needsUpdate = true;
  near.forEach((m, g) => { m.count = cnt[g]; if (cnt[g]) { m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; m.tops.needsUpdate = true; } });
  if (shades) { shades.count = ns; shades.instanceMatrix.needsUpdate = true; shades.szs.needsUpdate = true; beams.count = night ? ns : 0; if (night) beams.instanceMatrix.needsUpdate = true; }
  if (night) lamps.geometry.attributes.position.needsUpdate = true;
}

// ---------------------------------------------------------------- parked cars
const lots = [];
function buildParked() {
  if (TIER === 0) return;
  const rnd = rng(3131), at = [], cap = [0, 2200, 5200, 8000][TIER], PER = 2 * BAY.d + BAY.aisle;
  for (const { f, a } of PARKS) {
    // the same pattern as the painted bays (ground.js): rows left and right of every lane, measured from one corner
    const [cx, cz, ux, uz, ha, hc] = f, x0 = cx - ux * ha + uz * hc, z0 = cz - uz * ha - ux * hc, full = 0.35 + rnd() * 0.5;
    for (let r = 0; r * PER < 2 * hc; r++) for (const [o, face] of [[BAY.d / 2, 1], [PER - BAY.d / 2, -1]]) {
      const c = r * PER + o; if (c > 2 * hc) continue;
      for (let i = 0; (i + 1) * BAY.w < 2 * ha; i++) { if (rnd() > full || at.length >= cap * 0.7) continue; const q = (i + 0.5) * BAY.w, x = x0 + ux * q - uz * c, z = z0 + uz * q + ux * c; if (!pipA(x, z, a.ring) || a.holes.some(h => pipA(x, z, h)) || buildingAt(x, z) >= 0 || roadGrid.dist(x, z) < 1.2) continue; const s = rnd() < 0.8 ? face : -face; at.push([x, z, -uz * s, ux * s, pickKind(rnd, 4)]); }
    }
  }
  for (const r of ROADS) {
    if (at.length >= cap || r.main || r.path || r.k > 5) continue; const p = r.pts;
    for (let k = 0; k < p.length / 2 - 1; k++) { const ax = p[k * 2], az = p[k * 2 + 1], dx = p[k * 2 + 2] - ax, dz = p[k * 2 + 3] - az, L = Math.hypot(dx, dz); if (L < 14) continue; const ux = dx / L, uz = dz / L; for (let d = 9; d < L - 9; d += 6.4) for (const s of [1, -1]) { if (rnd() > 0.24 || at.length >= cap) continue; const o = (r.hw - 0.5) * s, x = ax + ux * d - uz * o, z = az + uz * d + ux * o; if (buildingAt(x, z) >= 0 || wetAt(x, z)) continue; at.push([x, z, ux * s, uz * s, pickKind(rnd, 4)]); } }
  }
  const T = new Map(), TS = 260; for (const c of at) { const k = Math.floor((c[0] + 40000) / TS) * 1000 + Math.floor((c[1] + 40000) / TS); let a = T.get(k); if (!a) T.set(k, a = []); a.push(c); }
  const mat = paint(false), col = new THREE.Color(), geos = SHAPES.slice(0, 3).map(S => vehicle(S, true)), fg = farCar();
  const mesh = (g0, list, scale) => {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', g0.attributes.position); g.setAttribute('normal', g0.attributes.normal); g.setAttribute('aPart', g0.attributes.aPart); g.setIndex(g0.index); const top = new Float32Array(list.length * 3), m = new THREE.InstancedMesh(g, mat, list.length);
    list.forEach((c, i) => { const S = SHAPES[KINDS[c[4]].g]; put(m.instanceMatrix.array, i * 16, c[2], c[3], scale ? S.L : 1, scale ? S.H : 1, scale ? S.W : 1, c[0], 0.10, c[1]); m.setColorAt(i, col.fromArray(c[5])); top.set(c[6], i * 3); });
    g.setAttribute('aTop', new THREE.InstancedBufferAttribute(top, 3)); m.matrixAutoUpdate = false; m.receiveShadow = true; m.castShadow = !scale && TIER > 1; m.visible = false; m.computeBoundingSphere(); ctx.scene.add(m); return m;
  };
  for (const list of T.values()) {
    for (const c of list) { const K = KINDS[c[4]], h = K.c[Math.floor(rnd() * K.c.length)]; c.push(col.setHex(h).toArray(), col.setHex(K.top ? K.top[Math.floor(rnd() * K.top.length)] : h).toArray()); }
    const lo = mesh(fg, list, true), hi = [0, 1, 2].map(g => list.filter(c => KINDS[c[4]].g === g)).map((l, g) => (l.length ? mesh(geos[g], l, false) : null)).filter(Boolean); lots.push({ lo, hi, c: lo.boundingSphere.center, r: lo.boundingSphere.radius, st: -1 });
  }
}
function cullParked() {
  const p = ctx.cam.position;
  for (const l of lots) { const d = Math.hypot(p.x - l.c.x, p.y, p.z - l.c.z) - l.r, st = d < NEAR * 0.6 ? 0 : d < 1500 ? 1 : 2; if (st === l.st) continue; l.st = st; l.lo.visible = st === 1; for (const m of l.hi) m.visible = st === 0; ctx.shadowDirty = true; }
}

// ---------------------------------------------------------------- the metro
let metro = null; const TR = { cars: 5, len: 17.4, gap: 0.5, dwell: 14 }, trains = [];
export function buildTrains() {
  buildParked();
  const st = METRO.st.map(s => s.s).sort((a, b) => a - b); if (!st.length) return;
  // one round trip as a list of legs [from, to, start, seconds], a stop at every station
  const stops = [90, ...st.filter(s => s > 130 && s < METRO.L - 130), METRO.L - 90], legs = []; let t = 0;
  for (let i = 0; i < stops.length - 1; i++) { const d = stops[i + 1] - stops[i], T = d / 17 + 9; legs.push([stops[i], stops[i + 1], t, T]); t += T + TR.dwell; }
  const n = [2, 3, 4, 5][TIER]; for (const dir of [1, -1]) for (let i = 0; i < n; i++) trains.push({ dir, ph: i / n * t + (dir < 0 ? 31 : 0) });
  metro = { legs, T: t };
  const P = [], K = [], q = (k, a, b, c, d) => { P.push(...a, ...b, ...c, ...a, ...c, ...d); for (let i = 0; i < 6; i++) K.push(k); };
  const prof = [[0.35, 1.25], [0.75, 1.36], [2.35, 1.36], [3.05, 1.18], [3.45, 0.75], [3.52, 0]], N2 = prof.length;     // height, half width
  for (let i = 0; i < N2 - 1; i++) for (const s of [1, -1]) { const [y0, w0] = prof[i], [y1, w1] = prof[i + 1], v = [[-0.5, y0, s * w0], [0.5, y0, s * w0], [0.5, y1, s * w1], [-0.5, y1, s * w1]]; q(0, ...(s > 0 ? v : v.reverse())); }
  for (const e of [0.5, -0.5]) for (let i = 0; i < N2 - 1; i++) { const [y0, w0] = prof[i], [y1, w1] = prof[i + 1], v = [[e, y0, -w0], [e, y0, w0], [e, y1, w1], [e, y1, -w1]]; q(1, ...(e < 0 ? v : v.reverse())); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('aEnd', new THREE.Float32BufferAttribute(K, 1)); g.computeVertexNormals();
  const im = new THREE.InstancedMesh(weld(g), patch(surf({ color: 0xffffff, roughness: 0.28, side: THREE.DoubleSide }), {
    tex: false, reveal: 'uRMinor', vPars: 'attribute float aEnd;varying vec3 vL;varying float vE;', vMain: `vL=vec3(position.x*${TR.len.toFixed(1)},position.y,position.z);vE=aEnd;`, fPars: 'varying vec3 vL;varying float vE;float gW=0.0;',
    fColor: `{float y=vL.y,x=vL.x+${(TR.len / 2).toFixed(1)};vec3 c=vec3(0.72,0.74,0.76);c=mix(c,vec3(0.04,0.18,0.42),smoothstep(1.02,1.06,y)*(1.0-smoothstep(1.20,1.24,y)));c=mix(c,vec3(0.10,0.42,0.62),smoothstep(1.24,1.27,y)*(1.0-smoothstep(1.32,1.35,y)));c=mix(c,vec3(0.05),1.0-smoothstep(0.42,0.5,y));
 float win=smoothstep(1.48,1.52,y)*(1.0-smoothstep(2.50,2.55,y));float dr=abs(mod(x,5.8)-2.9);win*=1.0-0.75*step(0.62,dr)*step(dr,0.70);win*=vE<0.5?step(0.4,x)*step(x,${(TR.len - 0.4).toFixed(1)}):step(abs(vL.z),1.05);c=mix(c,vec3(0.02,0.026,0.032),win);gW=win;diffuseColor.rgb=c;}`,
    fRough: 'roughnessFactor=mix(0.30,0.07,gW);', fEmis: 'totalEmissiveRadiance+=vec3(0.95,0.97,1.0)*gW*(uLamp*1.5+0.03);',
  }), trains.length * TR.cars);
  im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); im.frustumCulled = false; im.receiveShadow = true; im.matrixAutoUpdate = false; im.layers.enable(L_REFLECT); im.layers.enable(L_WATER); ctx.scene.add(im); metro.im = im; moveTrains();
}
function moveTrains() {
  if (!metro || !metro.im) return;
  const { legs, T, im } = metro, a = im.instanceMatrix.array, len = TR.cars * (TR.len + TR.gap), on = ctx.trafficOn !== false; if (im.visible !== on) im.visible = on; if (!on) return; let i = 0;
  for (const tr of trains) {
    const t = (U.uTime.value + tr.ph) % T; let s = legs[0][0]; for (const l of legs) { if (t < l[2]) break; s = l[0] + (l[1] - l[0]) * sm(clamp((t - l[2]) / l[3], 0, 1)); }
    if (tr.dir < 0) s = METRO.L - s;
    for (let c = 0; c < TR.cars; c++) { const m = s + (c + 0.5) * (TR.len + TR.gap) - len / 2, p = deckAt(clamp(m, 1, METRO.L - 1)), r = 2.05 * tr.dir; put(a, i++ * 16, p[2], p[3], TR.len, 1, 1, p[0] - p[3] * r, DECK_Y + 0.12, p[1] + p[2] * r); }
  }
  im.instanceMatrix.needsUpdate = true;
}
