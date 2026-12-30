// Buildings: 20k OpenStreetMap footprints extruded into tiled meshes with a procedural facade
// (plaster, windows, shopfronts, signboards). Many small houses carry the hipped, clay-tiled roof of the Malabar coast,
// the others a flat terrace with parapet, stair room and water tank.
import { THREE, MAP, U, ctx, dec, hash1, clamp, TIER, pip, EXT, nameOf } from './core.js';
import { Earcut } from 'three/src/extras/Earcut.js';
import { patch, patchDepth } from './atmo.js';
import { mainGrid } from './geo.js';

export const DUR = 1.4, WAVE = 10;
const PLINTH = 0.45, FH = 3.15, PAR = 0.9, TS = 480;
export const B = [];                 // one record per building
export const tiles = [];
export let sortedDelays = [], TOT = 0;
export const winCand = { pos: null, col: null, rnd: null, del: null, n: 0 };
const GC = 32, bgrid = new Map(), GK = (cx, cz) => (cx + 2048) * 8192 + (cz + 2048);

// ---- palettes (sRGB bytes)
const hex = a => a.map(h => [(h >> 16) & 255, (h >> 8) & 255, h & 255]);
const PAL = {
  home: hex([0xf0ece0, 0xf2efe8, 0xece4cf, 0xf0e6c4, 0xead9a0, 0xe9c9a4, 0xe6c4b8, 0xd9e0e2, 0xcfe0d2, 0xbfd8cc, 0xc3d2dc, 0xd2d0ca, 0xc4beb0, 0xe0b27a, 0xe2a88c, 0xf0ede4, 0xdcd3c0, 0xe3d2b4, 0xe6dfcf, 0xefe6d2, 0xe2d6bd, 0xb8d0dc, 0xdccfe0, 0xf4f1ea]),
  shop: hex([0xd9d9d6, 0xebebe8, 0xd8cdb8, 0xcdb48e, 0xc2c9cf, 0xe4dccb, 0xb9a68a, 0xd0d4d8]),
  tower: hex([0xaebfcd, 0xc4ccd2, 0x9fb2c2, 0xd6d6d2, 0xb7c3bd]),
  inst: hex([0xece6d6, 0xe0d5bd, 0xd9b56d, 0xdcc49a, 0xe6dccb, 0xd2b08a]),
  brick: hex([0xb5714f, 0xbd7c5a, 0xa8694c, 0xc08a68]),                       // laterite blocks
  roof: hex([0xa9a7a1, 0x8a8882, 0x77746f, 0xbdbab1, 0x9b968c, 0xd9d6cc, 0x86827b, 0xb4a999]),
  tile: hex([0xa4553c, 0x94492f, 0xb0644a, 0x8a4434, 0x7c4336, 0x9c5a44, 0x704238, 0xb46d52, 0x8f4e3c]),
  sheet: hex([0x4f7fae, 0x5f8f80, 0xa4483a, 0x9aa4a8, 0x8f9aa0]),
  tank: hex([0x16171a, 0x16171a, 0x16171a, 0x2a4e86, 0xe6e6e2, 0x1b1c20]),
};
const pick = (pal, r) => pal[Math.min(pal.length - 1, Math.floor(r * pal.length))];

