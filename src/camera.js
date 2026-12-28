// Camera moves: smooth flights, keyboard flying (W A S D, Q / E, Shift), zoom / north / plan-view buttons.
import { THREE, ctx, clamp, emit } from './core.js';
import { HOME } from './engine.js';

const v = new THREE.Vector3(), mf = new THREE.Vector3(), mr = new THREE.Vector3(), UPV = new THREE.Vector3(0, 1, 0);
const ease = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
export const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
let fl = null;

export function flyTo(p1, l1, dur = 2.2, after) {
  emit('flystart');
  const { cam, ctl } = ctx; ctl.autoRotate = false;
  fl = { t0: performance.now(), d: (reduceMotion ? Math.min(dur, 0.35) : dur) * 1000, p0: cam.position.clone(), p1: p1.clone(), l0: ctl.target.clone(), l1: l1.clone(), after };
  ctx.flying = true; ctl.enabled = false;
}
export function flyStep() {
  if (!ctx.flying) return;
  const { cam, ctl } = ctx, t = (performance.now() - fl.t0) / fl.d, w = ease(Math.min(1, t));
  cam.position.lerpVectors(fl.p0, fl.p1, w);
  cam.position.y += Math.sin(Math.PI * w) * Math.min(220, fl.p0.distanceTo(fl.p1) * 0.10);     // a gentle arc on long hops
  v.lerpVectors(fl.l0, fl.l1, w); cam.lookAt(v);
  if (t >= 1) {
    ctx.flying = false; ctl.enabled = true; cam.position.copy(fl.p1); ctl.target.copy(fl.l1); ctl.update();
    const a = fl.after; fl = null; if (a) a();
  }
}
export function cancelFly() {
  if (!ctx.flying) return;
  const { cam, ctl } = ctx; ctx.flying = false; ctl.enabled = true; fl = null;
  cam.getWorldDirection(v); const d = v.y < -0.05 ? clamp(-cam.position.y / v.y, 30, 4000) : 400;
  ctl.target.copy(cam.position).addScaledVector(v, d); if (ctl.target.y < 0) ctl.target.y = 0; ctl.update();
}
/** frame one building: keep the current compass bearing, come down to a three-quarter view */
export function flyToPoint(x, y, z, size, dur = 2.2, after) {
  const { cam } = ctx, l1 = new THREE.Vector3(x, y, z);
  let hx = cam.position.x - x, hz = cam.position.z - z; const hl = Math.hypot(hx, hz);
  if (hl < 1) { hx = 0.55; hz = 0.83; } else { hx /= hl; hz /= hl; }
  const dist = Math.max(120, size * 3.4) * (ctx.fitScale ? ctx.fitScale() : 1);     // phones show the map in a smaller window: stand further back
  flyTo(new THREE.Vector3(x + hx * dist * 0.80, y + dist * 0.60, z + hz * dist * 0.80), l1, dur, after);
}
export function goHome() { flyTo(HOME, new THREE.Vector3(0, 0, 0), 1.6); }
export function zoomBy(f) {
  const { cam, ctl } = ctx; if (ctx.flying || ctx.touring) return;
  v.subVectors(cam.position, ctl.target); const d = clamp(v.length() * f, ctl.minDistance, ctl.maxDistance);
  flyTo(ctl.target.clone().addScaledVector(v.normalize(), d), ctl.target.clone(), 0.35);
}
/** current bearing in degrees: 0 = looking north, 90 = looking west */
export function bearing() { const { cam, ctl } = ctx; return Math.atan2(cam.position.x - ctl.target.x, cam.position.z - ctl.target.z) * 180 / Math.PI; }
export function northUp() {
  const { cam, ctl } = ctx; if (ctx.flying || ctx.touring) return;
  v.subVectors(cam.position, ctl.target); const h = Math.hypot(v.x, v.z);
  flyTo(new THREE.Vector3(ctl.target.x, cam.position.y, ctl.target.z + h), ctl.target.clone(), 0.6);
}
/** switch between straight-down plan view and the tilted 3D view */
export function isPlan() { const { cam, ctl } = ctx; v.subVectors(cam.position, ctl.target); return Math.hypot(v.x, v.z) < v.length() * 0.12; }
export function togglePlan() {
  const { cam, ctl } = ctx; if (ctx.flying || ctx.touring) return;
  v.subVectors(cam.position, ctl.target); const d = v.length(), h = Math.hypot(v.x, v.z), plan = h < d * 0.12;
  let hx = h > 1e-3 ? v.x / h : 0, hz = h > 1e-3 ? v.z / h : 1;
  const pol = plan ? 0.92 : 0.02;       // polar angle from straight up
  flyTo(new THREE.Vector3(ctl.target.x + hx * d * Math.sin(pol), ctl.target.y + d * Math.cos(pol), ctl.target.z + hz * d * Math.sin(pol)), ctl.target.clone(), 0.7);
}

// ---- keyboard flying
const keys = {};
addEventListener('keydown', e => { if (/INPUT|TEXTAREA|SELECT/.test((e.target && e.target.tagName) || '') || e.metaKey || e.ctrlKey || e.altKey) return; keys[e.key.toLowerCase()] = true; });
addEventListener('keyup', e => { keys[e.key.toLowerCase()] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
export function moveStep(dt) {
  if (ctx.touring || ctx.flying || ctx.introOn) return;
  const f = (keys.w || keys.arrowup ? 1 : 0) - (keys.s || keys.arrowdown ? 1 : 0), sd = (keys.d || keys.arrowright ? 1 : 0) - (keys.a || keys.arrowleft ? 1 : 0), u = (keys.e || keys.pageup ? 1 : 0) - (keys.q || keys.pagedown ? 1 : 0);
  if (!f && !sd && !u) return;
  const { cam, ctl } = ctx; ctl.autoRotate = false;
  const sp = Math.max(40, cam.position.distanceTo(ctl.target)) * (keys.shift ? 2.2 : 0.9) * dt;
  cam.getWorldDirection(mf); mf.y = 0; if (mf.lengthSq() < 1e-4) { mf.set(0, 1, 0).applyQuaternion(cam.quaternion); mf.y = 0; }      // looking straight down: screen-up is forward
  mf.normalize(); mr.crossVectors(mf, UPV);
  mf.multiplyScalar(f * sp).add(mr.multiplyScalar(sd * sp)); mf.y += u * sp;
  cam.position.add(mf); ctl.target.add(mf);
  if (ctl.target.y < 0) ctl.target.y = 0; if (cam.position.y < 2) cam.position.y = 2;
}
