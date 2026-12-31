// Renderer, camera, map-style controls, shadow frustum that follows the view, adaptive resolution.
import { THREE, U, ctx, TIER, clamp, EXT, emit } from './core.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { initAtmo } from './atmo.js';
import { makePipe, dropPipe, sizePipe, renderPipe, pipe, SAMPLES } from './post.js';
import { initReflect, readyMaps, envStep, mirrorStep, farShadowStep } from './reflect.js';

export const HOME = new THREE.Vector3(720, 610, 2260), HOME_AT = new THREE.Vector3(-20, 190, -40);
const MAXDPR = TIER >= 2 ? 2 : TIER === 1 ? 1.5 : 1.25;
let dprScale = 1, topDpr = 1, able = 0, canHDR = true, fixed = false;      // able: how many million pixels this graphics chip draws in time, as far as known
const v = new THREE.Vector3();

export function initEngine() {
  // (on the higher levels the picture is already smoothed when it reaches the canvas, see post.js)
  const renderer = new THREE.WebGLRenderer({ antialias: TIER < 2, powerPreference: 'high-performance', stencil: false });
  // neutral tone mapping keeps the colours of sky, sand and glass true; only what is brighter than the screen is rolled off.
  // The lighter levels are drawn straight to the screen, so the grading that post.js does for the others rides along with it.
  if (TIER < 2) {
    const src = THREE.ShaderChunk.tonemapping_pars_fragment, was = 'vec3 CustomToneMapping( vec3 color ) { return color; }';
    THREE.ShaderChunk.tonemapping_pars_fragment = src.replace(was, 'vec3 CustomToneMapping(vec3 color){vec3 c=NeutralToneMapping(color);c=mix(c,c*c*(3.0-2.0*c),0.34);float y=dot(c,vec3(0.2126,0.7152,0.0722));return clamp(mix(vec3(y),c,1.16),0.0,1.0);}');
    renderer.toneMapping = src.includes(was) ? THREE.CustomToneMapping : THREE.NeutralToneMapping;
  } else renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.shadowMap.autoUpdate = false;
  renderer.domElement.id = 'gl';
  canHDR = renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float');   // without float targets everything is drawn straight to the screen
  fixed = canHDR && TIER >= 2;
  // start high-density screens at a resolution most GPUs can hold (the higher levels measure it, see findRes); adapt() raises it again where there is headroom
  dprScale = guess();
  document.body.insertBefore(renderer.domElement, document.body.firstChild);
  // Phones take the graphics context away from tabs left in the background. three.js rebuilds everything when it comes
  // back, but the shadow map is only drawn on request here, so ask for it; if it does not come back, offer a reload.
  let lostT = 0; const cv = renderer.domElement;
  cv.addEventListener('webglcontextlost', () => { cv.style.visibility = 'hidden'; clearTimeout(lostT); lostT = setTimeout(() => emit('gllost', true), 2500); });
  cv.addEventListener('webglcontextrestored', () => { cv.style.visibility = ''; clearTimeout(lostT); dropPipe(); readyMaps(); at.e = 0; ctx.shadowDirty = true; emit('gllost', false); });

  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(42, innerWidth / innerHeight, 2, 40000);
  cam.position.copy(HOME);
  const ctl = new OrbitControls(cam, renderer.domElement);
  ctl.enableDamping = true; ctl.dampingFactor = 0.09; ctl.screenSpacePanning = false;
  ctl.maxPolarAngle = Math.PI * 0.485; ctl.minDistance = 25; ctl.maxDistance = 7000; ctl.zoomToCursor = true;
  ctl.rotateSpeed = 0.55; ctl.zoomSpeed = 1.1; ctl.autoRotateSpeed = 0.5;
  Object.assign(ctx, { renderer, scene, cam, ctl, shadowDirty: true });
  setDragMode('move');
  setRes(true);
  initAtmo(scene); initReflect(); readyMaps();
  addEventListener('resize', resize); watchScreen();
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
export function setPx() { U.uPx.value = U.uRes.value.y / (2 * Math.tan(ctx.cam.fov * Math.PI / 360)); }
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
/** no more pixels than a 4K screen has, whatever the size of the window: more cannot be told apart */
const most = () => Math.sqrt(8.3e6 / (innerWidth * innerHeight));
/** pixels of the canvas per CSS pixel */
const ratio = () => Math.min(devicePixelRatio || 1, MAXDPR, fixed ? most() : 9);
const guess = () => Math.min(1, Math.sqrt((TIER === 1 ? 2.2e6 : TIER === 0 ? 1.4e6 : 1.9e6) / (innerWidth * innerHeight)) / ratio());
/** picks the resolution for the window as it is now, from what the chip has been seen to manage. With a lot to spare the
    picture is drawn larger than the screen: nothing smooths edges, leaves and window grids better. */
function fitScreen() {
  const full = innerWidth * innerHeight * ratio() ** 2 / 1e6, s = Math.sqrt(able / full), big = Math.min(1.5, 2 / ratio(), Math.sqrt(8.3 / full));
  topDpr = s >= 1.25 && big >= 1.25 ? (s >= 1.5 && big >= 1.5 ? 1.5 : 1.25) : 1; dprScale = s > 1 ? topDpr : Math.max(0.5, s);
}
/** The size of the picture that is drawn (U.uRes). On the higher levels the canvas always has the full resolution of the
    screen and only the buffers of post.js follow dprScale, whose last pass enlarges the picture: resizing a canvas stops the
    page for up to a tenth of a second, resizing the buffers is not noticeable. all: the window has changed as well. */
function setRes(all) {
  const r = ctx.renderer, low = Math.min(0.6, most() / 2), d = Math.max(low, Math.min(ratio() * dprScale, most())), c = fixed ? Math.max(low, ratio()) : d; dprDirty = false;
  if (all) { const s = r.domElement.style; s.width = innerWidth + 'px'; s.height = innerHeight + 'px'; }
  if (all || c !== r.getPixelRatio()) r.setDrawingBufferSize(innerWidth, innerHeight, c);
  U.uRes.value.set(Math.max(1, Math.floor(innerWidth * d)), Math.max(1, Math.floor(innerHeight * d)));
  sizePipe(); setPx();
}
function resize() {
  const { cam } = ctx; if (!(innerWidth * innerHeight > 0)) return;
  cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); off.dirty = true;
  warm = Math.min(warm, 30); fAcc = cAcc = fN = 0;                      // the stutter while a window edge is dragged says nothing about the graphics chip
  if (fixed) { if (able > 0) fitScreen(); else dprScale = guess(); }
  setRes(true);
}
/** the window was moved to a screen with another pixel density: that alone is not reported as a change of size */
function watchScreen() { const m = matchMedia(`(resolution: ${devicePixelRatio}dppx)`); if (m.addEventListener) m.addEventListener('change', () => { resize(); watchScreen(); }, { once: true }); }
// A new resolution can empty the canvas. adapt() runs after the frame has been drawn, so doing it there would hand the
// browser an empty canvas for one frame, seen as a flash of the page background. It is only noted there, and done here at
// the start of the next frame, right before that frame is drawn.
let dprDirty = false;
/** Things that are not in the opening view (close-up trees, roof machinery, parked cars ...) are drawn once as well, a single
    copy of each: the graphics chip only finishes its work on a shader when something is drawn with it, and doing that at the
    first close look at a street made the picture stand still for half a second. */
