// The ground: a painted "macro" map (land-use tints, beach sand, road dust, soft contact shading around every
// building), plus parks, wetlands and sports grounds, and all the water: the sea with its surf, the tidal rivers, ponds.
import { THREE, MAP, ctx, dec, EXT, TIER, rng, clamp } from './core.js';
import { Earcut } from 'three/src/extras/Earcut.js';
import { patch } from './atmo.js';
import { ROADS, ribbon } from './geo.js';
import { B } from './buildings.js';

const AK = MAP.ak;
export const AREAS = MAP.a.map(a => ({ kind: AK[a[0]], nm: a[1], ring: dec(a[2]), holes: a.slice(3).map(dec) }));
for (const a of AREAS) {
  const r = a.ring, n = r.length / 2; let s = 0, cx = 0, cz = 0, x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; s += r[i * 2] * r[j * 2 + 1] - r[j * 2] * r[i * 2 + 1]; cx += r[i * 2]; cz += r[i * 2 + 1]; x0 = Math.min(x0, r[i * 2]); x1 = Math.max(x1, r[i * 2]); z0 = Math.min(z0, r[i * 2 + 1]); z1 = Math.max(z1, r[i * 2 + 1]); }
  a.area = Math.abs(s) / 2; a.cx = cx / n; a.cz = cz / n; a.bb = [x0, z0, x1, z1];
}
const GREEN = { park: 0x5b7340, garden: 0x647a48, grass: 0x74884f, ground: 0xa58a62, pitch: 0x71894f, court: 0x5f7f72, stadium: 0x71894f, wood: 0x45642f, scrub: 0x74824f, cemetery: 0x7c8658, nursery: 0x5b7a42, wetland: 0x5c7040, farm: 0x7f944f };
const ZONE = { residential: '#8e8f68', commercial: '#a09a88', military: '#7f8f5e', railway: '#857d70', construction: '#b08a66', religious: '#a0977a', cemetery: '#86905f', nursery: '#6c8f49', ground: '#a58c66', park: '#66863f', garden: '#66863f', grass: '#75904d', wood: '#4f7638', scrub: '#7c8a54', pitch: '#6c934c', stadium: '#6c934c', court: '#7b8f7c', wetland: '#5d7742', farm: '#7f9a4e' };

