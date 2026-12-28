// Renderer, camera, map-style controls, shadow frustum that follows the view, bloom pipeline, adaptive resolution.
import { THREE, U, ctx, TIER, clamp, lerp, EXT, emit } from './core.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { initAtmo } from './atmo.js';

export const HOME = new THREE.Vector3(900, 760, 1250);
const MAXDPR = TIER === 2 ? 2 : TIER === 1 ? 1.5 : 1.25;
let pipe = null, dprScale = 1, canHDR = true;
const v = new THREE.Vector3();

export function initEngine() {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', stencil: false });
  // start high-density screens at a resolution most GPUs can hold; adapt() raises it again where there is headroom
  const base = Math.min(devicePixelRatio || 1, MAXDPR), budget = TIER === 2 ? 2.6e6 : TIER === 1 ? 2.2e6 : 1.4e6;
  dprScale = Math.min(1, Math.sqrt(budget / (innerWidth * innerHeight * base * base)));
  renderer.setPixelRatio(Math.max(0.6, base * dprScale));
  renderer.setSize(innerWidth, innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.shadowMap.autoUpdate = false;
  renderer.domElement.id = 'gl';
  canHDR = renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float');   // without float targets everything is drawn straight to the screen
  document.body.insertBefore(renderer.domElement, document.body.firstChild);
  // Phones take the graphics context away from tabs left in the background. three.js rebuilds everything when it comes
  // back, but the shadow map is only drawn on request here, so ask for it; if it does not come back, offer a reload.
  let lostT = 0; const cv = renderer.domElement;
  cv.addEventListener('webglcontextlost', () => { cv.style.visibility = 'hidden'; clearTimeout(lostT); lostT = setTimeout(() => emit('gllost', true), 2500); });
  cv.addEventListener('webglcontextrestored', () => { cv.style.visibility = ''; clearTimeout(lostT); lastExt = 0; ctx.shadowDirty = true; emit('gllost', false); });

  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(42, innerWidth / innerHeight, 2, 40000);
  cam.position.copy(HOME);
  const ctl = new OrbitControls(cam, renderer.domElement);
  ctl.enableDamping = true; ctl.dampingFactor = 0.09; ctl.screenSpacePanning = false;
  ctl.maxPolarAngle = Math.PI * 0.485; ctl.minDistance = 25; ctl.maxDistance = 7000; ctl.zoomToCursor = true;
  ctl.rotateSpeed = 0.55; ctl.zoomSpeed = 1.1; ctl.autoRotateSpeed = 0.5;
  Object.assign(ctx, { renderer, scene, cam, ctl, shadowDirty: true });
  setDragMode('move');
  initAtmo(scene);
  setPx();
  addEventListener('resize', resize);
  return ctx;
}
/** 'move' = drag pans like a map (right-drag / two fingers turn); 'turn' = drag orbits */
export function setDragMode(m) {
  const ctl = ctx.ctl; ctx.dragMode = m;
  ctl.mouseButtons.LEFT = m === 'move' ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE;
  ctl.mouseButtons.RIGHT = m === 'move' ? THREE.MOUSE.ROTATE : THREE.MOUSE.PAN;
  ctl.touches.ONE = m === 'move' ? THREE.TOUCH.PAN : THREE.TOUCH.ROTATE;
  ctl.touches.TWO = m === 'move' ? THREE.TOUCH.DOLLY_ROTATE : THREE.TOUCH.DOLLY_PAN;
}
export function setPx() { U.uPx.value = ctx.renderer.domElement.height / (2 * Math.tan(ctx.cam.fov * Math.PI / 360)); }
// the panels cover part of the screen: shift the picture so the point of interest sits in the free area
const off = { x: 0, y: 0, tx: 0, ty: 0, dirty: true };
export function setViewOffset(x, y) { off.tx = x; off.ty = y; }
function applyOffset() {
  const dx = off.tx - off.x, dy = off.ty - off.y;
  if (!off.dirty && dx === 0 && dy === 0) return;
  off.x = Math.abs(dx) < 0.6 ? off.tx : off.x + dx * 0.16; off.y = Math.abs(dy) < 0.6 ? off.ty : off.y + dy * 0.16; off.dirty = false;
  const c = ctx.cam;
  if (off.x === 0 && off.y === 0) c.clearViewOffset(); else c.setViewOffset(innerWidth, innerHeight, -off.x, -off.y, innerWidth, innerHeight);
}
function resize() {
  const { renderer, cam } = ctx;
  cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); off.dirty = true;
  renderer.setSize(innerWidth, innerHeight);
  sizePipe();
  setPx();
}
// Changing the resolution empties the canvas. adapt() runs after the frame has been drawn, so doing it there would hand
// the browser an empty canvas for one frame, seen as a flash of the page background. It is only noted there, and done
// here at the start of the next frame, right before that frame is drawn.
let dprDirty = false;
function applyDpr() {
  dprDirty = false;
  const r = ctx.renderer, d = Math.max(0.6, Math.min(devicePixelRatio || 1, MAXDPR) * dprScale);
  r.setPixelRatio(d); r.setSize(innerWidth, innerHeight); sizePipe();
  setPx();
}
// ---- the HDR pipeline: scene into a float buffer, bloom from its highlights, tone mapping, then edge smoothing (SMAA).
// The scene buffer is deliberately not multisampled: with tens of thousands of small buildings and trees in view,
// multisampling a float buffer costs more than everything else in the frame put together (measured 1.7x frame time).
const QUAD_VS = 'precision highp float;uniform mat4 modelViewMatrix,projectionMatrix;attribute vec3 position;attribute vec2 uv;varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}';
const sz = new THREE.Vector2(), oldClear = new THREE.Color();
function makePipe() {
  const r = ctx.renderer; r.getDrawingBufferSize(sz);
  const hdr = new THREE.WebGLRenderTarget(sz.x, sz.y, { type: THREE.HalfFloatType });
  const ldr = new THREE.WebGLRenderTarget(sz.x, sz.y, { depthBuffer: false });
  const bloom = new UnrealBloomPass(sz.clone(), 0.2, 0.55, 1.0);
  const out = new THREE.RawShaderMaterial({
    uniforms: { tDiffuse: { value: hdr.texture }, tBloom: { value: bloom.renderTargetsHorizontal[0].texture }, toneMappingExposure: { value: 1 } },
    vertexShader: QUAD_VS, depthTest: false, depthWrite: false,
    fragmentShader: `precision highp float;uniform sampler2D tDiffuse,tBloom;
#include <tonemapping_pars_fragment>
#include <colorspace_pars_fragment>
varying vec2 vUv;
void main(){vec3 c=texture2D(tDiffuse,vUv).rgb+texture2D(tBloom,vUv).rgb;
 gl_FragColor=sRGBTransferOETF(vec4(ACESFilmicToneMapping(c),1.0));}`,
  });
  const smaa = new SMAAPass(sz.x, sz.y); smaa.renderToScreen = true;
  pipe = { hdr, ldr, bloom, out, smaa, quad: new FullScreenQuad(out) };
}
function sizePipe() {
  if (!pipe) return;
  ctx.renderer.getDrawingBufferSize(sz);
  pipe.hdr.setSize(sz.x, sz.y); pipe.ldr.setSize(sz.x, sz.y); pipe.bloom.setSize(sz.x, sz.y); pipe.smaa.setSize(sz.x, sz.y);
}
/** the bloom pass of three.js, minus its last step (we add the glow in the tone-mapping pass, saving a full-size pass) */
function runBloom(r, src) {
  const b = pipe.bloom, q = b.fsQuad, oa = r.getClearAlpha(), oac = r.autoClear; r.getClearColor(oldClear);
  r.autoClear = false; r.setClearColor(0x000000, 0);
  b.highPassUniforms.tDiffuse.value = src; b.highPassUniforms.luminosityThreshold.value = b.threshold;
  q.material = b.materialHighPassFilter; r.setRenderTarget(b.renderTargetBright); r.clear(); q.render(r);
  let input = b.renderTargetBright;
  for (let i = 0; i < b.nMips; i++) {
    const m = b.separableBlurMaterials[i]; q.material = m;
    m.uniforms.colorTexture.value = input.texture; m.uniforms.direction.value = UnrealBloomPass.BlurDirectionX;
    r.setRenderTarget(b.renderTargetsHorizontal[i]); r.clear(); q.render(r);
    m.uniforms.colorTexture.value = b.renderTargetsHorizontal[i].texture; m.uniforms.direction.value = UnrealBloomPass.BlurDirectionY;
    r.setRenderTarget(b.renderTargetsVertical[i]); r.clear(); q.render(r);
    input = b.renderTargetsVertical[i];
  }
  const cu = b.compositeMaterial.uniforms; q.material = b.compositeMaterial;
  cu.bloomStrength.value = b.strength; cu.bloomRadius.value = b.radius; cu.bloomTintColors.value = b.bloomTintColors;
  r.setRenderTarget(b.renderTargetsHorizontal[0]); r.clear(); q.render(r);
  r.setClearColor(oldClear, oa); r.autoClear = oac;
}
function renderPipe(lamp) {
  const r = ctx.renderer, p = pipe;
  r.setRenderTarget(p.hdr); r.render(ctx.scene, ctx.cam);
  p.bloom.strength = lerp(0.1, 0.48, lamp); p.bloom.threshold = lerp(1.25, 0.82, lamp); p.bloom.radius = lerp(0.4, 0.62, lamp);
  runBloom(r, p.hdr.texture);
  p.out.uniforms.toneMappingExposure.value = r.toneMappingExposure;
  r.setRenderTarget(p.ldr); p.quad.render(r);
  p.smaa.render(r, null, p.ldr); r.setRenderTarget(null);
}

