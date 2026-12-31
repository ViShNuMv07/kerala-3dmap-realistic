// Shared state, map data, maths helpers and the uniforms every shader reads.
import * as THREE from 'three';
export { THREE };

export const $ = id => document.getElementById(id);
export const STATE = JSON.parse($('state').textContent);
export const MAP = JSON.parse($('mapdata').textContent);

// local metric frame: x east, z south, y up; origin at the foot of the Burj Khalifa
export const LON0 = MAP.o[0], LAT0 = MAP.o[1], KX = MAP.k[0], KY = MAP.k[1];
export const P = (lon, lat) => [(lon - LON0) * KX, -(lat - LAT0) * KY];
export const LL = (x, z) => [LON0 + x / KX, LAT0 - z / KY];
export const EXT = MAP.ext;                       // [x0, z0, x1, z1] of the mapped city

// delta-encoded decimetre integers -> flat Float32Array [x, z, x, z, ...] in metres
export function dec(a) {
  const n = a.length, o = new Float32Array(n); let x = 0, z = 0;
  for (let i = 0; i < n; i += 2) { x += a[i]; z += a[i + 1]; o[i] = x / 10; o[i + 1] = z / 10; }
  return o;
}
export const nameOf = i => (i >= 0 ? MAP.names[i] : '');

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const sm = t => t * t * (3 - 2 * t);
export const sst = (a, b, x) => sm(clamp((x - a) / (b - a), 0, 1));
export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export function hash1(i) {
  let t = (i * 0x9E3779B1 + 0x6D2B79F5) | 0; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
export const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function pip(x, z, r) {                    // point in ring (flat [x,z,...])
  let c = false; const n = r.length;
  for (let i = 0, j = n - 2; i < n; j = i, i += 2) {
    const az = r[i + 1], bz = r[j + 1];
    if ((az > z) !== (bz > z) && x < (r[j] - r[i]) * (z - az) / (bz - az) + r[i]) c = !c;
  }
  return c;
}

// ---------------------------------------------------------------- tiny event bus
const subs = {};
export const on = (n, f) => { (subs[n] = subs[n] || []).push(f); };
export const emit = (n, a) => { for (const f of subs[n] || []) f(a); };

// ---------------------------------------------------------------- quality tier: 0 fast, 1 balanced, 2 high, 3 ultra
// 2 and 3 draw through the HDR pipeline (post.js) with reflections; 3 adds multisampling, softer shadows and denser detail
function autoTier() {
  const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (matchMedia('(pointer:coarse)').matches && Math.min(screen.width, screen.height) < 900);
  let gpu = '';
  try {
    const c = document.createElement('canvas'), gl = c.getContext('webgl2') || c.getContext('webgl');
    const ex = gl && gl.getExtension('WEBGL_debug_renderer_info');
    if (ex) gpu = String(gl.getParameter(ex.UNMASKED_RENDERER_WEBGL) || '');
    const lose = gl && gl.getExtension('WEBGL_lose_context'); if (lose) lose.loseContext();
  } catch (e) { /* ignore */ }
  if (/swiftshader|llvmpipe|software|basic render/i.test(gpu)) return 0;
  const mem = navigator.deviceMemory || 8, cores = navigator.hardwareConcurrency || 8;
  if (mobile) {
    if (mem <= 3 || cores <= 4 || /Mali-(4|T|G5[0-2]|G3)|Adreno \(TM\) [345]|PowerVR/i.test(gpu)) return 0;
    return 1;
  }
  if (/Intel/i.test(gpu) && !/Iris\(R\) Xe|Arc/i.test(gpu)) return 1;
  if (mem <= 4) return 1;
  return /Apple M\d|Apple GPU|RTX|GTX 1[06-9]|Radeon (RX|Pro)|Arc/i.test(gpu) ? 3 : 2;
}
/** a visit on which the map could not keep up leaves a note (see ui.js) to start one level lower for the next two weeks */
function autoCap() {
  try { const c = JSON.parse(localStorage.getItem('gfx-auto') || 'null'); if (c && (c.t === 0 || c.t === 1 || c.t === 2) && Date.now() - c.at < 14 * 864e5) return c.t; } catch (e) { /* private mode */ }
  return 3;
}
export let TIER_CHOSEN = false;                   // true when the visitor (or the address) picked the level
function pickTier() {
  const q = new URLSearchParams(location.search).get('q');
  if (q != null && /^[0123]$/.test(q)) { TIER_CHOSEN = true; return +q; }
  let pref = null; try { pref = localStorage.getItem('gfx'); } catch (e) { /* private mode */ }
  if (pref != null && /^[0123]$/.test(pref)) { TIER_CHOSEN = true; return +pref; }
  return Math.min(autoTier(), autoCap());
}
export const TIER = pickTier();
export const MOBILE = matchMedia('(pointer:coarse)').matches;

// ---------------------------------------------------------------- shared uniforms
/** random values for the noise in every shader: blending them is something the graphics chip does by itself (vn() in atmo.js) */
function noiseTexture() {
  const r = rng(9001), px = new Uint8Array(65536); for (let i = 0; i < px.length; i++) px[i] = r() * 256;
  const t = new THREE.DataTexture(px, 256, 256, THREE.RedFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
}
export const U = {
  uTime: { value: 0 },
  uNoise: { value: noiseTexture() },
  uSunDir: { value: new THREE.Vector3(0.5, 0.6, 0.4).normalize() },   // direction to the key light (sun or moon)
  uSunSky: { value: new THREE.Vector3(0.5, 0.6, 0.4).normalize() },   // true sun direction for the sky
  uSunCol: { value: new THREE.Color(1, 1, 1) },                       // key light colour * intensity
  uSunGlow: { value: new THREE.Color(1, 0.8, 0.6) },
  uZen: { value: new THREE.Color(0.2, 0.4, 0.8) },
  uHor: { value: new THREE.Color(0.7, 0.8, 0.9) },
  uFogCol: { value: new THREE.Color(0.7, 0.8, 0.9) },
  uFogDensity: { value: 0.00016 },
  uLow: { value: 0 },            // 1 while the sun is near the horizon: the sky opposite to it turns cool
  uNight: { value: 0 },          // 0 day .. 1 full dark
  uLamp: { value: 0 },           // artificial lights on
  uCloudShade: { value: 0.3 },
  uBuildT: { value: 1000 },      // seconds into the construction animation
  uBuildDur: { value: 1.4 },
  uRMain: { value: 1e6 },        // reveal radius for main roads
  uRMinor: { value: 1e6 },       // reveal radius for everything else on the ground
  uPx: { value: 1000 },          // pixels per world unit at distance 1
  uLampMap: { value: null },     // street-light pools painted from above
  uLampRect: { value: new THREE.Vector4(0, 0, 1, 1) },
  uTexC: { value: null },        // surface materials: colour ... (textures.js)
  uTexN: { value: null },        // ... and direction + roughness
  uEnv: { value: null },         // the surroundings as a cube picture, for reflections (reflect.js)
  uEnvPos: { value: new THREE.Vector3(0, 90, 0) },
  uEnvOn: { value: 0 },
  uEnvB: { value: null },        // the picture before that one, while the new one fades in
  uEnvPosB: { value: new THREE.Vector3(0, 90, 0) },
  uEnvMix: { value: 1 },
  uFarSh: { value: null },       // sun shadows of the whole city, used where the detailed shadow map ends
  uFarShM: { value: new THREE.Matrix4() },
  uFarShOn: { value: 0 },
  uFarShR: { value: new THREE.Vector3(1, 1, 1 / 4096) },   // like uShR below
  uNearSh: { value: null },      // the detailed shadow map as a depth picture
  uShR: { value: new THREE.Vector3(1, 1, 1 / 1024) },   // the detailed shadow map: depth range and width in metres, size of a texel
  uMirror: { value: null },      // the city upside down, as seen in the water
  uMirrorOn: { value: 0 },
  uRes: { value: new THREE.Vector2(1, 1) },     // size in pixels of what is being drawn into
  uLite: { value: 0 },           // 1 while reflections are drawn: leave out what nobody can see in them
  uSunDisc: { value: 0.0093 },   // apparent width of the sun: how fast shadows soften with distance
};
/** drawing layers: 0 everything the visitor sees, 1 what glass and metal mirror, 2 what casts far shadows, 3 what the water mirrors */
export const L_REFLECT = 1, L_FAR = 2, L_WATER = 3;

// everything the modules share (renderer, camera, scene ... filled in by engine.js)
export const ctx = { tier: TIER, ready: false, state: 'done', touring: false, flying: false, introOn: false, off: {} };      // off: parts of the picture switched off while measuring their cost
