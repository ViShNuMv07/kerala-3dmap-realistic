// The ground: a painted "macro" map (land-use tints, road dust, soft contact shading around every
// building), plus parks, sports grounds, ponds and the distant rivers.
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
const GREEN = { park: 0x5c7a44, garden: 0x617f48, grass: 0x788d54, ground: 0xa89c72, pitch: 0x6f9650, court: 0x5a8273, stadium: 0x6d944e, wood: 0x466f36, scrub: 0x7f8c5a, cemetery: 0x8e9466, nursery: 0x5f8a44 };
const ZONE = { residential: '#ada28c', commercial: '#a5a198', military: '#8f9873', railway: '#857d70', construction: '#b59c7b', religious: '#aba189', cemetery: '#9a9a76', nursery: '#7a9458', ground: '#ad9e76', park: '#76925a', garden: '#76925a', grass: '#84975f', wood: '#63824c', scrub: '#8b9366', pitch: '#7a9a58', stadium: '#7a9a58', court: '#829385' };

function macroTexture(trees) {
  const S = TIER === 2 ? 4096 : 2048, M = 300, gx0 = EXT[0] - M, gz0 = EXT[1] - M, gw = EXT[2] - EXT[0] + 2 * M, gh = EXT[3] - EXT[1] + 2 * M;
  const cv = document.createElement('canvas'); cv.width = cv.height = S; const c = cv.getContext('2d');
  // --- soft layer at low resolution
  const Lr = 512, lo = document.createElement('canvas'); lo.width = lo.height = Lr; const l = lo.getContext('2d');
  const lx = x => (x - gx0) / gw * Lr, lz = z => (z - gz0) / gh * Lr;
  l.fillStyle = '#a99d86'; l.fillRect(0, 0, Lr, Lr);
  const poly = (g, r, fx, fz) => { g.moveTo(fx(r[0]), fz(r[1])); for (let i = 2; i < r.length; i += 2) g.lineTo(fx(r[i]), fz(r[i + 1])); g.closePath(); };
  for (const a of AREAS) { const col = ZONE[a.kind]; if (!col) continue; l.beginPath(); poly(l, a.ring, lx, lz); l.fillStyle = col; l.globalAlpha = 0.8; l.fill(); }
  l.globalAlpha = 1;
  // greener where the city is open (bungalow compounds, campuses), barer where it is packed
  const DC = 70, dens = new Map();
  for (const b of B) { const k = Math.floor(b.cx / DC) * 4096 + Math.floor(b.cz / DC); dens.set(k, (dens.get(k) || 0) + b.area); }
  for (let x = EXT[0]; x < EXT[2]; x += DC) for (let z = EXT[1]; z < EXT[3]; z += DC) {
    const cover = (dens.get(Math.floor(x / DC) * 4096 + Math.floor(z / DC)) || 0) / (DC * DC);
    const g = l.createRadialGradient(lx(x + DC / 2), lz(z + DC / 2), 0, lx(x + DC / 2), lz(z + DC / 2), DC * 1.3 / gw * Lr);
    if (cover < 0.22) { const a = (0.22 - cover) / 0.22 * 0.42; g.addColorStop(0, 'rgba(112,128,76,' + a.toFixed(3) + ')'); g.addColorStop(1, 'rgba(112,128,76,0)'); }
    else { const a = Math.min(0.3, (cover - 0.22) * 0.6); g.addColorStop(0, 'rgba(150,142,132,' + a.toFixed(3) + ')'); g.addColorStop(1, 'rgba(150,142,132,0)'); }
    l.fillStyle = g; l.fillRect(lx(x - DC), lz(z - DC), DC * 3 / gw * Lr, DC * 3 / gh * Lr);
  }
  const rnd = rng(77);
  for (let i = 0; i < 1100; i++) {
    const x = rnd() * Lr, z = rnd() * Lr, r = 4 + rnd() * 22, g = l.createRadialGradient(x, z, 0, x, z, r), d = rnd() < 0.5;
    g.addColorStop(0, d ? 'rgba(90,80,60,0.10)' : 'rgba(225,215,190,0.10)'); g.addColorStop(1, 'rgba(0,0,0,0)'); l.fillStyle = g; l.fillRect(x - r, z - r, r * 2, r * 2);
  }
  c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high'; c.drawImage(lo, 0, 0, S, S);
  // --- crisp layer
  const X = x => (x - gx0) / gw * S, Z = z => (z - gz0) / gh * S, k = S / gw;
  c.lineCap = 'round'; c.lineJoin = 'round';
  c.strokeStyle = 'rgba(200,190,168,0.42)';
  for (const r of ROADS) { if (r.path) continue; c.beginPath(); const p = r.pts; c.moveTo(X(p[0]), Z(p[1])); for (let i = 2; i < p.length; i += 2) c.lineTo(X(p[i]), Z(p[i + 1])); c.lineWidth = (r.hw * 2 + 5) * k; c.stroke(); }
  // contact shading: every footprint casts a soft dark skirt on the ground
  {
    const H = S / 2, ao = document.createElement('canvas'); ao.width = ao.height = H; const a = ao.getContext('2d'), kh = H / gw;
    const hx = x => (x - gx0) / gw * H, hz = z => (z - gz0) / gh * H;
    a.lineJoin = 'round'; a.strokeStyle = '#150f08'; a.fillStyle = '#150f08';
    for (const [w, al] of [[13, 0.10], [7.5, 0.12], [3.5, 0.15]]) {
      a.clearRect(0, 0, H, H); a.lineWidth = Math.max(1.2, w * kh);
      for (let i = 0; i < B.length; i += 120) { a.beginPath(); for (let j = i; j < Math.min(B.length, i + 120); j++) poly(a, B[j].ring, hx, hz); a.stroke(); a.fill(); }
      c.globalAlpha = al; c.drawImage(ao, 0, 0, S, S);
    }
    c.globalAlpha = 1;
  }
  // leaf litter and deep shade under every crown
  if (trees && trees.length) {
    const sp = document.createElement('canvas'); sp.width = sp.height = 64; const sg = sp.getContext('2d');
    const gr = sg.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(34,42,22,0.36)'); gr.addColorStop(0.55, 'rgba(34,42,22,0.22)'); gr.addColorStop(1, 'rgba(34,42,22,0)');
    sg.fillStyle = gr; sg.fillRect(0, 0, 64, 64);
    for (const t of trees) { const r = Math.max(1.5, t[2] * 1.35 * k); c.drawImage(sp, X(t[0]) - r, Z(t[1]) - r, r * 2, r * 2); }
  }
  const t = new THREE.CanvasTexture(cv); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = Math.min(8, ctx.renderer.capabilities.getMaxAnisotropy()); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return { t, org: new THREE.Vector2(gx0, gz0), size: new THREE.Vector2(gw, gh) };
}