function prepare() {
  const raw = MAP.b, N = raw.length;
  // 1. decode
  for (let i = 0; i < N; i++) {
    const b = raw[i], ring = dec(b[3]), n = ring.length / 2, holes = [];
    for (let k = 4; k < b.length; k++) holes.push(dec(b[k]));
    let a2 = 0, cx = 0, cz = 0, x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
    for (let k = 0; k < n; k++) {
      const x = ring[k * 2], z = ring[k * 2 + 1], j = (k + 1) % n;
      a2 += x * ring[j * 2 + 1] - ring[j * 2] * z; cx += x; cz += z;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z;
    }
    B.push({ ring, holes, lv: b[0], ty: b[1], nm: b[2], cx: cx / n, cz: cz / n, area: Math.abs(a2) / 2, sgn: a2 > 0 ? 1 : -1, bb: [x0, z0, x1, z1], seed: hash1(i * 7 + 3), h: 0, nf: 1, par: PAR });
  }
  // 2. how built-up is the neighbourhood? (sets storey counts and how weathered things look)
  const DC = 45, dens = new Map(), DK = (x, z) => Math.floor(x / DC) * 4096 + Math.floor(z / DC);
  for (const b of B) { const k = DK(b.cx, b.cz); dens.set(k, (dens.get(k) || 0) + 1); }
  const densAt = (x, z) => { let s = 0; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) s += dens.get(DK(x + i * DC, z + j * DC)) || 0; return s; };
  // 3. a grid for "which building is here?", then what the map knows about places of worship (1 hindu, 2 muslim, 3 christian)
  for (let i = 0; i < N; i++) {
    const b = B[i], gx0 = Math.floor(b.bb[0] / GC), gx1 = Math.floor(b.bb[2] / GC), gz0 = Math.floor(b.bb[1] / GC), gz1 = Math.floor(b.bb[3] / GC);
    for (let gx = gx0; gx <= gx1; gx++) for (let gz = gz0; gz <= gz1; gz++) { const k = GK(gx, gz); let a = bgrid.get(k); if (!a) bgrid.set(k, a = []); a.push(i); }
  }
  for (const p of MAP.p) if (MAP.pc[p[0]] === 'worship') { const i = buildingAt(p[2], p[3]); if (i >= 0 && B[i].ty === 7) B[i].faith = p[5]; }
  // 4. heights and roofs
  for (let i = 0; i < N; i++) {
    const b = B[i], r = hash1(i * 13 + 1), r2 = hash1(i * 29 + 5), d = densAt(b.cx, b.cz); let nf;
    b.dens = d;
    if (b.lv > 0) nf = b.lv;
    else switch (b.ty) {
      case 1: nf = 2 + Math.floor(r * r * 4.2) + (b.area > 900 ? 1 : 0); break;
      case 2: nf = 4 + Math.floor(r * 4); break;
      case 3: nf = 3 + Math.floor(r * 4); break;
      case 4: nf = 2 + Math.floor(r * 2); break;
      case 5: nf = 3 + Math.floor(r * 3); break;
      case 6: nf = 2 + Math.floor(r * 2); break;
      case 7: nf = b.area > 330 ? 3 : 2; break;
      case 8: nf = 2; break;
      case 9: nf = 1; break;
      case 10: nf = 2 + Math.floor(r * 4); break;
      default:
        // one or two floors almost everywhere, more in the bazaar streets and along the main roads
        if (b.area < 22) nf = 1;
        else if (d >= 34) nf = 1 + (r < 0.34 ? 0 : r < 0.88 ? 1 : 2);
        else if (d >= 14) nf = 1 + (r < 0.48 ? 0 : r < 0.96 ? 1 : 2);
        else nf = (r < 0.55 ? 1 : 2) + (b.area > 650 && r2 > 0.6 ? 1 : 0);
    }
    b.shop = (b.ty === 1 || b.ty === 3) || (b.ty === 0 && b.area < 1400 && mainGrid.dist(b.cx, b.cz) < 20 && r2 < (d >= 30 ? 0.82 : d >= 18 ? 0.55 : 0.28));      // rows of shops in town, now and then one farther out
    if (b.shop && !b.lv && b.area > 60 && nf < 3 && r > 0.35) nf++;
    b.grand = b.ty === 7 && GRAND.test(nameOf(b.nm));
    b.own = b.ty === 7 && (b.faith === 3 || /church|cathedral|odathil/i.test(nameOf(b.nm)));  // their roofs are made in landmarks.js
    // a tiled hipped roof needs a four-cornered outline that is close to a rectangle
    const share = b.ty === 0 ? (nf > 2 ? 0 : b.shop ? 0.30 : d >= 34 ? 0.50 : 0.56) : b.ty === 7 ? (b.own || (b.faith === 2 && !b.grand) ? 0 : 1) : b.ty === 4 ? 0.6 : b.ty === 6 ? 0.35 : 0;
    b.hip = hash1(i * 37 + 23) < share && nf <= 3 && b.area >= 20 && b.area < 900 ? hipRoof(b) : null;
    b.nf = nf; b.par = b.hip || b.own || b.ty === 9 || b.area < 14 ? 0 : PAR;
    b.h = PLINTH + nf * FH + b.par;
    if (b.ty === 9) b.h = 4.2;
    if (b.hip) b.top = b.h + b.hip.rise;
  }
  // 5. construction animation: a wave from the centre outward, low buildings first, towers last
  const order = B.map((b, i) => i).sort((a, b) => Math.hypot(B[a].cx, B[a].cz) - Math.hypot(B[b].cx, B[b].cz));
  const rr = new Float32Array(N); order.forEach((i, k) => { rr[i] = k / Math.max(1, N - 1); });
  let hmin = 1e9, hmax = 0; for (const b of B) { hmin = Math.min(hmin, b.h); hmax = Math.max(hmax, b.h); }
  let smax = 0; const sc = B.map((b, i) => { const s = 0.5 * rr[i] + 0.5 * (b.h - hmin) / Math.max(1, hmax - hmin); if (s > smax) smax = s; return s; });
  B.forEach((b, i) => { b.delay = sc[i] / smax * (WAVE - DUR); });
  sortedDelays = B.map(b => b.delay).sort((a, b) => a - b); TOT = N;
}

// the places of worship that are lit up at night
const GRAND = /cathedral|rosary|thiruvangad|odathil|jagannath/i;
const EAVE = 0.55, PITCH = 0.52;             // how far the roof reaches past the walls; rise per metre
/** corners and ridge of a hipped roof over a four-cornered outline, or null when it is not rectangular enough */
function hipRoof(b) {
  const r = b.ring; if (r.length !== 8 || b.holes.length) return null;
  const e = []; for (let k = 0; k < 4; k++) { const j = (k + 1) % 4, dx = r[j * 2] - r[k * 2], dz = r[j * 2 + 1] - r[k * 2 + 1], l = Math.hypot(dx, dz); if (l < 3) return null; e.push([dx / l, dz / l, l]); }
  for (let k = 0; k < 4; k++) { const q = e[(k + 1) % 4]; if (Math.abs(e[k][0] * q[0] + e[k][1] * q[1]) > 0.17) return null; }
  const s = e[0][2] + e[2][2] >= e[1][2] + e[3][2] ? 0 : 1, long = (e[s][2] + e[s + 2][2]) / 2, short = (e[(s + 1) % 4][2] + e[(s + 3) % 4][2]) / 2, u = e[s], c = [];
  if (short > 17 || long > short * 9) return null;
  const px = -u[1], pz = u[0];                // across the ridge
  for (let k = 0; k < 4; k++) { const x = r[((s + k) % 4) * 2], z = r[((s + k) % 4) * 2 + 1], a = (x - b.cx) * u[0] + (z - b.cz) * u[1] > 0 ? EAVE : -EAVE, q = (x - b.cx) * px + (z - b.cz) * pz > 0 ? EAVE : -EAVE; c.push([x + u[0] * a + px * q, z + u[1] * a + pz * q]); }
  const half = Math.max(0, (long - short * 0.92) / 2);
  return { c, r0: [b.cx - u[0] * half, b.cz - u[1] * half], r1: [b.cx + u[0] * half, b.cz + u[1] * half], rise: short / 2 * PITCH, drop: EAVE * PITCH };
}

