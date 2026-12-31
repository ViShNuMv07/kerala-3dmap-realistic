// After dark: pools of street light painted into a top-down map that every surface samples (and the haze above it, see
// post.js), glowing lamp heads, thousands of lit windows that sparkle in the distance, red beacons on the towers and the
// cranes, and the white strobe on the tip of the Burj Khalifa.
import { THREE, U, ctx, EXT, TIER, rng, L_REFLECT, L_WATER } from './core.js';
import { B, winCand, DUR } from './buildings.js';
import { LAMPS, SIDE_LIGHTS } from './roads.js';
import { SPIRE } from './landmarks.js';
import { CRANES } from './details.js';
import { METRO } from './geo.js';
import { QUAY } from './ground.js';

function sprite(r, g, b) {
  const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
  const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, `rgba(${r},${g},${b},1)`); gr.addColorStop(0.25, `rgba(${r},${g},${b},0.62)`); gr.addColorStop(0.6, `rgba(${r},${g},${b},0.16)`); gr.addColorStop(1, `rgba(${r},${g},${b},0)`);
  x.fillStyle = gr; x.fillRect(0, 0, 64, 64); return c;
}
function lampMap() {
  const S = TIER >= 2 ? 2048 : 1024, M = 300, gx0 = EXT[0] - M, gz0 = EXT[1] - M, gw = EXT[2] - EXT[0] + 2 * M, gh = EXT[3] - EXT[1] + 2 * M;
  const cv = document.createElement('canvas'); cv.width = cv.height = S; const c = cv.getContext('2d');
  c.fillStyle = '#000'; c.fillRect(0, 0, S, S); c.globalCompositeOperation = 'lighter';
  const X = x => (x - gx0) / gw * S, Z = z => (z - gz0) / gh * S, k = S / gw, rnd = rng(99);
  const warm = sprite(255, 170, 92), white = sprite(255, 226, 190), cool = sprite(205, 226, 255), shop = sprite(255, 206, 160);
  const blob = (sp, x, z, rad, a) => { const r = Math.max(1.6, rad * k); c.globalAlpha = a; c.drawImage(sp, X(x) - r, Z(z) - r, r * 2, r * 2); };
  for (let i = 0; i < LAMPS.length; i += 3) blob(rnd() < 0.62 ? warm : white, LAMPS[i], LAMPS[i + 2], LAMPS[i + 1] > 9 ? 25 : 19, 0.95);
  for (let i = 0; i < SIDE_LIGHTS.length; i += 3) blob(rnd() < 0.5 ? warm : white, SIDE_LIGHTS[i], SIDE_LIGHTS[i + 2], 13, 0.55);
  for (const b of B) { if (!b.shop) continue; blob(rnd() < 0.6 ? shop : cool, b.cx, b.cz, Math.sqrt(b.area) * 0.75 + 10, 0.30); }
  for (const b of B) { if (b.ty !== 7) continue; const R = Math.sqrt(b.area) * 0.5; for (let a = 0; a < 8; a++) blob(warm, b.cx + Math.cos(a * 0.785) * R, b.cz + Math.sin(a * 0.785) * R, R * 0.9 + 8, 0.6); }      // floodlit mosques
  for (const b of B) { if (b.y0 > 0.5 || b.h < 60) continue; blob(rnd() < 0.7 ? shop : cool, b.cx, b.cz, Math.sqrt(b.area) * 0.8 + 22, 0.34); }          // forecourts of the towers
  for (const q of QUAY) { const L = Math.hypot(q[2] - q[0], q[3] - q[1]), n = Math.max(1, Math.round(L / 22)); for (let i = 0; i < n; i++) { const t = (i + 0.5) / n, x = q[0] + (q[2] - q[0]) * t + (q[3] - q[1]) / L * 8, z = q[1] + (q[3] - q[1]) * t - (q[2] - q[0]) / L * 8; blob(warm, x, z, 15, 0.5); } }      // the promenade along the canal
  for (const s of METRO.st) for (let k = -3; k <= 3; k++) blob(cool, s.x + s.dx * k * 20, s.z + s.dz * k * 20, 26, 0.45);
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
 if(uBlink>1.5){float q=mod(uTime,2.4),f=0.0;for(int i=0;i<2;i++){float g=(q-0.5-0.22*float(i))/0.06;f+=exp(-g*g);}a*=0.03+f;}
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
  const p = new THREE.Points(g, m); p.frustumCulled = false; p.matrixAutoUpdate = false; p.renderOrder = 20; p.visible = false; p.layers.enable(L_REFLECT); p.layers.enable(L_WATER); ctx.scene.add(p); return p;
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
      par[i * 3] = main ? 2.1 : 1.2; par[i * 3 + 1] = rnd(); par[i * 3 + 2] = -100;
    }
    all.push(points(pos, col, par, { min: 1.6, max: 46, gain: 3.4 }));
  }
  // lit windows
  {
    const n = winCand.n, pos = winCand.pos.subarray(0, n * 3), col = winCand.col.subarray(0, n * 3), par = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { par[i * 3] = 1.25; par[i * 3 + 1] = winCand.rnd[i]; par[i * 3 + 2] = winCand.del[i]; }
    all.push(points(pos, col, par, { min: 1.3, max: 5, near: 420, frac: 0.5, gain: 1.9, reveal: U.uRMinor }));
  }
  // aircraft warning lights on the tallest towers and on the cranes
  {
    const seen = new Set(), at = []; for (const i of B.map((b, i) => i).filter(i => B[i].h >= 95).sort((a, b) => B[b].h - B[a].h)) { const b = B[i]; if (b.grp && seen.has(b.grp)) continue; seen.add(b.grp); if (b.h > 750) continue; at.push([b.mum ? b.mum[0] : b.cx, b.h - b.par + (b.mum ? b.mum[4] : 0) + 2.4, b.mum ? b.mum[1] : b.cz, b.delay]); if (at.length >= 150) break; }
    for (let i = 0; i < CRANES.length; i += 4) at.push([CRANES[i], CRANES[i + 1], CRANES[i + 2], CRANES[i + 3]]);
    const n = at.length, pos = new Float32Array(n * 3), col = new Float32Array(n * 3), par = new Float32Array(n * 3);
    at.forEach((a, i) => { pos.set(a.slice(0, 3), i * 3); col.set([1, 0.10, 0.06], i * 3); par.set([2.8, rnd(), a[3] + DUR], i * 3); });
    if (n) all.push(points(pos, col, par, { min: 2.2, max: 30, blink: 1, gain: 5, reveal: U.uRMinor }));
  }
  if (SPIRE) all.push(points(new Float32Array(SPIRE.slice(0, 3)), new Float32Array([1, 0.97, 0.92]), new Float32Array([8, 0, SPIRE[3] + DUR]), { min: 4, max: 90, blink: 2, gain: 7, reveal: U.uRMinor }));
}
export function updateLights() {
  const on = U.uLamp.value > 0.01;
  for (const p of all) if (p.visible !== on) p.visible = on;
}