/** Before the first visible frame: compile every shader for the path this tier draws through and draw the city once
    behind the loading screen, so geometry, textures and the shadow map are already on the GPU when the map appears. */
export async function warmUp() {
  const r = ctx.renderer;
  if (canHDR && TIER === 2) { makePipe(); r.setRenderTarget(pipe.hdr); }
  try { await Promise.race([r.compileAsync(ctx.scene, ctx.cam), new Promise(res => setTimeout(res, 6000))]); } catch (e) { /* compiled on first use instead */ }
  r.setRenderTarget(null);
  try { sunFollow(); render(); } catch (e) { /* the first real frame will do it */ }
}
/** keep the shadow map centred on what the camera is looking at */
let lastExt = 0, lastTx = 1e9, lastTz = 1e9;
export function sunFollow() {
  const { sun, cam, ctl } = ctx; let ext, tx, tz;
  const MAXE = 2900;
  if (ctx.touring || ctx.flying || ctx.introOn) { cam.getWorldDirection(v); ext = clamp(cam.position.y * 1.3, 300, MAXE); tx = cam.position.x + v.x * ext * 0.4; tz = cam.position.z + v.z * ext * 0.4; }
  else { const t = ctl.target; ext = clamp(cam.position.distanceTo(t) * 1.15, 260, MAXE); tx = t.x; tz = t.z; }
  ext = Math.ceil(ext / 50) * 50;
  const sc = sun.shadow.camera, D = ext * 2 + 700;
  if (ext !== lastExt) { lastExt = ext; sc.left = -ext; sc.right = ext; sc.top = ext; sc.bottom = -ext; sc.near = 1; sc.far = D + ext * 3 + 800; sc.updateProjectionMatrix(); ctx.shadowDirty = true; }
  const tex = 2 * ext / sun.shadow.mapSize.x * 4; tx = Math.round(tx / tex) * tex; tz = Math.round(tz / tex) * tex;
  if (tx !== lastTx || tz !== lastTz) { lastTx = tx; lastTz = tz; ctx.shadowDirty = true; }
  sun.target.position.set(tx, 0, tz); sun.position.set(tx, 0, tz).addScaledVector(U.uSunDir.value, D); sun.target.updateMatrixWorld();
}
export function keepInBounds() {
  const t = ctx.ctl.target, m = 350;
  const nx = clamp(t.x, EXT[0] - m, EXT[2] + m), nz = clamp(t.z, EXT[1] - m, EXT[3] + m);
  if (nx !== t.x || nz !== t.z) { ctx.cam.position.x += nx - t.x; ctx.cam.position.z += nz - t.z; t.x = nx; t.z = nz; }
  if (t.y !== 0 && !ctx.flying && !ctx.touring) { t.y += (0 - t.y) * 0.08; if (Math.abs(t.y) < 0.01) t.y = 0; }
  if (ctx.cam.position.y < 1.6) ctx.cam.position.y = 1.6;
}
export function render(scene, cam) {
  const r = ctx.renderer;
  if (dprDirty) applyDpr();
  if (scene) { r.render(scene, cam); return; }             // the intro globe, drawn plainly
  const c = ctx.cam, near = clamp(c.position.y * 0.04, 0.6, 28);
  if (Math.abs(near - c.near) > 0.05) { c.near = near; c.updateProjectionMatrix(); }
  applyOffset();
  if (ctx.shadowDirty || ctx.state === 'run') { r.shadowMap.needsUpdate = true; ctx.shadowDirty = false; }
  const lamp = U.uLamp.value, usePipe = canHDR && (TIER === 2 || (TIER === 1 && lamp > 0.02));
  if (usePipe) { if (!pipe) makePipe(); renderPipe(lamp); }
  else r.render(ctx.scene, c);
}
/** Dynamic resolution: give up some internal resolution when the frame rate falls about a fifth under what the screen
    can show, and take it back when the picture is locked to the display again. A step up that proves too much is undone
    and retried later, sooner if the view has changed (a street costs far less to draw than the whole city).
    "pace" is the frame time this device can actually reach: 1/60 s normally, but 1/30 s on a phone whose browser caps the
    frame rate to save power, and whatever a weak processor manages. Chasing 60 a second there would only blur the picture. */
