// Camera moves: smooth flights, keyboard flying (W A S D, Q / E, Shift), zoom / north / plan-view buttons.
import { THREE, ctx, clamp, emit } from './core.js';
import { HOME, HOME_AT } from './engine.js';
import { roofAt } from './buildings.js';

const v = new THREE.Vector3(), mf = new THREE.Vector3(), mr = new THREE.Vector3(), UPV = new THREE.Vector3(0, 1, 0);
const ease = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
export const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
let fl = null;

export function flyTo(p1, l1, dur = 2.2, after) {
  emit('flystart');
  const { cam, ctl } = ctx; ctl.autoRotate = false;
  fl = { t0: performance.now(), d: (reduceMotion ? Math.min(dur, 0.35) : dur) * 1000, p0: cam.position.clone(), p1: p1.clone(), l0: ctl.target.clone(), l1: l1.clone(), after };
  ctx.flying = true; ctl.enabled = false; ctx.aim = l1.clone();          // engine.js keeps the view at this height until the visitor moves on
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
  const { cam, ctl } = ctx; ctx.flying = false; ctl.enabled = true; fl = null; ctx.aim = null;
  cam.getWorldDirection(v); const d = v.y < -0.05 ? clamp(-cam.position.y / v.y, 30, 4000) : 400;
  ctl.target.copy(cam.position).addScaledVector(v, d); if (ctl.target.y < 0) ctl.target.y = 0; ctl.update();
}
/** frame one building (top: height of its roof): come down to a three-quarter view, from the side the camera is on or the
    nearest one to it where no other tower stands in the way */
export function flyToPoint(x, z, top = 0, size = 60, dur = 2.2, after) {
  const { cam } = ctx, tall = clamp((top - 30) / 90, 0, 1), y = top > 30 ? top * 0.42 : Math.min(top, 25) * 0.5, l1 = new THREE.Vector3(x, y, z);
  const dist = Math.max(120, size * 3.4, top * 1.72) * (ctx.fitScale ? ctx.fitScale() : 1);     // phones show the map in a smaller window: stand further back
  const out = dist * (0.80 + 0.10 * tall), up = dist * (0.60 - 0.18 * tall), a0 = Math.hypot(cam.position.x - x, cam.position.z - z) < 1 ? 0.98 : Math.atan2(cam.position.z - z, cam.position.x - x);
  let best = a0, bs = 1e9;
  for (const k of [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6]) {
    const a = a0 + k * Math.PI / 6, ux = Math.cos(a), uz = Math.sin(a); let s = 0;
    for (let d = Math.max(20, size * 0.62); d < out; d += 10) { const r = roofAt(x + ux * d, z + uz * d), t = d / out; for (const h of [0.30, 0.85]) if (r > 4 + top * h + (y + up - top * h) * t) s++; }
    if (roofAt(x + ux * out, z + uz * out) > y + up - 8) s += 60;
    if (s < bs) { bs = s; best = a; if (!s) break; }
  }
  flyTo(new THREE.Vector3(x + Math.cos(best) * out, y + up, z + Math.sin(best) * out), l1, dur, after);
}
export function goHome() { flyTo(HOME, HOME_AT, 1.6); }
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
  ctx.aim = null; if (ctl.target.y < 0) ctl.target.y = 0; if (cam.position.y < 2) cam.position.y = 2;
}