// ---------------------------------------------------------------- the sea and the shore
// The coast comes as one line running from north to south with the land on its left; closing it far out in the west
// gives the sea. SHORE keeps the line itself, islands follow as closed rings.
const FAR = 60000, SEA = (() => {
  const c = dec(MAP.sea.c), n = c.length, ring = new Float32Array(n + 6);
  ring.set(c); ring.set([c[n - 2], FAR, -FAR, FAR, -FAR, c[1]], n);
  return { shore: c, ring, isles: MAP.sea.i.map(dec) };
})();
const RIVERS = MAP.rivp.map(r => r.map(dec));
// Two grids over the map and a strip around it. WET: 1 = open sea, 2 = river or pond (used to keep trees and beach sand
// out of the water). The other one becomes a texture for the water shader: how far it is to the beach, how open the water
// is (half at the beach, nothing up a river, one far out), and how far it is to the harbour moles.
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
for (const r of RIVERS) fillGrid(r, 2);
for (const a of AREAS) if (a.kind === 'water') fillGrid([a.ring, ...a.holes], 2);
if (MAP.lm.fort) fillGrid([dec(MAP.lm.fort), dec(MAP.lm.court)], 3);
/** nothing may be planted inside this ring: something is built there that the list of buildings does not have */
export const keepClear = ring => fillGrid([ring], 3);
/** 0 = dry land, 1 = sea, 2 = river or pond, 3 = built over */
export function wetAt(x, z) { const i = Math.floor((x - GX) / GW * GN), j = Math.floor((z - GZ) / GH * GN); return i < 0 || j < 0 || i >= GN || j >= GN ? 0 : WET[j * GN + i]; }
/** the pieces of real beach near the map: [ax, az, bx, bz], without the lines that only close off a river mouth */
export const BEACH = [];
for (const line of [SEA.shore, ...SEA.isles.map(r => { const c = new Float32Array(r.length + 2); c.set(r); c.set([r[0], r[1]], r.length); return c; })]) {
  for (let i = 2; i < line.length; i += 2) {
    const ax = line[i - 2], az = line[i - 1], bx = line[i], bz = line[i + 1], L = Math.hypot(bx - ax, bz - az);
    if (!L || Math.max(ax, bx) < GX || Math.min(ax, bx) > GX + GW || Math.max(az, bz) < GZ || Math.min(az, bz) > GZ + GH) continue;
    const ox = (bz - az) / L * 9, oz = -(bx - ax) / L * 9, mouth = t => wetAt(ax + (bx - ax) * t + ox, az + (bz - az) * t + oz) === 2;      // 9 m inland
    const n = Math.max(1, Math.round(L / 20)); let s = -1;
    for (let k = 0; k <= n; k++) { const dry = k < n && !mouth((k + 0.5) / n); if (dry && s < 0) s = k; else if (!dry && s >= 0) { BEACH.push([ax + (bx - ax) * s / n, az + (bz - az) * s / n, ax + (bx - ax) * k / n, az + (bz - az) * k / n]); s = -1; } }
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

function macroTexture(trees) {
  const S = TIER === 2 ? 4096 : 2048, M = 300, gx0 = EXT[0] - M, gz0 = EXT[1] - M, gw = EXT[2] - EXT[0] + 2 * M, gh = EXT[3] - EXT[1] + 2 * M;
  const cv = document.createElement('canvas'); cv.width = cv.height = S; const c = cv.getContext('2d');
  // --- soft layer at low resolution
  const Lr = 512, lo = document.createElement('canvas'); lo.width = lo.height = Lr; const l = lo.getContext('2d');
  const lx = x => (x - gx0) / gw * Lr, lz = z => (z - gz0) / gh * Lr;
  l.fillStyle = '#8b8a60'; l.fillRect(0, 0, Lr, Lr);
  const poly = (g, r, fx, fz) => { g.moveTo(fx(r[0]), fz(r[1])); for (let i = 2; i < r.length; i += 2) g.lineTo(fx(r[i]), fz(r[i + 1])); g.closePath(); };
  for (const a of AREAS) { const col = ZONE[a.kind]; if (!col) continue; l.beginPath(); poly(l, a.ring, lx, lz); l.fillStyle = col; l.globalAlpha = 0.8; l.fill(); }
  l.globalAlpha = 1;
  // deep green where the land is open (coconut groves, garden compounds), barer where it is packed
  const DC = 70, dens = new Map();
  for (const b of B) { const k = Math.floor(b.cx / DC) * 4096 + Math.floor(b.cz / DC); dens.set(k, (dens.get(k) || 0) + b.area); }
  for (let x = EXT[0] - M; x < EXT[2] + M; x += DC) for (let z = EXT[1] - M; z < EXT[3] + M; z += DC) {
    const cover = (dens.get(Math.floor(x / DC) * 4096 + Math.floor(z / DC)) || 0) / (DC * DC);
    const g = l.createRadialGradient(lx(x + DC / 2), lz(z + DC / 2), 0, lx(x + DC / 2), lz(z + DC / 2), DC * 1.3 / gw * Lr);
    if (cover < 0.24) { const a = (0.24 - cover) / 0.24 * 0.62; g.addColorStop(0, 'rgba(78,104,46,' + a.toFixed(3) + ')'); g.addColorStop(1, 'rgba(78,104,46,0)'); }
    else { const a = Math.min(0.4, (cover - 0.24) * 0.8); g.addColorStop(0, 'rgba(156,146,130,' + a.toFixed(3) + ')'); g.addColorStop(1, 'rgba(156,146,130,0)'); }
    l.fillStyle = g; l.fillRect(lx(x - DC), lz(z - DC), DC * 3 / gw * Lr, DC * 3 / gh * Lr);
  }
  const rnd = rng(77);
  for (let i = 0; i < 1100; i++) {          // darker growth, dry grass, and the red laterite soil showing through
    const x = rnd() * Lr, z = rnd() * Lr, r = 4 + rnd() * 20, g = l.createRadialGradient(x, z, 0, x, z, r), d = rnd();
    g.addColorStop(0, d < 0.45 ? 'rgba(44,62,26,0.16)' : d < 0.75 ? 'rgba(214,204,150,0.09)' : 'rgba(158,92,56,0.17)'); g.addColorStop(1, 'rgba(0,0,0,0)'); l.fillStyle = g; l.fillRect(x - r, z - r, r * 2, r * 2);
  }
  c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high'; c.drawImage(lo, 0, 0, S, S);
  // --- crisp layer
  const X = x => (x - gx0) / gw * S, Z = z => (z - gz0) / gh * S, k = S / gw;
  c.lineCap = 'round'; c.lineJoin = 'round';
  // things that overlap themselves are painted solid on a layer of their own first, then laid over with one opacity
  const H = S / 2, ly = document.createElement('canvas'); ly.width = ly.height = H; const a = ly.getContext('2d'), kh = H / gw;
  const hx = x => (x - gx0) / gw * H, hz = z => (z - gz0) / gh * H;
  a.lineCap = 'round'; a.lineJoin = 'round';
  const layer = (alpha, draw) => { a.clearRect(0, 0, H, H); draw(); c.globalAlpha = alpha; c.drawImage(ly, 0, 0, S, S); c.globalAlpha = 1; };
  // the beach: a strip of sand of uneven width, wet and darker at the water's edge
  for (const [w, colr, alpha] of [[50, '#c2b284', 0.35], [36, '#d6c498', 0.7], [25, '#e0cfa6', 0.85], [8, '#a08a64', 0.75]]) layer(alpha, () => {
    a.strokeStyle = colr;
    for (const s of BEACH) { a.lineWidth = Math.max(1, w * kh * (0.95 + 0.35 * Math.sin(s[0] * 0.013 + s[1] * 0.017))); a.beginPath(); a.moveTo(hx(s[0]), hz(s[1])); a.lineTo(hx(s[2]), hz(s[3])); a.stroke(); }
  });
  for (const a of AREAS) if (a.kind === 'beach') { c.beginPath(); poly(c, a.ring, X, Z); c.fillStyle = '#dccba2'; c.fill(); }
  // undergrowth: thousands of soft bushes and low crowns, so open ground never looks like a lawn
  {
    const bush = ['58,82,34', '74,96,42', '48,70,30', '92,108,52', '66,88,48'].map(h => { const q = document.createElement('canvas'); q.width = q.height = 32; const g = q.getContext('2d'), r = g.createRadialGradient(14, 14, 0, 16, 16, 16); r.addColorStop(0, 'rgba(' + h + ',0.62)'); r.addColorStop(0.6, 'rgba(' + h + ',0.40)'); r.addColorStop(1, 'rgba(' + h + ',0)'); g.fillStyle = r; g.fillRect(0, 0, 32, 32); return q; });
    const no = AREAS.filter(q => ['pitch', 'court', 'stadium', 'ground', 'beach', 'farm', 'railway'].includes(q.kind)), n = TIER === 2 ? 90000 : TIER === 1 ? 45000 : 20000;
    for (let i = 0; i < n; i++) {
      const x = gx0 + rnd() * gw, z = gz0 + rnd() * gh; if (wetAt(x, z) || wetAt(x + 13, z) === 1 || wetAt(x - 13, z) === 1 || wetAt(x, z - 13) === 1) continue;
      if (no.some(q => x > q.bb[0] && x < q.bb[2] && z > q.bb[1] && z < q.bb[3] && pipA(x, z, q.ring))) continue;
      const w = Math.max(1.6, (1.6 + rnd() * rnd() * 5.5) * k); c.drawImage(bush[i % 5], X(x) - w, Z(z) - w, w * 2, w * 2);
    }
  }
  c.strokeStyle = 'rgba(176,160,130,0.5)';
  for (const r of ROADS) { if (r.path) continue; c.beginPath(); const p = r.pts; c.moveTo(X(p[0]), Z(p[1])); for (let i = 2; i < p.length; i += 2) c.lineTo(X(p[i]), Z(p[i + 1])); c.lineWidth = (r.hw * 2 + 4) * k; c.stroke(); }
  // contact shading: every footprint casts a soft dark skirt on the ground
  a.strokeStyle = '#150f08'; a.fillStyle = '#150f08';
  for (const [w, alpha] of [[13, 0.10], [7.5, 0.12], [3.5, 0.15]]) layer(alpha, () => {
    a.lineWidth = Math.max(1.2, w * kh);
    for (let i = 0; i < B.length; i += 120) { a.beginPath(); for (let j = i; j < Math.min(B.length, i + 120); j++) poly(a, B[j].ring, hx, hz); a.stroke(); a.fill(); }
  });
  // leaf litter and deep shade under every crown
  if (trees && trees.length) {
    const sp = document.createElement('canvas'); sp.width = sp.height = 64; const sg = sp.getContext('2d');
    const gr = sg.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(26,38,14,0.40)'); gr.addColorStop(0.55, 'rgba(26,38,14,0.25)'); gr.addColorStop(1, 'rgba(26,38,14,0)');
    sg.fillStyle = gr; sg.fillRect(0, 0, 64, 64);
    for (const t of trees) { const r = Math.max(1.5, t[2] * 1.35 * k); c.drawImage(sp, X(t[0]) - r, Z(t[1]) - r, r * 2, r * 2); }
  }
  const t = new THREE.CanvasTexture(cv); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = Math.min(8, ctx.renderer.capabilities.getMaxAnisotropy()); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return { t, org: new THREE.Vector2(gx0, gz0), size: new THREE.Vector2(gw, gh) };
}

export function buildGround(trees) {
  const mac = macroTexture(trees);
  const gm = patch(new THREE.MeshLambertMaterial({ color: 0xffffff }), {
    uniforms: { uMacro: { value: mac.t }, uMOrg: { value: mac.org }, uMSize: { value: mac.size }, uFarCol: { value: new THREE.Color(0x85855a) } },
    fPars: `uniform sampler2D uMacro;uniform vec2 uMOrg,uMSize;uniform vec3 uFarCol;
float gFarLit=0.0,gIns=1.0;
float fbox(vec2 p,vec2 lo,vec2 hi,float w){vec2 a=smoothstep(lo-w,lo+w,p)*(1.0-smoothstep(hi-w,hi+w,p));return a.x*a.y;}
// beyond the mapped streets the land carries on as painted palm groves, paddy fields and villages
vec3 farLand(vec2 p){
 float dens=smoothstep(0.38,0.72,fbm3(p*0.00050+3.1));
 float fld=smoothstep(0.66,0.76,vn(p*0.0010+23.0))*(1.0-dens);
 vec3 veg=mix(vec3(0.050,0.088,0.026),vec3(0.105,0.150,0.050),vn(p*0.011))*(0.70+0.60*vn(p*0.047+3.0));
 vec3 c=mix(veg,uFarCol*(0.80+0.36*vn(p*0.0085)),0.16+0.34*dens*smoothstep(0.35,0.7,vn(p*0.016+5.0)));
 c=mix(c,vec3(0.150,0.215,0.060)*(0.88+0.24*vn(p*0.006)),fld);
 bool rt=vn(p*0.0006+40.0)>0.5;mat2 R=mat2(0.80,-0.60,0.60,0.80);
 vec2 q=(rt?R*p:p)/23.0;vec2 sdr=rt?R*uSunDir.xz:uSunDir.xz;
 float fw=max(fwidth(q.x),fwidth(q.y));
 float amt=(0.20+0.34*dens)*(1.0-fld),vis=clamp(1.15-fw*1.6,0.0,1.0),avg=amt*0.34;
 vec3 flat_=mix(c,vec3(0.330,0.255,0.200),avg);
 if(vis<=0.0){gFarLit=avg*0.022;return flat_;}
 // single crowns, as light and shadow in the canopy
 float cr=vn(p*0.17)*0.6+vn(p*0.31+9.0)*0.4;c*=mix(1.0,0.62+0.80*cr,1.0-smoothstep(0.08,0.4,fw));
 vec2 ci=floor(q),cf=fract(q);float r1=h21(ci),r2=h21(ci+19.7);
 vec2 lo=vec2(0.12+0.24*r2,0.12+0.24*fract(r2*7.3)),hi=vec2(0.86-0.22*fract(r1*5.1),0.86-0.22*fract(r1*9.7));
 float has=step(1.0-amt,r1),inb=fbox(cf,lo,hi,fw);
 vec2 so=clamp(sdr/max(uSunDir.y,0.25)*0.26,-0.3,0.3);
 float shd=fbox(cf+so,lo,hi,fw)*(1.0-inb);
 vec3 roof=mix(mix(vec3(0.30,0.105,0.060),vec3(0.19,0.085,0.055),fract(r1*31.0)),mix(vec3(0.27,0.26,0.24),vec3(0.55,0.53,0.48),fract(r1*13.7)),step(0.5,r2));
 vec3 cn=c*(1.0-0.5*shd*has);
 cn=mix(cn,roof,has*inb);
 float dot_=smoothstep(0.16,0.05,length(cf-vec2(0.3+0.4*r2,0.3+0.4*fract(r1*3.7))))*step(0.45,fract(r1*31.7))*has;
 gFarLit=mix(avg*0.022,dot_*0.5,vis);
 return mix(flat_,cn,vis);
}`,
    fEmis: 'totalEmissiveRadiance+=vec3(1.0,0.70,0.40)*gFarLit*(1.0-gIns)*uLamp*1.6;',
    fColor: `{vec2 muv=(vWPos.xz-uMOrg)/uMSize;vec3 mc=texture2D(uMacro,clamp(muv,0.0,1.0)).rgb;
 float ins=smoothstep(0.0,0.07,min(min(muv.x,1.0-muv.x),min(muv.y,1.0-muv.y)));
 gIns=ins;vec3 farc=ins<0.999?farLand(vWPos.xz):mc;
 vec3 g=mix(farc,mc,ins);float d=length(vWPos-cameraPosition);
 float nk=1.0-smoothstep(50.0,420.0,d);
 float patchy=vn(vWPos.xz*0.035)*0.6+vn(vWPos.xz*0.11)*0.4;
 g=mix(g,g*vec3(0.82,0.98,0.66),smoothstep(0.50,0.72,patchy)*0.45*ins);
 g=mix(g,g*vec3(1.12,1.02,0.86),smoothstep(0.56,0.30,patchy)*0.35);
 g*=1.0+(vn(vWPos.xz*0.9)-0.5)*0.26*nk+(vn(vWPos.xz*3.7)-0.5)*0.16*(1.0-smoothstep(15.0,120.0,d));
 diffuseColor.rgb=g;}`,
  });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(70000, 70000).rotateX(-Math.PI / 2), gm);
  ground.receiveShadow = true; ground.matrixAutoUpdate = false; ground.renderOrder = -10; ctx.scene.add(ground);

  // ---- green areas
  const pos = [], col = [], idx = [], wpos = [], widx = [], sea = [], c = new THREE.Color();
  const addPoly = (ring, holes, y, P, I, color) => {
    let flat = ring; const hi = [];
    if (holes.length) { flat = Array.from(ring); for (const h of holes) { hi.push(flat.length / 2); for (const v of h) flat.push(v); } }
    const tr = Earcut.triangulate(flat, hi, 2), base = P.length / 3; if (!tr.length) return;
    for (let i = 0; i < flat.length; i += 2) { P.push(flat[i], y, flat[i + 1]); if (color) col.push(color.r, color.g, color.b); }
    const a = tr[0], b = tr[1], d = tr[2];
    const up = (flat[b * 2 + 1] - flat[a * 2 + 1]) * (flat[d * 2] - flat[a * 2]) - (flat[b * 2] - flat[a * 2]) * (flat[d * 2 + 1] - flat[a * 2 + 1]) > 0;
    for (let i = 0; i < tr.length; i += 3) I.push(base + tr[i], base + tr[i + (up ? 1 : 2)], base + tr[i + (up ? 2 : 1)]);
  };
  // the open sea first, then rivers and ponds: one mesh, told apart by the attribute aSea
  addPoly(SEA.ring, SEA.isles, 0.05, wpos, widx, null); while (sea.length < wpos.length / 3) sea.push(1);
  for (const r of RIVERS) addPoly(r[0], r.slice(1), 0.05, wpos, widx, null);
  for (const a of AREAS) {
    if (a.kind === 'water') { addPoly(a.ring, a.holes, 0.06, wpos, widx, null); continue; }
    const g = GREEN[a.kind]; if (g == null) continue;
    addPoly(a.ring, a.holes, a.kind === 'pitch' || a.kind === 'court' ? 0.05 : 0.035, pos, idx, c.setHex(g));
  }
  while (sea.length < wpos.length / 3) sea.push(0);
  // streams and drains: dark and still
  const drain = { pos: [], att: [], idx: [] };
  for (const r of MAP.riv) ribbon(drain, dec(r[1]), r[0] / 2, 0.045, 0, null);
  { const base = pos.length / 3; c.setHex(0x3f4a38); for (let i = 0; i < drain.pos.length; i += 3) { pos.push(drain.pos[i], drain.pos[i + 1], drain.pos[i + 2]); col.push(c.r, c.g, c.b); } for (const i of drain.idx) idx.push(base + i); }

  const mk = (P, I, mat, attr) => {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    for (const k in attr) g.setAttribute(k, new THREE.Float32BufferAttribute(attr[k][0], attr[k][1]));
    const n = new Float32Array(P.length); for (let i = 1; i < n.length; i += 3) n[i] = 1; g.setAttribute('normal', new THREE.BufferAttribute(n, 3));
    g.setIndex(I); const m = new THREE.Mesh(g, mat); m.receiveShadow = true; m.matrixAutoUpdate = false; m.frustumCulled = false; ctx.scene.add(m); return m;
  };
  const areaMat = patch(new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), {
    reveal: 'uRMinor',
    fColor: `{float d=length(vWPos-cameraPosition);float nk=1.0-smoothstep(60.0,420.0,d);
 diffuseColor.rgb*=0.80+0.34*vn(vWPos.xz*0.07);
 diffuseColor.rgb*=0.90+0.20*vn(vWPos.xz*1.3)*nk;
 diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(1.28,1.12,0.68),smoothstep(0.52,0.85,vn(vWPos.xz*0.021+31.0))*0.38);}`,
  });
  mk(pos, idx, areaMat, { color: [col, 3] }).renderOrder = -8;
  // Water is always there: unlike the town it does not appear with the building animation. It is drawn before the
  // ground, so the ground underneath costs nothing.
  const waterMat = patch(new THREE.MeshLambertMaterial({ color: 0xffffff, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), {
    uniforms: { uShore: { value: shoreTexture() }, uShoreRect: { value: new THREE.Vector4(GX, GZ, GW, GH) } },
    vPars: 'attribute float aSea;varying float vSea;', vMain: 'vSea=aSea;',
    fPars: 'uniform sampler2D uShore;uniform vec4 uShoreRect;varying float vSea;float gFoam=0.0,gOpen=0.0;',
    fColor: `{vec2 p=vWPos.xz,uv=(p-uShoreRect.xy)/uShoreRect.zw,ed=min(uv,1.0-uv);float ins=smoothstep(0.0,0.05,min(ed.x,ed.y));
 vec3 sh=texture2D(uShore,clamp(uv,0.0,1.0)).rgb;gOpen=mix(vSea,sh.g,ins);float dist=sh.r*${SURF.toFixed(1)},mole=sh.b*${SURF.toFixed(1)},aa=max(fwidth(p.x),fwidth(p.y));
 vec3 w=mix(vec3(0.050,0.078,0.050),vec3(0.082,0.185,0.150),smoothstep(0.10,0.55,gOpen));      // river green, turquoise over the sand,
 w=mix(w,vec3(0.014,0.066,0.098),smoothstep(0.60,1.0,gOpen));                                       // deep blue farther out
 w*=0.80+0.40*vn(p*vec2(0.0021,0.0013)+7.0);
 if(ins>0.0&&vSea>0.5&&min(dist,mole+80.0)<${(SURF - 1).toFixed(1)}){
  // rows of surf rolling in: each has a sharp front and a ragged tail, and breaks up along the beach
  float n=vn(p*0.013),ph=(dist+uTime*2.2)/19.0+n*0.85+vn(p*0.05)*0.16,s=fract(ph),row=floor(ph);
  float cr=smoothstep(0.0,0.06,s)*(1.0-smoothstep(0.06,0.55,s))*smoothstep(0.34,0.62,vn(p*0.014+row*3.7));
  float rag=0.35+0.65*smoothstep(0.30,0.70,vn(p*0.55+uTime*0.22)*0.6+vn(p*1.7-uTime*0.35)*0.4);
  float f=mix(cr*rag,0.15,smoothstep(2.5,8.0,aa))*(1.0-smoothstep(12.0,58.0,dist+n*18.0));
  f=max(f,(1.0-smoothstep(1.0,5.5+2.2*sin(uTime*0.55+n*9.0),dist))*(0.55+0.45*rag));                 // the wash at the water's edge
  f=max(f,(1.0-smoothstep(5.5,9.0+2.5*sin(uTime*0.8+vn(p*0.06)*12.0),mole))*(0.25+0.75*rag)*smoothstep(0.55,0.85,gOpen));   // and around the moles
  gFoam=clamp(f*ins,0.0,1.0);w=mix(w,vec3(0.78,0.82,0.80),gFoam*0.88);
 }
 diffuseColor.rgb=w;}`,
    fLit: `{vec3 vdir=normalize(vWPos-cameraPosition);vec2 wp=vWPos.xz;float t=uTime;
 // long-crested waves of five sizes running in from the south-west; each size fades out before it gets smaller than a pixel
 vec2 q=vec2(wp.x*0.77-wp.y*0.64,(wp.x*0.64+wp.y*0.77)*0.36);q.x+=(vn(wp*0.021)-0.5)*9.0;
 float fw=max(fwidth(wp.x),fwidth(wp.y)),op=smoothstep(0.25,0.85,gOpen),wa=clamp(1.3-fw*0.75,0.0,1.0);
 float s1=(vn(q*0.95-vec2(t*1.2,3.0))-0.5)*0.24*wa,s2=(vn(q*0.46-vec2(t*0.80,9.0))-0.5)*0.30*clamp(1.3-fw*0.42,0.0,1.0);
 float s3=(vn(q*0.22-vec2(t*0.52,-t*0.05))-0.5)*0.18*clamp(1.3-fw*0.20,0.0,1.0),s4=(vn(q*0.095-vec2(t*0.33,-7.0))-0.5)*0.065*clamp(1.3-fw*0.09,0.0,1.0),s5=(vn(q*0.040-vec2(t*0.17,5.0))-0.5)*0.026*clamp(1.3-fw*0.035,0.0,1.0);
 // the swell comes and goes in broad patches
 float gust=0.55+0.9*vn(wp*0.0043+vec2(t*0.010,0.0));
 float sl=(s1+s2)*(0.40+0.60*op)+(s3+s4+s5)*op*gust,sx=(vn(wp*0.55+vec2(t*0.5,-t*0.4))-0.5)*0.18*wa+(vn(wp*0.21+vec2(-t*0.2,t*0.3))-0.5)*0.12*op*clamp(1.3-fw*0.20,0.0,1.0);
 vec3 wn=normalize(vec3(-0.77*sl+0.64*sx,1.0,0.64*sl+0.77*sx));
 vec3 rv=reflect(vdir,wn);rv.y=max(abs(rv.y),0.05+0.10*op);rv=normalize(rv);
 float rough=op*(1.0-wa),fres=0.025+0.975*pow(1.0-max(dot(-vdir,wn),0.0),5.0);fres*=1.0-0.42*rough;
 float sd=max(dot(normalize(reflect(vdir,wn)),uSunDir),0.0);
 vec3 spec=uSunCol*(pow(sd,mix(220.0,90.0,rough))*mix(1.2,0.55,rough)+pow(sd,20.0)*0.035);
 outgoingLight=mix(outgoingLight,atmSky(rv),clamp(fres+0.04,0.0,1.0)*(1.0-0.8*gFoam))+spec*(1.0-gFoam);}`,
  });
  mk(wpos, widx, waterMat, { aSea: [sea, 1] }).renderOrder = -12;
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