let fAcc = 0, cAcc = 0, fN = 0, warm = 0, calm = 0, holdUntil = 0, backoff = 4000, lastUp = -1e9, failed = false;
let pace = 1 / 60, screenPace = 0, floorN = 0, falling = false, topScale = 1, topAvg = 0, downHold = 0, downBack = 30000, floorSeen = false, slowN = 0, told = false;
const failPos = new THREE.Vector3(), cad = [];
let lastAvg = 0, lastCpu = 0;
/** read-only view of the resolution control, for the tests */
export const drs = () => ({ scale: dprScale, pace, screenPace, lastAvg, lastCpu, floorSeen, slowN, told, hold: Math.max(0, downHold - performance.now()) });
/** called while only the globe is on screen: with next to nothing to draw, the frame time is the display's own rhythm */
export function cadence(raw) {
  if (cad.length >= 36 || !(raw > 0.004) || raw > 0.2 || document.hidden) return;
  cad.push(raw);
  if (cad.length >= 16) { const s = cad.slice().sort((a, b) => a - b); screenPace = s[Math.floor(s.length * 0.3)]; pace = clamp(screenPace, 1 / 60, 1 / 24); }
}
/** raw: seconds since the previous frame; cpu: seconds this frame's own script took (drawing itself happens elsewhere) */
export function adapt(raw, cpu) {
  if (raw > 0.5 || document.hidden) return;
  if (warm < 60) { warm++; return; }                 // let start-up and resizes settle
  fAcc += raw; cAcc += cpu; fN++;
  if (fN < 30) return;
  const avg = fAcc / fN, cpuAvg = cAcc / fN, now = performance.now(), cp = ctx.cam.position; fAcc = 0; cAcc = 0; fN = 0; lastAvg = avg; lastCpu = cpuAvg;
  const cpuBound = cpuAvg > (screenPace > 0 ? clamp(screenPace, 1 / 60, 1 / 24) : 1 / 60) * 0.85;   // the script alone nearly fills a frame of the screen: fewer pixels cannot help
  if (pace > 0.0168 && avg < pace * 0.8) pace = avg < 0.0205 ? 1 / 60 : avg;       // clearly quicker than assumed: the cap is gone or the view got lighter
  if (failed && cp.distanceTo(failPos) > 0.3 * Math.max(60, cp.y)) { failed = false; backoff = 4000; holdUntil = 0; }
  // Resolution cannot fix it (tried in vain, or the processor is the brake) and the plain map view still runs under 25
  // frames a second (under 35 on a screen that was seen to do 60): say so once, so ui.js can offer the lighter level.
  if (!told && !ctx.introOn && !ctx.touring && ctx.state !== 'run') {
    slowN = (floorSeen || cpuBound) && (avg > 0.04 || (screenPace > 0 && screenPace < 0.02 && avg > 0.028)) ? slowN + 1 : 0;
    if (slowN >= 3) { told = true; emit('slow'); }
  }
  const slow = avg > pace * 1.23;
  if (slow && dprScale <= 0.5) {
    // Lowest resolution and still behind: accept the pace this device manages. If a quarter of the pixels made it no
    // quicker, resolution was never the brake (a capped frame rate, a weak processor): hand the sharpness straight back
    // and leave it alone for a while. Otherwise the steps below climb to the highest resolution that keeps this pace.
    if (++floorN >= 2) {
      floorN = 0; calm = 0; failed = false; holdUntil = 0; lastUp = -1e9; pace = Math.min(1 / 12, avg);
      if (falling && topScale > dprScale && avg > topAvg * 0.9) { dprScale = topScale; dprDirty = true; warm = 30; downHold = now + downBack; downBack = Math.min(240000, downBack * 2); }
      falling = false; floorSeen = true;
    }
    return;
  }
  floorN = 0;
  if (slow) {
    if (cpuBound) { pace = Math.min(1 / 12, avg); calm = 0; return; }   // accept the pace the processor manages and keep the sharpness
    if (now < downHold && avg < pace * 1.6) { calm = 0; return; }       // a lower resolution was no help a moment ago
    if (!falling) { falling = true; topScale = dprScale; topAvg = avg; }
    if (now - lastUp < 6000) { failed = true; failPos.copy(cp); backoff = Math.min(60000, backoff * 2); holdUntil = now + backoff; }
    dprScale = Math.max(0.5, dprScale * (avg > pace * 1.8 ? 0.8 : 0.89)); calm = 0; dprDirty = true; warm = 30;
  } else {
    falling = false;
    if (avg < pace * 1.05 && dprScale < 1 && now > holdUntil && !ctx.introOn && ctx.state !== 'run') {      // never step up in the middle of the opening or a build replay
      if (++calm >= 3) { calm = 0; dprScale = Math.min(1, dprScale * 1.1); lastUp = now; dprDirty = true; warm = 30; }
    } else calm = 0;
  }
}
