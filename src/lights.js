// After dark: pools of street light painted into a top-down map that every surface samples,
// glowing lamp heads, thousands of lit windows that sparkle in the distance, red beacons on the tallest roofs, and the
// lighthouse with its three white flashes every nine seconds.
import { THREE, MAP, U, ctx, dec, EXT, TIER, rng } from './core.js';
import { B, winCand, DUR } from './buildings.js';
import { LAMPS, SIDE_LIGHTS } from './roads.js';
import { LIGHT } from './landmarks.js';

function sprite(r, g, b) {
  const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
  const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, `rgba(${r},${g},${b},1)`); gr.addColorStop(0.25, `rgba(${r},${g},${b},0.62)`); gr.addColorStop(0.6, `rgba(${r},${g},${b},0.16)`); gr.addColorStop(1, `rgba(${r},${g},${b},0)`);
  x.fillStyle = gr; x.fillRect(0, 0, 64, 64); return c;
}
function lampMap() {
  const S = TIER === 2 ? 2048 : 1024, M = 300, gx0 = EXT[0] - M, gz0 = EXT[1] - M, gw = EXT[2] - EXT[0] + 2 * M, gh = EXT[3] - EXT[1] + 2 * M;
  const cv = document.createElement('canvas'); cv.width = cv.height = S; const c = cv.getContext('2d');
  c.fillStyle = '#000'; c.fillRect(0, 0, S, S); c.globalCompositeOperation = 'lighter';
  const X = x => (x - gx0) / gw * S, Z = z => (z - gz0) / gh * S, k = S / gw, rnd = rng(99);
  const warm = sprite(255, 170, 92), white = sprite(255, 226, 190), cool = sprite(205, 226, 255), shop = sprite(255, 206, 160);
  const blob = (sp, x, z, rad, a) => { const r = Math.max(1.6, rad * k); c.globalAlpha = a; c.drawImage(sp, X(x) - r, Z(z) - r, r * 2, r * 2); };
  for (let i = 0; i < LAMPS.length; i += 3) blob(rnd() < 0.72 ? warm : white, LAMPS[i], LAMPS[i + 2], 19, 0.95);
  for (let i = 0; i < SIDE_LIGHTS.length; i += 3) blob(rnd() < 0.5 ? warm : white, SIDE_LIGHTS[i], SIDE_LIGHTS[i + 2], 13, 0.55);
  for (const b of B) { if (!b.shop) continue; blob(rnd() < 0.6 ? shop : cool, b.cx, b.cz, Math.sqrt(b.area) * 0.75 + 10, 0.30); }
  for (const b of B) { if (!b.grand) continue; const R = Math.sqrt(b.area) * 0.5; for (let a = 0; a < 8; a++) blob(warm, b.cx + Math.cos(a * 0.785) * R, b.cz + Math.sin(a * 0.785) * R, R * 0.9 + 8, 0.6); }      // floodlit landmarks
  if (MAP.lm.fort) { const r = dec(MAP.lm.fort), n = r.length / 2; for (let i = 0; i < n; i++) { const j = (i + 1) % n, L = Math.hypot(r[j * 2] - r[i * 2], r[j * 2 + 1] - r[i * 2 + 1]), m = Math.max(1, Math.round(L / 14)); for (let q = 0; q < m; q++) blob(warm, r[i * 2] + (r[j * 2] - r[i * 2]) * q / m, r[i * 2 + 1] + (r[j * 2 + 1] - r[i * 2 + 1]) * q / m, 13, 0.5); } }
  for (const pl of MAP.plat) { const p = dec(pl[1]); for (let i = 2; i < p.length; i += 2) { const L = Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]), n = Math.max(1, Math.round(L / 16)); for (let q = 0; q < n; q++) blob(cool, p[i - 2] + (p[i] - p[i - 2]) * q / n, p[i - 1] + (p[i + 1] - p[i - 1]) * q / n, 12, 0.5); } }
  c.globalAlpha = 1;
  const t = new THREE.CanvasTexture(cv); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.anisotropy = 4;
  U.uLampMap.value = t; U.uLampRect.value.set(gx0, gz0, gw, gh);
}