export function buildingAt(x, z) {
  const a = bgrid.get(GK(Math.floor(x / GC), Math.floor(z / GC))); if (!a) return -1;
  for (const i of a) { const b = B[i]; if (x < b.bb[0] || x > b.bb[2] || z < b.bb[1] || z > b.bb[3]) continue; if (pip(x, z, b.ring) && !b.holes.some(h => pip(x, z, h))) return i; }
  return -1;
}
export function roofAt(x, z) { const i = buildingAt(x, z); return i < 0 ? 0 : B[i].top || B[i].h; }
/** nearest building within r metres (used when importing listings by coordinates) */
export function nearestBuilding(x, z, r) {
  let best = -1, bd = r; const g = Math.ceil(r / GC), cx = Math.floor(x / GC), cz = Math.floor(z / GC);
  for (let i = -g; i <= g; i++) for (let j = -g; j <= g; j++) { const a = bgrid.get(GK(cx + i, cz + j)); if (!a) continue; for (const k of a) { const d = Math.hypot(B[k].cx - x, B[k].cz - z); if (d < bd) { bd = d; best = k; } } }
  return best;
}
function insidePoint(b, hw, hd, ux, uz) {
  // find a spot on the roof where a (2hw x 2hd) box aligned to (ux,uz) fits
  const tryAt = (x, z) => {
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const px = x + ux * hw * sx - uz * hd * sz, pz = z + uz * hw * sx + ux * hd * sz;
      if (!pip(px, pz, b.ring) || b.holes.some(h => pip(px, pz, h))) return false;
    }
    return true;
  };
  if (tryAt(b.cx, b.cz)) return [b.cx, b.cz];
  const n = b.ring.length / 2;
  for (let k = 0; k < Math.min(n, 6); k++) {
    const j = Math.floor(k * n / Math.min(n, 6)), x = b.cx + (b.ring[j * 2] - b.cx) * 0.45, z = b.cz + (b.ring[j * 2 + 1] - b.cz) * 0.45;
    if (tryAt(x, z)) return [x, z];
  }
  return null;
}

const VERT_PARS = `attribute vec4 aCol;attribute vec4 aFac;attribute vec2 aAnim;
varying vec4 vCol;varying vec4 vFac;varying float vHot;varying vec3 vNrm;varying float vY;`;
const VERT_MAIN = `vCol=aCol;vFac=vec4(aFac.xyz*0.1,aFac.w);vHot=aAnim.y;vNrm=normal;vY=position.y;
{float bk=clamp((uBuildT-aAnim.x*0.001)/uBuildDur,0.0,1.0);float be=1.0-pow(1.0-bk,4.0);
transformed.y=(bk<=0.0)?-6.0:transformed.y*be-6.0*(1.0-be);}`;
const DEPTH_PARS = `attribute vec2 aAnim;`;
const DEPTH_MAIN = `{float bk=clamp((uBuildT-aAnim.x*0.001)/uBuildDur,0.0,1.0);float be=1.0-pow(1.0-bk,4.0);
transformed.y=(bk<=0.0)?-6.0:transformed.y*be-6.0*(1.0-be);}`;

const FRAG_PARS = `varying vec4 vCol;varying vec4 vFac;varying float vHot;varying vec3 vNrm;varying float vY;
uniform vec3 uHotCol;
float box2(vec2 p,vec2 lo,vec2 hi,vec2 aa){vec2 a=smoothstep(lo-aa,lo+aa,p)*(1.0-smoothstep(hi-aa,hi+aa,p));return a.x*a.y;}
vec3 signCol(float r){return r<0.2?vec3(0.55,0.03,0.02):r<0.4?vec3(0.02,0.08,0.38):r<0.55?vec3(0.75,0.42,0.02):r<0.7?vec3(0.02,0.25,0.08):r<0.85?vec3(0.8,0.8,0.74):vec3(0.8,0.2,0.02);}
vec3 lampCol(float r){return r<0.42?vec3(1.0,0.60,0.28):r<0.72?vec3(1.0,0.80,0.55):vec3(0.78,0.90,1.0);}`;