function drawAllOnce() {
  const seen = new Set(), undo = [];
  ctx.scene.traverse(o => {
    if (!(o.isMesh || o.isPoints || o.isLine)) return; const g = o.geometry;
    const k = [].concat(o.material).map(m => m.uuid).join() + Object.keys(g.attributes) + !!g.index + !!o.isInstancedMesh + !!o.instanceColor; if (seen.has(k)) return; seen.add(k);
    undo.push([o, o.visible, o.frustumCulled, o.count]); o.visible = true; o.frustumCulled = false; if (o.isInstancedMesh && o.count > 1) o.count = 1;
  });
  ctx.shadowDirty = true; render(); if (fixed) { mirrorStep(U.uRes.value.x, U.uRes.value.y, true); renderPipe(1); }      // the water mirror, and the steps that are only used after dark
  for (const [o, v, f, c] of undo) { o.visible = v; o.frustumCulled = f; if (o.isInstancedMesh) o.count = c; }
  ctx.shadowDirty = true;
}
/** Times a few frames of the opening view behind the loading screen and picks the resolution at which this graphics chip
    keeps up with the screen, instead of guessing one and correcting it before the visitor's eyes. What a frame costs grows
    with its pixels, and the part that does not (corners, shadows) is worth about 0.9 million of them. Coming out of rest a
    chip is up to 1.6 times quicker for a moment than it can keep up, so of the 16 ms of a frame only 9 are planned with;
    adapt() finds the rest. */