const VS = `attribute vec3 aCol;attribute vec3 aP;   // aP = size in metres, random, build delay (s)
uniform float uPx,uLamp,uTime,uFogDensity,uBuildT,uBuildDur,uRMain,uMin,uMax,uNear,uBlink,uFrac,uGain;
varying vec3 vC;
void main(){
 vec4 mv=modelViewMatrix*vec4(position,1.0);float d=max(-mv.z,0.1);
 float want=aP.x*uPx/d,px=clamp(want,uMin,uMax);
 float a=uLamp*uGain*exp(-d*uFogDensity*1.4)*min(1.0,want/px);
 a*=step(aP.y,uFrac)*step(length(position.xz),uRMain)*step(aP.z+uBuildDur,uBuildT);
 a*=mix(1.0,smoothstep(uNear*0.35,uNear,d),step(0.5,uNear));
 if(uBlink>1.5){float q=mod(uTime,9.0),f=0.0;for(int i=0;i<3;i++){float g=(q-0.8-1.5*float(i))/0.17;f+=exp(-g*g);}a*=0.05+f;}
 else if(uBlink>0.5)a*=0.25+0.75*pow(0.5+0.5*sin(uTime*2.4+aP.y*40.0),6.0);
 else a*=0.86+0.14*sin(uTime*(0.6+aP.y)+aP.y*90.0);
 vC=aCol*a;gl_PointSize=a>0.004?px:0.0;gl_Position=projectionMatrix*mv;
}`;
const FS = `varying vec3 vC;
void main(){vec2 q=gl_PointCoord-0.5;float r=clamp(1.0-length(q)*2.0,0.0,1.0);
 gl_FragColor=vec4(vC*(r*r*(0.35+2.2*r*r)),1.0);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`;
function points(pos, col, par, o) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aCol', new THREE.BufferAttribute(col, 3)); g.setAttribute('aP', new THREE.BufferAttribute(par, 3));
  const m = new THREE.ShaderMaterial({
    uniforms: { uPx: U.uPx, uLamp: U.uLamp, uTime: U.uTime, uFogDensity: U.uFogDensity, uBuildT: U.uBuildT, uBuildDur: U.uBuildDur, uRMain: o.reveal || U.uRMain,
      uMin: { value: o.min }, uMax: { value: o.max }, uNear: { value: o.near || 0 }, uBlink: { value: o.blink || 0 }, uFrac: { value: o.frac == null ? 2 : o.frac }, uGain: { value: o.gain || 1 } },
    vertexShader: VS, fragmentShader: FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const p = new THREE.Points(g, m); p.frustumCulled = false; p.matrixAutoUpdate = false; p.renderOrder = 20; p.visible = false; ctx.scene.add(p); return p;
}

const all = [];
export function buildLights() {
  lampMap();
  const rnd = rng(5150);
  // lamp heads
  {
    const nL = LAMPS.length / 3, nS = SIDE_LIGHTS.length / 3, n = nL + nS;
    const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), par = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const main = i < nL, src = main ? LAMPS : SIDE_LIGHTS, k = (main ? i : i - nL) * 3;
      pos[i * 3] = src[k]; pos[i * 3 + 1] = src[k + 1] - 0.12; pos[i * 3 + 2] = src[k + 2];
      const w = rnd() < 0.72; col[i * 3] = 1.0; col[i * 3 + 1] = w ? 0.62 : 0.86; col[i * 3 + 2] = w ? 0.30 : 0.66;
      par[i * 3] = main ? 1.9 : 1.2; par[i * 3 + 1] = rnd(); par[i * 3 + 2] = -100;
    }
    all.push(points(pos, col, par, { min: 1.6, max: 46, gain: 3.4 }));
  }
  // lit windows
  {
    const n = winCand.n, pos = winCand.pos.subarray(0, n * 3), col = winCand.col.subarray(0, n * 3), par = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { par[i * 3] = 1.25; par[i * 3 + 1] = winCand.rnd[i]; par[i * 3 + 2] = winCand.del[i]; }
    all.push(points(pos, col, par, { min: 1.3, max: 5, near: 420, frac: 0.5, gain: 1.9, reveal: U.uRMinor }));
  }
  // aircraft warning lights on the tallest roofs
  {
    const tall = B.map((b, i) => i).filter(i => B[i].h >= 20).sort((a, b) => B[b].h - B[a].h).slice(0, 26), n = tall.length;
    const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), par = new Float32Array(n * 3);
    tall.forEach((bi, i) => { const b = B[bi]; pos[i * 3] = b.cx; pos[i * 3 + 1] = b.h + 3.2; pos[i * 3 + 2] = b.cz; col[i * 3] = 1; col[i * 3 + 1] = 0.10; col[i * 3 + 2] = 0.06; par[i * 3] = 2.6; par[i * 3 + 1] = rnd(); par[i * 3 + 2] = b.delay + DUR; });
    if (n) all.push(points(pos, col, par, { min: 2.2, max: 30, blink: 1, gain: 5, reveal: U.uRMinor }));
  }
  if (LIGHT) all.push(points(new Float32Array(LIGHT.slice(0, 3)), new Float32Array([1, 0.97, 0.88]), new Float32Array([9, 0, LIGHT[3] + DUR]), { min: 5, max: 150, blink: 2, gain: 9, reveal: U.uRMinor }));
}
export function updateLights() {
  const on = U.uLamp.value > 0.01;
  for (const p of all) if (p.visible !== on) p.visible = on;
}