const FRAG_COLOR = `
float seed=vCol.a;vec3 base=pow(vCol.rgb,vec3(2.2));float style=floor(vFac.w+0.5);
float bRough=0.92,bGlass=0.0,bMetal=0.0;vec3 bEmis=vec3(0.0);vec3 col=base;
float cdist=length(vWPos-cameraPosition);
if(vNrm.y>0.5){
 vec2 p=vWPos.xz;float nearK=1.0-smoothstep(90.0,520.0,cdist);
 col*=0.80+0.30*vn(p*0.22+seed*91.0);
 col*=0.93+0.14*vn(p*1.9+seed*13.0)*nearK;
 col*=1.0-0.24*smoothstep(0.60,0.9,vn(p*0.09+seed*7.0));
 if(style>3.5&&style<4.5){float rib=0.5+0.5*sin(dot(p,vec2(0.92,0.39))*12.566);col*=0.9+0.14*rib*(1.0-smoothstep(25.0,160.0,cdist));bRough=0.42;bMetal=0.55;}
 else if(style>1.5&&style<2.5){           // clay tiles in courses down the slope, weathered and mossy with age
  vec2 dn=length(vNrm.xz)>0.1?normalize(vNrm.xz):vec2(0.92,0.39),tc=vec2(dot(p,vec2(-dn.y,dn.x))/0.24,dot(p,dn)/0.30);
  float nt=1.0-smoothstep(16.0,130.0,cdist),old=fract(seed*17.3);
  col*=mix(1.0,(0.70+0.34*smoothstep(0.0,0.4,fract(tc.y)))*(0.86+0.18*cos(tc.x*6.2832)),nt);
  col*=1.0+(h21(floor(tc)+seed*31.0)-0.5)*0.34*nt;
  col=mix(col,vec3(0.050,0.047,0.034),smoothstep(0.42,0.85,vn(p*0.42+seed*40.0))*0.65*old);
  col=mix(col,col*vec3(1.18,1.05,0.95),smoothstep(0.55,0.8,vn(p*0.8+seed*70.0))*0.5);}
}else if(style<80.0){
 float ty=mod(style,16.0),shop=step(16.0,mod(style,32.0)),brick=step(32.0,mod(style,64.0)),flood=step(64.0,style);
 float u=vFac.x,L=vFac.y,H=vFac.z,y=vY;
 float h1=fract(seed*7.13+0.31),h2=fract(seed*13.71+0.73),h3=fract(seed*29.37+0.17);
 float par=(ty>8.5&&ty<9.5)?0.0:${PAR.toFixed(2)};
 float nf=max(1.0,floor((H-par-${PLINTH.toFixed(2)})/${FH.toFixed(2)}+0.5));
 float fh=(H-par-${PLINTH.toFixed(2)})/nf;
 float bw=mix(2.8,3.8,h1);float nb=floor(L/bw+0.5);
 float yf=(y-${PLINTH.toFixed(2)})/fh,fi=floor(yf),cv=fract(yf);
 float inFl=step(${PLINTH.toFixed(2)},y)*step(y,H-par);
 float aaU=fwidth(u),aaY=fwidth(y);
 float detail=1.0-smoothstep(0.30,1.0,max(aaU,aaY));
 // plaster weathering
 col*=0.88+0.16*vn(vec2(u*0.35+seed*53.0,y*0.35));
 col*=1.0-0.13*vn(vec2(u*2.4+seed*17.0,y*0.12))*smoothstep(H*0.15,H,y)*(0.4+h3)*smoothstep(0.40,0.75,vn(vec2(u*0.31+seed*5.0,3.7)));
 col=mix(col,col*vec3(0.60,0.56,0.50),(1.0-smoothstep(0.0,1.7,y))*0.5);
 col*=1.0-0.18*(1.0-smoothstep(0.0,0.5,y));
 col*=1.0-0.14*smoothstep(H-0.34,H-0.16,y)*(1.0-smoothstep(H-0.16,H-0.10,y));
 if(brick>0.5){                            // walls of bare laterite blocks
  vec2 bp=vec2(u/0.46,y/0.21);bp.x+=0.5*mod(floor(bp.y),2.0);vec2 bf=fract(bp);
  float nearB=1.0-smoothstep(18.0,100.0,cdist);
  float mortar=1.0-step(0.07,bf.x)*step(0.12,bf.y);
  col*=mix(1.0,0.82+0.36*h21(floor(bp)+seed*9.0),nearB);
  col=mix(col,vec3(0.40,0.37,0.32),mortar*0.35*nearB);
 }
 if(nb>0.5&&inFl>0.5&&ty<8.5&&L>2.3){
  float cell=L/nb,cu0=u/cell,bi=floor(cu0),cu=fract(cu0);
  vec2 wid=vec2(bi+seed*61.0+L*3.7,fi+seed*17.0);
  float wr=h21(wid),wr2=h21(wid+19.7),colr=h21(vec2(bi+L*1.3,seed*31.0));
  vec2 aa=vec2(aaU/cell,aaY/fh)*0.8+0.0005;
  float ww=0.24,v0=0.30,v1=0.74;float isShopFloor=0.0,door=0.0,curtainWall=0.0;
  if(ty>0.5&&ty<1.5||ty>2.5&&ty<3.5||ty>4.5&&ty<6.5){ww=0.40;v0=0.27;v1=0.78;if(nf>4.5){ww=0.47;v0=0.08;v1=0.92;curtainWall=1.0;}}
  else if(ty>3.5&&ty<4.5){ww=0.31;v0=0.30;v1=0.76;}
  else if(ty>6.5){ww=0.11;}
  else if(colr<0.26&&fi>0.5){ww=0.36;v0=0.36;v1=0.76;}
  if(fi<0.5){
   if(shop>0.5){isShopFloor=1.0;ww=0.44;v0=0.0;v1=0.72;}
   else if(colr>0.74&&ty<0.5){door=1.0;ww=0.17;v0=0.0;v1=0.68;}
  }
  float inWin;
  if(ty>6.5){float tv=(y-${(PLINTH + 1.6).toFixed(2)})/max(H-par-${(PLINTH + 3.4).toFixed(2)},1.0);inWin=box2(vec2(cu,tv),vec2(0.5-ww,0.0),vec2(0.5+ww,1.0),vec2(aa.x,0.02))*step(8.0,H);v0=0.0;v1=1.0;cv=tv;}
  else inWin=box2(vec2(cu,cv),vec2(0.5-ww,v0),vec2(0.5+ww,v1),aa);
  float cover=2.0*ww*(v1-v0);
  float lv=(cv-v0)/(v1-v0),lu=(cu-(0.5-ww))/(2.0*ww);
  // what is behind the glass
  vec3 gl=vec3(0.030,0.042,0.055);float glassK=1.0;
  if(isShopFloor>0.5){
   float shut=step(0.80,wr);
   vec3 goods=0.05+0.20*vec3(vn(vec2(lu*7.0+bi*7.0,lv*5.0)),vn(vec2(lu*6.0+bi*3.0+9.1,lv*6.0)),vn(vec2(lu*8.0+3.3,lv*4.0+bi)));
   vec3 shutter=vec3(0.30,0.31,0.32)*(0.85+0.15*sin(y*42.0));
   gl=mix(goods,shutter,shut);glassK=0.25*(1.0-shut);
  }else if(door>0.5){gl=mix(vec3(0.10,0.05,0.025),vec3(0.03,0.07,0.10),step(0.5,wr2))*(0.8+0.2*step(0.5,fract(lu*2.0)));glassK=0.0;}
  else{
   float cur=step(0.48,wr2)*step(lv,0.35+0.6*wr);
   gl=mix(gl,mix(vec3(0.42,0.38,0.30),vec3(0.30,0.36,0.40),step(0.75,wr))*0.55,cur*0.8);
   float mull=curtainWall>0.5?max(step(0.96,fract(lu*3.0)),step(0.93,fract(lv*2.0))):max(step(abs(lu-0.5),0.035),0.0)+step(abs(lv-0.55),0.03)*step(ww,0.3);
   gl=mix(gl,base*0.55,clamp(mull,0.0,1.0)*0.8*detail);
   gl*=0.72+0.28*smoothstep(1.0,0.72,lv);
   if(curtainWall>0.5)gl=mix(gl,vec3(0.05,0.10,0.14),0.5);
  }
  // lights after dark
  float litFrac=isShopFloor>0.5?0.82:(ty>0.5&&ty<1.5||ty>5.5)?0.30:ty>6.5?0.5:0.52;
  float litK=mix(litFrac,step(wr,litFrac),detail)*uLamp*(1.0-door);
  vec3 lc=isShopFloor>0.5?mix(vec3(0.86,0.93,1.0),vec3(1.0,0.84,0.62),step(0.6,wr2)):lampCol(wr2);
  float inner=0.62+0.38*vn(vec2(lu*3.0+bi*5.0,lv*2.5+fi*3.0));
  vec3 em=lc*(isShopFloor>0.5?1.7:1.15)*inner*litK;
  float wm=mix(cover,inWin,detail);
  col=mix(col,gl,wm*(detail*0.9+0.1)+wm*(1.0-detail)*0.45);
  bEmis+=em*wm;
  bGlass=wm*glassK*(0.35+0.65*detail);
  bRough=mix(bRough,0.10,bGlass);
  // sill, lintel shade and floor line
  float frame=box2(vec2(cu,cv),vec2(0.5-ww-0.03,v0-0.03),vec2(0.5+ww+0.03,v1+0.035),aa)-inWin;
  col=mix(col,col*(isShopFloor>0.5?0.55:1.16),clamp(frame,0.0,1.0)*detail*(1.0-step(6.5,ty)));
  col*=1.0-0.16*(1.0-smoothstep(0.0,0.045,cv))*detail;
  if(colr<0.26&&fi>0.5&&ty<0.5){float bal=box2(vec2(cu,cv),vec2(0.5-ww-0.06,0.04),vec2(0.5+ww+0.06,0.36),aa);col=mix(col,base*0.80,bal*detail*0.85);bGlass*=1.0-bal;bEmis*=1.0-bal*0.85;col*=1.0-0.3*box2(vec2(cu,cv),vec2(0.5-ww-0.08,0.0),vec2(0.5+ww+0.08,0.045),aa)*detail;}
  // signboard over a shopfront
  if(isShopFloor>0.5){
   float sb=box2(vec2(cu,cv),vec2(0.04,0.77),vec2(0.96,0.97),aa)*detail;
   float sr=h21(vec2(bi+seed*71.0,L));vec3 sc=signCol(sr);
   float txt=step(0.46,vn(vec2(cu*13.0+bi*3.0,0.5)))*box2(vec2(cu,cv),vec2(0.12,0.82),vec2(0.88,0.92),aa);
   sc=mix(sc,sr>0.7&&sr<0.85?vec3(0.5,0.03,0.03):vec3(0.92,0.9,0.84),txt);
   col=mix(col,sc,sb);bEmis+=sc*sb*step(0.42,wr2)*uLamp*1.5;bGlass*=1.0-sb;
  }
 }
 col*=mix(1.0,0.84,step(y,${PLINTH.toFixed(2)}));
 if(flood>0.5)bEmis+=col*vec3(1.0,0.80,0.54)*uLamp*0.42*smoothstep(40.0,3.0,vWPos.y);
}else{
 bRough=style<90.5?0.42:0.9;
 col*=0.9+0.14*vn(vWPos.xz*1.7+vWPos.y);
}
float hot=clamp(vHot,0.0,2.0);
if(hot>0.01){float pk=0.5+0.5*sin(uTime*2.6);col=mix(col,uHotCol,min(hot,1.0)*0.42+step(1.5,hot)*0.2);bEmis=bEmis*(1.0-0.4*min(hot,1.0))+uHotCol*min(hot,1.0)*(0.03+0.04*uLamp+step(1.5,hot)*(0.03+0.03*uLamp)*pk);}
diffuseColor.rgb=col;`;
const FRAG_ROUGH = `roughnessFactor=bRough;metalnessFactor=bMetal;`;
const FRAG_EMIS = `totalEmissiveRadiance+=bEmis;`;
const FRAG_LIT = `if(bGlass>0.002){vec3 vdir=normalize(vWPos-cameraPosition);vec3 nn=normalize(vNrm)*(gl_FrontFacing?1.0:-1.0);
 vec3 rv=reflect(vdir,nn);float fres=0.05+0.95*pow(1.0-max(dot(-vdir,nn),0.0),5.0);
 vec3 sr=atmSky(rv)*mix(0.22,1.0,smoothstep(-0.35,0.12,rv.y));
 outgoingLight+=sr*bGlass*(0.16+0.84*fres)*0.85;}`;