function findRes() {
  const r = ctx.renderer, gl = r.getContext(), px = new Uint8Array(4), full = innerWidth * innerHeight * ratio() ** 2 / 1e6, now = U.uRes.value.x * U.uRes.value.y / 1e6;
  const time = n => { const t = performance.now(); for (let i = 0; i < n; i++) render(); r.setRenderTarget(null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return (performance.now() - t) / n; };      // reading a pixel back waits until everything is drawn
  if (!(full > 0)) return;                                              // opened in a frame that is not shown yet: resize() follows
  time(1); let ms = time(1); if (ms < 60) ms = Math.min(ms, time(4), time(4)); if (!(ms > 0.5)) return;      // (a browser that hides the clock)
  const mp = budget => budget / ms * (now + 0.9) - 0.9; able = mp(9);
  if (mp(11.5) < full / 4) { pace = own = 1 / 30; floorSeen = true; able = mp(18); }          // 60 frames a second are out of reach even at half the resolution: an even 30 with a sharper picture
  able = Math.max(0.3, able); fitScreen(); setRes();
}
/** Before the first visible frame: compile every shader for the path this tier draws through and draw the city once
    behind the loading screen, so geometry, textures and the shadow map are already on the GPU when the map appears.
    stock: puts out what belongs into the view (trees and small things by distance, traffic). */
export async function warmUp(stock) {
  const r = ctx.renderer;
  if (fixed) { makePipe(); r.setRenderTarget(pipe().hdr); }
  try { await Promise.race([r.compileAsync(ctx.scene, ctx.cam), new Promise(res => setTimeout(res, 6000))]); } catch (e) { /* compiled on first use instead */ }
  r.setRenderTarget(null);
  try { sunFollow(); render(); if (TIER > 0) drawAllOnce(); stock(); envStep(true); if (fixed) findRes(); render(); } catch (e) { console.warn('warm-up', e); }
}
/** Lay the shadow map over what the camera is looking at. It is given some room to spare and stays where it is until the
    view comes close to its edge, so most frames can use it again as it is; when the sun moves it is redrawn every other frame. */
const SPAN = [280, 360, 470, 610, 790, 1030, 1340, 1740, 2260, 2940, 3400], at = { x: 1e9, z: 1e9, e: 0, dir: new THREE.Vector3(), n: 0 };
export function sunFollow() {
  const { sun, cam, ctl } = ctx; let ext, tx, tz;
  const MAXE = 2700, d = U.uSunDir.value;
  if (ctx.touring || ctx.flying || ctx.introOn) { cam.getWorldDirection(v); ext = clamp(cam.position.y * 1.3, 300, MAXE); tx = cam.position.x + v.x * ext * 0.4; tz = cam.position.z + v.z * ext * 0.4; }
  else { const t = ctl.target; ext = clamp(cam.position.distanceTo(t) * 1.05, 230, MAXE); tx = t.x; tz = t.z; }
  at.n++;
  const turned = at.dir.dot(d) < 0.99999998 && at.n >= 2, out = Math.max(Math.abs(tx - at.x), Math.abs(tz - at.z)) + ext > at.e, loose = at.e > ext * 1.9;
  if (!turned && !out && !loose) return;
  if (out || loose) { at.e = SPAN.find(e => e >= ext * 1.18) || SPAN[SPAN.length - 1]; const tex = 2 * at.e / sun.shadow.mapSize.x; at.x = Math.round(tx / tex) * tex; at.z = Math.round(tz / tex) * tex; }
  // towers up to 830 m must not be cut off on the side of the sun, however low it stands
  const e = at.e, sc = sun.shadow.camera, sy = Math.max(d.y, 0.08), D = Math.ceil((e * 1.45 + Math.min(850 / sy, 4200)) / 100) * 100;
  U.uShR.value.x = D + e * 1.6 + 200; U.uShR.value.y = 2 * e; sc.left = -e; sc.right = e; sc.top = e; sc.bottom = -e; sc.near = 1; sc.far = 1 + U.uShR.value.x; sc.updateProjectionMatrix();
  sun.target.position.set(at.x, 0, at.z); sun.position.set(at.x, 0, at.z).addScaledVector(d, D); sun.target.updateMatrixWorld();
  at.dir.copy(d); at.n = 0; ctx.shadowDirty = true;
}
export function keepInBounds() {
  const t = ctx.ctl.target, m = 350;
  const nx = clamp(t.x, EXT[0] - m, EXT[2] + m), nz = clamp(t.z, EXT[1] - m, EXT[3] + m);
  if (nx !== t.x || nz !== t.z) { ctx.cam.position.x += nx - t.x; ctx.cam.position.z += nz - t.z; t.x = nx; t.z = nz; }
  // a flight to a tower looks at the middle of it; once the visitor drags on across the map the view comes back to the ground
  const a = ctx.aim, y = a && a.y > 0 && Math.hypot(t.x - a.x, t.z - a.z) < 40 + a.y * 0.5 ? a.y : 0;
  if (t.y !== y && !ctx.flying && !ctx.touring) { t.y += (y - t.y) * 0.08; if (Math.abs(t.y - y) < 0.01) t.y = y; }
  if (ctx.cam.position.y < 1.6) ctx.cam.position.y = 1.6;
}
export function render(scene, cam) {
  const r = ctx.renderer;
  if (dprDirty) setRes();
  if (scene) { r.toneMappingExposure = 0.8; r.render(scene, cam); return; }             // the intro globe, drawn plainly (atmo.js sets the exposure again in every frame)
  const c = ctx.cam, near = clamp(c.position.y * 0.04, 0.6, 28);
  if (Math.abs(near - c.near) > 0.05) { c.near = near; c.updateProjectionMatrix(); }
  applyOffset();
  if (ctx.shadowDirty || ctx.state === 'run') { r.shadowMap.needsUpdate = true; ctx.shadowDirty = false; }
  const lamp = U.uLamp.value, usePipe = canHDR && (TIER >= 2 || (TIER === 1 && lamp > 0.02));
  if (usePipe) {
    if (!pipe()) makePipe();
    if (TIER >= 2) { const need = r.shadowMap.needsUpdate; r.shadowMap.needsUpdate = false; farShadowStep(); if (ctx.sun.shadow.map) { if (!ctx.off.env) envStep(false); if (!ctx.off.mirror) mirrorStep(U.uRes.value.x, U.uRes.value.y); else U.uMirrorOn.value = 0; } r.shadowMap.needsUpdate = need; }
    renderPipe(lamp);
  }
  else r.render(ctx.scene, c);
}
/** Dynamic resolution: give up some internal resolution when the frame rate falls about a fifth under what the screen
    can show (a tenth where a step costs nothing, see setRes), and take it back when the picture is locked to the display again. A step up that proves too much is undone
    and retried later, sooner if the view has changed (a street costs far less to draw than the whole city).
    "pace" is the frame time this device can actually reach: 1/60 s normally, but 1/30 s on a phone whose browser caps the
    frame rate to save power, and whatever a weak processor manages. Chasing 60 a second there would only blur the picture. */
let fAcc = 0, cAcc = 0, fN = 0, warm = 0, calm = 0, holdUntil = 0, backoff = 4000, lastUp = -1e9, failed = false;
let pace = 1 / 60, own = 1 / 60, screenPace = 0, floorN = 0, falling = false, topScale = 1, topAvg = 0, downHold = 0, downBack = 30000, floorSeen = false, slowN = 0, told = false;
const failPos = new THREE.Vector3(), cad = [];
let lastAvg = 0, lastCpu = 0;
/** read-only view of the resolution control, for the tests */
export const drs = () => ({ scale: dprScale, top: topDpr, ratio: U.uRes.value.x / innerWidth, samples: SAMPLES, pace, screenPace, lastAvg, lastCpu, floorSeen, slowN, told, hold: Math.max(0, downHold - performance.now()) });
/** called while only the globe is on screen: with next to nothing to draw, the frame time is the display's own rhythm */
export function cadence(raw) {
  if (cad.length >= 36 || !(raw > 0.004) || raw > 0.2 || document.hidden) return;
  cad.push(raw);
  if (cad.length >= 16) { const s = cad.slice().sort((a, b) => a - b); screenPace = s[Math.floor(s.length * 0.3)]; pace = clamp(Math.max(screenPace, own), 1 / 60, 1 / 24); }
}
/** another resolution, from the next frame on; up: a trial, which says nothing yet about what the chip manages at most */
function step(s, up) { const c = (s * ratio()) ** 2 * innerWidth * innerHeight / 1e6; able = up ? Math.max(able, c) : c; dprScale = s; dprDirty = true; calm = 0; warm = fixed ? 48 : 30; }      // warm: frames to skip after a change; resizing a canvas stirs up more than resizing the buffers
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
  const slow = avg > pace * (fixed ? 1.1 : 1.23);
  if (slow && dprScale <= 0.5) {
    // Lowest resolution and still behind: accept the pace this device manages. If a quarter of the pixels made it no
    // quicker, resolution was never the brake (a capped frame rate, a weak processor): hand the sharpness straight back
    // and leave it alone for a while. Otherwise the steps below climb to the highest resolution that keeps this pace.
    if (++floorN >= 2) {
      floorN = 0; calm = 0; failed = false; holdUntil = 0; lastUp = -1e9; pace = Math.min(1 / 12, avg);
      if (falling && topScale > dprScale && avg > topAvg * 0.9) { step(topScale); downHold = now + downBack; downBack = Math.min(240000, downBack * 2); }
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
    step(dprScale > 1 ? 1 : Math.max(0.5, dprScale * (avg > pace * 1.8 ? 0.8 : avg > pace * 1.3 || !fixed ? 0.89 : 0.935)));
  } else {
    falling = false;
    if (avg < pace * 1.05 && dprScale < topDpr && now > holdUntil && !ctx.introOn && ctx.state !== 'run') {      // never step up in the middle of the opening or a build replay
      if (++calm >= (fixed ? 2 : 3)) { step(dprScale >= 1 ? topDpr : Math.min(1, dprScale * (fixed ? 1.07 : 1.1)), true); lastUp = now; }
    } else calm = 0;
  }
}