export function buildGround(trees) {
  const mac = macroTexture(trees);
  const gm = patch(new THREE.MeshLambertMaterial({ color: 0xffffff }), {
    uniforms: { uMacro: { value: mac.t }, uMOrg: { value: mac.org }, uMSize: { value: mac.size }, uFarCol: { value: new THREE.Color(0x9c9a7e) } },
    fPars: `uniform sampler2D uMacro;uniform vec2 uMOrg,uMSize;uniform vec3 uFarCol;
float gFarLit=0.0,gIns=1.0;
float fbox(vec2 p,vec2 lo,vec2 hi,float w){vec2 a=smoothstep(lo-w,lo+w,p)*(1.0-smoothstep(hi-w,hi+w,p));return a.x*a.y;}
// beyond the mapped streets the city carries on as painted roofs, lanes and groves
vec3 farCity(vec2 p){
 float dens=smoothstep(0.30,0.62,fbm3(p*0.00042+3.1));
 float grn=smoothstep(0.56,0.80,vn(p*0.0017+11.0));
 vec3 earth=uFarCol*(0.84+0.32*vn(p*0.0045));
 vec3 veg=vec3(0.105,0.16,0.065)*(0.75+0.5*vn(p*0.013));
 vec3 c=mix(earth,veg,max(grn*0.85,(1.0-dens)*0.5*smoothstep(0.35,0.65,vn(p*0.006+5.0))));
 bool rt=vn(p*0.0006+40.0)>0.5;mat2 R=mat2(0.80,-0.60,0.60,0.80);
 vec2 q=(rt?R*p:p)/21.0;vec2 sdr=rt?R*uSunDir.xz:uSunDir.xz;
 float fw=max(fwidth(q.x),fwidth(q.y));
 float vis=clamp(1.15-fw*1.6,0.0,1.0),avg=dens*0.36*(1.0-grn);
 c*=0.80+0.40*vn(p*0.021+2.0);c=mix(c,veg*0.8,smoothstep(0.56,0.74,vn(p*0.034+7.0))*0.55);
 vec3 flat_=mix(c,vec3(0.36,0.345,0.315),avg);
 if(vis<=0.0){gFarLit=avg*0.022;return flat_;}
 vec2 ci=floor(q),cf=fract(q);float r1=h21(ci),r2=h21(ci+19.7);
 vec2 lo=vec2(0.08+0.22*r2,0.08+0.22*fract(r2*7.3)),hi=vec2(0.94-0.22*fract(r1*5.1),0.94-0.22*fract(r1*9.7));
 float has=step(1.0-dens*0.9,r1)*(1.0-grn),inb=fbox(cf,lo,hi,fw);
 vec2 so=clamp(sdr/max(uSunDir.y,0.25)*0.30,-0.3,0.3);
 float shd=fbox(cf+so,lo,hi,fw)*(1.0-inb);
 vec3 roof=mix(vec3(0.25,0.24,0.22),vec3(0.56,0.53,0.48),fract(r1*13.7));
 vec2 sq=abs(fract(q/6.0)-0.5);float st=1.0-smoothstep(0.022,0.026+fw/6.0,min(sq.x,sq.y));
 vec3 cn=mix(c,vec3(0.085,0.085,0.09),st*dens*0.85);
 cn*=1.0-0.45*shd*has;
 cn=mix(cn,roof,has*inb);
 float dot_=smoothstep(0.16,0.05,length(cf-vec2(0.3+0.4*r2,0.3+0.4*fract(r1*3.7))))*step(0.45,fract(r1*31.7))*has;
 gFarLit=mix(avg*0.022,dot_*0.5,vis);
 return mix(flat_,cn,vis);
}`,
    fEmis: 'totalEmissiveRadiance+=vec3(1.0,0.70,0.40)*gFarLit*(1.0-gIns)*uLamp*1.6;',
    fColor: `{vec2 muv=(vWPos.xz-uMOrg)/uMSize;vec3 mc=texture2D(uMacro,clamp(muv,0.0,1.0)).rgb;
 float ins=smoothstep(0.0,0.07,min(min(muv.x,1.0-muv.x),min(muv.y,1.0-muv.y)));
 gIns=ins;vec3 farc=ins<0.999?farCity(vWPos.xz):mc;
 vec3 g=mix(farc,mc,ins);float d=length(vWPos-cameraPosition);
 float nk=1.0-smoothstep(50.0,420.0,d);
 float patchy=vn(vWPos.xz*0.035)*0.6+vn(vWPos.xz*0.11)*0.4;
 g=mix(g,g*vec3(0.86,0.98,0.74),smoothstep(0.50,0.72,patchy)*0.45*ins);
 g=mix(g,g*vec3(1.10,1.03,0.90),smoothstep(0.56,0.30,patchy)*0.35);
 g*=1.0+(vn(vWPos.xz*0.9)-0.5)*0.26*nk+(vn(vWPos.xz*3.7)-0.5)*0.16*(1.0-smoothstep(15.0,120.0,d));
 diffuseColor.rgb=g;}`,
  });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(70000, 70000).rotateX(-Math.PI / 2), gm);
  ground.receiveShadow = true; ground.matrixAutoUpdate = false; ground.renderOrder = -10; ctx.scene.add(ground);

  // ---- green areas
  const pos = [], col = [], idx = [], wpos = [], widx = [], c = new THREE.Color();
  const addPoly = (ring, holes, y, P, I, color) => {
    let flat = ring; const hi = [];
    if (holes.length) { flat = Array.from(ring); for (const h of holes) { hi.push(flat.length / 2); for (const v of h) flat.push(v); } }
    const tr = Earcut.triangulate(flat, hi, 2), base = P.length / 3; if (!tr.length) return;
    for (let i = 0; i < flat.length; i += 2) { P.push(flat[i], y, flat[i + 1]); if (color) col.push(color.r, color.g, color.b); }
    const a = tr[0], b = tr[1], d = tr[2];
    const up = (flat[b * 2 + 1] - flat[a * 2 + 1]) * (flat[d * 2] - flat[a * 2]) - (flat[b * 2] - flat[a * 2]) * (flat[d * 2 + 1] - flat[a * 2 + 1]) > 0;
    for (let i = 0; i < tr.length; i += 3) I.push(base + tr[i], base + tr[i + (up ? 1 : 2)], base + tr[i + (up ? 2 : 1)]);
  };
  for (const a of AREAS) {
    if (a.kind === 'water') { addPoly(a.ring, a.holes, 0.06, wpos, widx, null); continue; }
    const g = GREEN[a.kind]; if (g == null) continue;
    addPoly(a.ring, a.holes, a.kind === 'pitch' || a.kind === 'court' ? 0.05 : 0.035, pos, idx, c.setHex(g));
  }
  // sand flats and water of the big rivers on the horizon, and the city's drains
  const riv = { pos: [], att: [], idx: [] }, sand = { pos: [], att: [], idx: [] }, drain = { pos: [], att: [], idx: [] };
  for (const r of MAP.riv) {
    const p = dec(r[1]), w = r[0];
    if (w > 100) { ribbon(sand, p, w * 1.25, 0.02, 0, null); ribbon(riv, p, w / 2, 0.05, 0, null); }
    else ribbon(drain, p, w / 2, 0.045, 0, null);          // city drains: dark and still
  }
  { const base = pos.length / 3; c.setHex(0xd6caa6); for (let i = 0; i < sand.pos.length; i += 3) { pos.push(sand.pos[i], sand.pos[i + 1], sand.pos[i + 2]); col.push(c.r, c.g, c.b); } for (const i of sand.idx) idx.push(base + i); }
  { const base = pos.length / 3; c.setHex(0x3f4a40); for (let i = 0; i < drain.pos.length; i += 3) { pos.push(drain.pos[i], drain.pos[i + 1], drain.pos[i + 2]); col.push(c.r, c.g, c.b); } for (const i of drain.idx) idx.push(base + i); }
  { const base = wpos.length / 3; for (const v of riv.pos) wpos.push(v); for (const i of riv.idx) widx.push(base + i); }
  for (const r of MAP.rivp) addPoly(dec(r), [], 0.05, wpos, widx, null);

  const mk = (P, I, C, mat) => {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    if (C) g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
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
  mk(pos, idx, col, areaMat).renderOrder = -8;
  const waterMat = patch(new THREE.MeshLambertMaterial({ color: 0x35585a, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), {
    reveal: 'uRMinor',
    fLit: `{vec3 vdir=normalize(vWPos-cameraPosition);vec2 wp=vWPos.xz;float t=uTime*0.6;
 float wa=clamp(1.25-max(fwidth(wp.x),fwidth(wp.y))*0.9,0.0,1.0);
 float n1=vn(wp*0.35+vec2(t,t*0.6)),n2=vn(wp*0.9-vec2(t*0.8,t*0.3)),n3=vn(wp*0.02+vec2(t*0.05,0.0));
 vec3 wn=normalize(vec3((n1-0.5)*0.22*wa+(n3-0.5)*0.05,1.0,(n2-0.5)*0.22*wa+(n3-0.5)*0.06));
 vec3 rv=reflect(vdir,wn);rv.y=abs(rv.y);
 float fres=0.03+0.97*pow(1.0-max(dot(-vdir,wn),0.0),5.0);
 float sd=max(dot(rv,uSunDir),0.0);
 vec3 spec=uSunCol*(pow(sd,220.0)*1.2+pow(sd,24.0)*0.03);
 outgoingLight=mix(outgoingLight,atmSky(rv),clamp(fres*1.1+0.10,0.0,1.0))+spec;}`,
  });
  mk(wpos, widx, null, waterMat).renderOrder = -7;
}
/** is this point in water or on a sports surface? (no trees there) */
export function areaAt(x, z, kinds) {
  for (const a of AREAS) { if (!kinds.includes(a.kind)) continue; const b = a.bb; if (x < b[0] || x > b[2] || z < b[1] || z > b[3]) continue; if (pipA(x, z, a.ring)) return a; }
  return null;
}
export function pipA(x, z, r) {
  let c = false; const n = r.length;
  for (let i = 0, j = n - 2; i < n; j = i, i += 2) { const az = r[i + 1], bz = r[j + 1]; if ((az > z) !== (bz > z) && x < (r[j] - r[i]) * (z - az) / (bz - az) + r[i]) c = !c; }
  return c;
}