let material, depthMat;
const hotCol = { value: new THREE.Color(0xffb319) };

export function buildBuildings() {
  prepare();
  const N = B.length, T = new Map();
  const tx0 = EXT[0] - 200, tz0 = EXT[1] - 200;
  // ---- pass 1: per building counts, roof triangulation, rooftop furniture
  for (let i = 0; i < N; i++) {
    const b = B[i], n = b.ring.length / 2; let nv = n * 4, ni = n * 6, ringV = n;
    for (const h of b.holes) { nv += h.length * 2; ni += h.length * 3; ringV += h.length / 2; }
    let flat = b.ring, hi = [];
    if (b.holes.length) { const a = Array.from(b.ring); for (const h of b.holes) { hi.push(a.length / 2); for (const v of h) a.push(v); } flat = a; }
    b.tri = Earcut.triangulate(flat, hi, 2); b.flat = flat;
    if (b.hip) { nv += 14; ni += 18; } else { nv += ringV; ni += b.tri.length; }
    // stair room and water tank on the terrace
    b.mum = null; b.tank = null;
    const r = hash1(i * 17 + 9), r2 = hash1(i * 31 + 2);
    if (b.par > 0 && b.area >= 42 && b.nf <= 7 && b.ty !== 7 && b.ty !== 8 && b.ty !== 10 && r < 0.62) {
      // align with the longest wall
      let best = 0, bl = 0; for (let k = 0; k < n; k++) { const j = (k + 1) % n, l = Math.hypot(b.ring[j * 2] - b.ring[k * 2], b.ring[j * 2 + 1] - b.ring[k * 2 + 1]); if (l > bl) { bl = l; best = k; } }
      const j = (best + 1) % n, ux = (b.ring[j * 2] - b.ring[best * 2]) / (bl || 1), uz = (b.ring[j * 2 + 1] - b.ring[best * 2 + 1]) / (bl || 1);
      const hw = 1.3 + r2 * 0.5, hd = 1.6 + r * 0.6, pt = insidePoint(b, hw + 0.3, hd + 0.3, ux, uz);
      if (pt) { b.mum = [pt[0], pt[1], hw, hd, ux, uz]; nv += 20; ni += 30; }
    }
    if (TIER > 0 && b.par > 0 && b.area >= 28 && b.ty !== 7 && b.ty !== 8 && b.ty !== 4 && r2 < (b.mum ? 0.62 : 0.34)) {
      const rad = 0.5 + r * 0.28;
      let pt = b.mum ? [b.mum[0] + b.mum[4] * (r - 0.5) * b.mum[2], b.mum[1] + b.mum[5] * (r - 0.5) * b.mum[2]] : insidePoint(b, rad + 0.4, rad + 0.4, 1, 0);
      if (pt) { b.tank = [pt[0], pt[1], rad, 1.0 + r2 * 0.6]; nv += 18; ni += 48; }
    }
    b.nv = nv; b.ni = ni;
    const key = Math.floor((b.cx - tx0) / TS) * 1000 + Math.floor((b.cz - tz0) / TS);
    let t = T.get(key); if (!t) T.set(key, t = { ids: [], nv: 0, ni: 0 }); t.ids.push(i); t.nv += nv; t.ni += ni;
  }
  // ---- material
  material = patch(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.9, metalness: 0 }), {
    uniforms: { uHotCol: hotCol }, vPars: VERT_PARS, vMain: VERT_MAIN, fPars: FRAG_PARS, fColor: FRAG_COLOR, fRough: FRAG_ROUGH, fEmis: FRAG_EMIS, fLit: FRAG_LIT,
  });
  depthMat = patchDepth(DEPTH_PARS, DEPTH_MAIN);
  // window sparkle candidates (reservoir sample)
  const MAXW = TIER === 2 ? 60000 : TIER === 1 ? 30000 : 12000;
  const wP = new Float32Array(MAXW * 3), wC = new Float32Array(MAXW * 3), wR = new Float32Array(MAXW), wD = new Float32Array(MAXW); let seen = 0;
  let sR = 12345; const rnd = () => { sR = (sR * 1664525 + 1013904223) >>> 0; return sR / 4294967296; };
  const cand = (x, y, z, delay) => {
    let k = seen < MAXW ? seen : Math.floor(rnd() * (seen + 1)); seen++;
    if (k >= MAXW) return;
    wP[k * 3] = x; wP[k * 3 + 1] = y; wP[k * 3 + 2] = z; wD[k] = delay; wR[k] = rnd();
    const t = rnd(), br = 0.75 + 0.35 * rnd();
    if (t < 0.45) { wC[k * 3] = br; wC[k * 3 + 1] = br * 0.62; wC[k * 3 + 2] = br * 0.30; }
    else if (t < 0.75) { wC[k * 3] = br; wC[k * 3 + 1] = br * 0.82; wC[k * 3 + 2] = br * 0.58; }
    else { wC[k * 3] = br * 0.80; wC[k * 3 + 1] = br * 0.90; wC[k * 3 + 2] = br; }
  };

  // ---- pass 2: fill the tiles
  for (const t of T.values()) {
    const pos = new Float32Array(t.nv * 3), nor = new Int8Array(t.nv * 4), colA = new Uint8Array(t.nv * 4), fac = new Uint16Array(t.nv * 4), anim = new Uint16Array(t.nv * 2);
    const idx = t.nv > 65535 ? new Uint32Array(t.ni) : new Uint16Array(t.ni);
    let v = 0, ix = 0; const bStart = new Uint32Array(t.ids.length + 1);
    const vert = (x, y, z, nx, ny, nz, c, sd, u, L, H, style, dl) => {
      pos[v * 3] = x; pos[v * 3 + 1] = y; pos[v * 3 + 2] = z;
      nor[v * 4] = nx * 127; nor[v * 4 + 1] = ny * 127; nor[v * 4 + 2] = nz * 127;
      colA[v * 4] = c[0]; colA[v * 4 + 1] = c[1]; colA[v * 4 + 2] = c[2]; colA[v * 4 + 3] = sd;
      fac[v * 4] = Math.min(65535, u * 10); fac[v * 4 + 1] = Math.min(65535, L * 10); fac[v * 4 + 2] = Math.min(65535, H * 10); fac[v * 4 + 3] = style;
      anim[v * 2] = dl; anim[v * 2 + 1] = 0;
      return v++;
    };
    t.ids.forEach((bi, k) => {
      const b = B[bi], H = b.h, sd = Math.floor(b.seed * 255), dl = Math.round(b.delay * 1000), r = hash1(bi * 41 + 7), r2 = hash1(bi * 53 + 11);
      bStart[k] = ix / 3; b.tile = t; b.v0 = v;
      // colours
      const old = b.dens >= 34;
      let wall, brick = 0;
      if (b.ty === 1 || b.ty === 3) wall = b.nf >= 5 ? pick(PAL.tower, r) : pick(PAL.shop, r);
      else if (b.ty >= 4 && b.ty <= 6 || b.ty === 8) wall = pick(PAL.inst, r);
      else if (b.ty === 7) wall = r < 0.5 ? [238, 233, 220] : r < 0.75 ? [236, 196, 120] : [214, 226, 210];
      else if (b.ty === 9) wall = [150, 160, 168];
      else if (b.ty === 10) { wall = [166, 164, 158]; brick = r2 < 0.5 ? 1 : 0; if (brick) wall = pick(PAL.brick, r); }
      else if (r2 < (old ? 0.17 : 0.07)) { wall = pick(PAL.brick, r); brick = 1; }
      else wall = pick(PAL.home, r);
      const wear = (old ? 0.80 : 0.90) + 0.16 * r2; wall = wall.map(v => Math.min(255, v * wear));
      const rr = hash1(bi * 67 + 1), sheet = b.ty === 9 || ((b.ty < 2 || b.ty === 10) && (b.hip ? rr > 0.93 : rr > 0.90));        // some roofs are covered with painted metal sheets
      const roofC = sheet ? pick(PAL.sheet, hash1(bi * 73 + 5)) : pick(b.hip ? PAL.tile : PAL.roof, b.hip ? hash1(bi * 61 + 9) : rr / 0.9), roofStyle = sheet ? 4 : b.hip ? 2 : 0;
      const style = b.ty + (b.shop ? 16 : 0) + (brick ? 32 : 0) + (b.grand ? 64 : 0), Hs = H + (b.hip || b.own ? PAR : 0);        // the facade shader expects a parapet above the top floor
      const bw = 2.8 + (3.8 - 2.8) * ((b.seed * 7.13 + 0.31) % 1), hasWin = b.ty < 7;
      // walls (outer ring, then courtyards with the facing flipped)
      const rings = [b.ring, ...b.holes];
      rings.forEach((rg, ri) => {
        const n = rg.length / 2; let a2 = 0;
        if (ri === 0) a2 = b.sgn; else { for (let q = 0; q < n; q++) { const j = (q + 1) % n; a2 += rg[q * 2] * rg[j * 2 + 1] - rg[j * 2] * rg[q * 2 + 1]; } a2 = a2 > 0 ? -1 : 1; }
        for (let q = 0; q < n; q++) {
          const j = (q + 1) % n, px = rg[q * 2], pz = rg[q * 2 + 1], qx = rg[j * 2], qz = rg[j * 2 + 1], dx = qx - px, dz = qz - pz, L = Math.hypot(dx, dz) || 1e-4;
          const nx = a2 * dz / L, nz = -a2 * dx / L;
          const A = vert(px, 0, pz, nx, 0, nz, wall, sd, 0, L, Hs, style, dl), Bv = vert(qx, 0, qz, nx, 0, nz, wall, sd, L, L, Hs, style, dl);
          const C = vert(qx, H, qz, nx, 0, nz, wall, sd, L, L, Hs, style, dl), D = vert(px, H, pz, nx, 0, nz, wall, sd, 0, L, Hs, style, dl);
          if (a2 > 0) { idx[ix++] = A; idx[ix++] = C; idx[ix++] = Bv; idx[ix++] = A; idx[ix++] = D; idx[ix++] = C; }
          else { idx[ix++] = A; idx[ix++] = Bv; idx[ix++] = C; idx[ix++] = A; idx[ix++] = C; idx[ix++] = D; }
          if (hasWin && L > 2.3 && ri === 0) {
            const nb = Math.floor(L / bw + 0.5);
            for (let bb = 0; bb < nb; bb++) for (let f = 0; f < b.nf; f++) {
              const tt = (bb + 0.5) / nb; cand(px + dx * tt + nx * 0.35, PLINTH + (f + 0.52) * FH, pz + dz * tt + nz * 0.35, b.delay);
            }
          }
        }
      });
      // roof, recessed behind the parapet
      const yR = H - b.par, f = b.flat, nr = f.length / 2, r0 = v;
      if (b.hip) {                           // four slopes from the eaves up to the ridge
        const { c: q, r0: g0, r1: g1, rise, drop } = b.hip, yE = H - drop, yT = H + rise;
        for (const pts of [[q[0], q[1], g1, g0], [q[1], q[2], g1], [q[2], q[3], g0, g1], [q[3], q[0], g0]]) {
          const [a, c, d] = pts, ex = c[0] - a[0], ez = c[1] - a[1], fx = d[0] - a[0], fy = yT - yE, fz = d[1] - a[1];
          let nx = -ez * fy, ny = ez * fx - ex * fz, nz = ex * fy; const flip = ny < 0, nl = Math.hypot(nx, ny, nz) || 1, k = flip ? -1 / nl : 1 / nl; nx *= k; ny *= k; nz *= k;
          const at = pts.map((o, i) => vert(o[0], i < 2 ? yE : yT, o[1], nx, ny, nz, roofC, sd, 0, 0, H, roofStyle, dl));
          for (let i = 2; i < at.length; i++) { idx[ix++] = at[0]; idx[ix++] = at[flip ? i : i - 1]; idx[ix++] = at[flip ? i - 1 : i]; }
        }
      } else for (let q = 0; q < nr; q++) vert(f[q * 2], yR, f[q * 2 + 1], 0, 1, 0, roofC, sd, 0, 0, H, roofStyle, dl);
      const tr = b.tri;
      if (tr.length && !b.hip) {
        const a = tr[0], c = tr[1], d = tr[2];
        const up = (f[c * 2 + 1] - f[a * 2 + 1]) * (f[d * 2] - f[a * 2]) - (f[c * 2] - f[a * 2]) * (f[d * 2 + 1] - f[a * 2 + 1]) > 0;
        for (let q = 0; q < tr.length; q += 3) { idx[ix++] = r0 + tr[q]; idx[ix++] = r0 + tr[q + (up ? 1 : 2)]; idx[ix++] = r0 + tr[q + (up ? 2 : 1)]; }
      }
      // stair room
      let topY = yR;
      if (b.mum) {
        const [mx, mz, hw, hd, ux, uz] = b.mum, y1 = yR + 2.55; topY = y1;
        const cs = [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([sx, sz]) => [mx + ux * hw * sx - uz * hd * sz, mz + uz * hw * sx + ux * hd * sz]);
        for (let q = 0; q < 4; q++) {
          const p = cs[q], p2 = cs[(q + 1) % 4], dx = p2[0] - p[0], dz = p2[1] - p[1], L = Math.hypot(dx, dz), nx = dz / L, nz = -dx / L;
          // corner order above is counter-clockwise seen from above with z south, so (dz,-dx) points outward
          const A = vert(p[0], yR, p[1], nx, 0, nz, wall, sd, 0, 1, H, 91, dl), Bv = vert(p2[0], yR, p2[1], nx, 0, nz, wall, sd, 1, 1, H, 91, dl);
          const C = vert(p2[0], y1, p2[1], nx, 0, nz, wall, sd, 1, 1, H, 91, dl), D = vert(p[0], y1, p[1], nx, 0, nz, wall, sd, 0, 1, H, 91, dl);
          idx[ix++] = A; idx[ix++] = C; idx[ix++] = Bv; idx[ix++] = A; idx[ix++] = D; idx[ix++] = C;
        }
        const t0 = v; for (const p of cs) vert(p[0], y1, p[1], 0, 1, 0, roofC, sd, 0, 0, H, 0, dl);
        idx[ix++] = t0; idx[ix++] = t0 + 2; idx[ix++] = t0 + 1; idx[ix++] = t0; idx[ix++] = t0 + 3; idx[ix++] = t0 + 2;
      }
      // water tank
      if (b.tank) {
        const [tx, tz, rad, th] = b.tank, tc = pick(PAL.tank, hash1(bi * 71 + 3)), y0 = topY, y1 = topY + th, s0 = v;
        for (let q = 0; q < 6; q++) { const a = q / 6 * 6.2832, cx = Math.cos(a), cz = Math.sin(a); vert(tx + cx * rad, y0, tz + cz * rad, cx, 0, cz, tc, sd, 0, 0, H, 90, dl); vert(tx + cx * rad, y1, tz + cz * rad, cx, 0, cz, tc, sd, 0, 0, H, 90, dl); }
        for (let q = 0; q < 6; q++) { const a = s0 + q * 2, c = s0 + ((q + 1) % 6) * 2; idx[ix++] = a; idx[ix++] = a + 1; idx[ix++] = c; idx[ix++] = c; idx[ix++] = a + 1; idx[ix++] = c + 1; }
        const c0 = v; for (let q = 0; q < 6; q++) { const a = q / 6 * 6.2832; vert(tx + Math.cos(a) * rad * 0.96, y1, tz + Math.sin(a) * rad * 0.96, 0, 1, 0, tc, sd, 0, 0, H, 90, dl); }
        for (let q = 1; q < 5; q++) { idx[ix++] = c0; idx[ix++] = c0 + q + 1; idx[ix++] = c0 + q; }
      }
      b.vn = v - b.v0; b.tri = null; b.flat = null;
    });
    bStart[t.ids.length] = ix / 3;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 4, true));
    g.setAttribute('aCol', new THREE.BufferAttribute(colA, 4, true));
    g.setAttribute('aFac', new THREE.BufferAttribute(fac, 4, false));
    const an = new THREE.BufferAttribute(anim, 2, false); an.setUsage(THREE.DynamicDrawUsage); g.setAttribute('aAnim', an);
    g.setIndex(new THREE.BufferAttribute(ix === idx.length ? idx : idx.subarray(0, ix), 1));
    g.computeBoundingSphere(); g.boundingSphere.radius += 8;
    const mesh = new THREE.Mesh(g, material);
    mesh.customDepthMaterial = depthMat; mesh.castShadow = true; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false;
    t.mesh = mesh; t.bStart = bStart; t.anim = an; mesh.userData.tile = t;
    ctx.scene.add(mesh); tiles.push(t);
  }
  winCand.n = Math.min(seen, MAXW); winCand.pos = wP; winCand.col = wC; winCand.rnd = wR; winCand.del = wD;
  return { count: N, tiles: tiles.length };
}

/** 0 = normal, 1 = listed (gold), 2 = selected */
export function setHot(bi, val) {
  const b = B[bi]; if (!b || !b.tile) return;
  const a = b.tile.anim.array; for (let k = 0; k < b.vn; k++) a[(b.v0 + k) * 2 + 1] = val;
  b.tile.anim.needsUpdate = true;
}
const rayc = new THREE.Raycaster(), ndc = new THREE.Vector2(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), pt = new THREE.Vector3();
/** what is under this screen point? -> {bi, x, z} (bi = -1 for bare ground) or null */
export function pickAt(clientX, clientY) {
  const r = ctx.renderer.domElement.getBoundingClientRect();
  ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
  rayc.setFromCamera(ndc, ctx.cam);
  const hit = rayc.intersectObjects(tiles.map(t => t.mesh), false)[0];
  if (hit) {
    const t = hit.object.userData.tile, s = t.bStart; let lo = 0, hi = t.ids.length - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (s[m] <= hit.faceIndex) lo = m; else hi = m - 1; }
    return { bi: t.ids[lo], x: hit.point.x, z: hit.point.z };
  }
  if (rayc.ray.intersectPlane(plane, pt)) return { bi: -1, x: pt.x, z: pt.z };
  return null;
}
