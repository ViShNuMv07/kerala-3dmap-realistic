// The guided flight (high over Downtown, round the Burj Khalifa, low over the lake with its fountain, close past the tower,
// along Sheikh Zayed Road to the Museum of the Future, up for a last wide view) and the video recorder that saves what is on
// screen, captions and labels included.
import { THREE, $, MAP, ctx, dec, nameOf, clamp, sm, on } from './core.js';
import { roofAt } from './buildings.js';
import { getRoutes } from './traffic.js';
import { setPx } from './engine.js';
import { finishBuild } from './anim.js';
import { cancelFly, reduceMotion } from './camera.js';
import { toast, isAdmin, syncOffset, closePops, setPanel, isPhone } from './ui.js';
import { icon } from './icons.js';
import { labelRects } from './labels.js';
import { tagRects, cancelPick } from './listings.js';

const TOUR_T = 52, HZ = 60, BASE_FOV = 42, RAD = Math.PI / 180;
const MUSEUM = (() => { const r = dec(MAP.lm.museum), c = [0, 0]; for (let i = 0; i < r.length; i++) c[i & 1] += r[i] * 2 / r.length; return c; })();      // the middle of the Museum of the Future
let CAPS = [];
let path = null, t0 = 0, from = null, capNow = '', capA = 0;

function capAt(t) {
  let i = 0; while (i < CAPS.length - 1 && CAPS[i + 1][0] <= t) i++;
  const a = CAPS[i][0], b = i < CAPS.length - 1 ? CAPS[i + 1][0] : TOUR_T;
  return [CAPS[i][1], Math.max(0, Math.min(1, (t - a) / 0.6) * Math.min(1, (b - t) / 0.5))];
}

/** the lanes of Sheikh Zayed Road that lead north-east past the towers: at(d, y) is the point d metres along, counted from the
    interchange at the Financial Centre; dM = how far along the Museum of the Future stands */
function highway() {
  const A = [-250, -985]; let best = null, bl = 0;
  for (const R of getRoutes()) {
    let l = 0; for (let i = 1; i < R.n; i++) { const x = R.p[i * 2], z = R.p[i * 2 + 1], dx = x - R.p[i * 2 - 2], dz = z - R.p[i * 2 - 1]; if (dx > 0 && dz < 0 && x > A[0] && x < MUSEUM[0] && z < A[1] && z > MUSEUM[1] - 200 && nameOf(R.nm[i]) === 'Sheikh Zayed Road') l += Math.hypot(dx, dz); }
    if (l > bl) { bl = l; best = R; }
  }
  const P = best && bl > 900 ? Array.from(best.p.subarray ? best.p.subarray(0, best.n * 2) : best.p.slice(0, best.n * 2)) : [-250, -985, -27, -1365, 304, -1895, 588, -2352, 1036, -3068], n = P.length / 2, D = [0];
  for (let i = 1; i < n; i++) D.push(D[i - 1] + Math.hypot(P[i * 2] - P[i * 2 - 2], P[i * 2 + 1] - P[i * 2 - 1]));
  const near = ([x, z]) => { let b = 1e9, d = 0; for (let i = 1; i < n; i++) { const ax = P[i * 2 - 2], az = P[i * 2 - 1], ex = P[i * 2] - ax, ez = P[i * 2 + 1] - az, t = clamp(((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1), 0, 1), q = Math.hypot(x - ax - ex * t, z - az - ez * t); if (q < b) { b = q; d = D[i - 1] + (D[i] - D[i - 1]) * t; } } return d; };
  const d0 = near(A), dM = near(MUSEUM) - d0;
  return { dM, found: bl > 900, at: (d, y) => { const q = clamp(d + d0, 0, D[n - 1]); let i = 1; while (i < n - 1 && D[i] < q) i++; const t = (q - D[i - 1]) / (D[i] - D[i - 1] || 1); return [P[i * 2 - 2] + (P[i * 2] - P[i * 2 - 2]) * t, y, P[i * 2 - 1] + (P[i * 2 + 1] - P[i * 2 - 1]) * t]; } };
}

function box(a, n, w) {              // moving average over w samples, three numbers per sample
  const o = new Float32Array(a.length), h = w >> 1;
  for (let c = 0; c < 3; c++) {
    let s = 0; for (let i = -h; i <= h; i++) s += a[clamp(i, 0, n - 1) * 3 + c];
    for (let i = 0; i < n; i++) { o[i * 3 + c] = s / (2 * h + 1); s += a[clamp(i + h + 1, 0, n - 1) * 3 + c] - a[clamp(i - h, 0, n - 1) * 3 + c]; }
  }
  return o;
}
function buildTour() {
  const R = highway(), { at, dM } = R, M = [MUSEUM[0], 38, MUSEUM[1]], O = [0, 0];
  /** a point on a circle: bearing in degrees (0 = east, 90 = south), distance, height */
  const round = (c, a, r, y) => [c[0] + Math.cos(a * RAD) * r, y, c[1] + Math.sin(a * RAD) * r];
  const K = [[0, [900, 760, 2480], [0, 220, 0]], [5, [620, 640, 1180], [0, 430, 0]],
    [8, round(O, 50, 560, 600), [0, 500, 0]], [11, round(O, 12, 455, 465), [0, 430, 0]], [13.8, round(O, -20, 420, 260), [10, 240, 40]],
    [16.4, [345, 112, -30], [120, 40, 190]], [18.6, [300, 54, 205], [70, 40, 185]], [20.6, [165, 50, 360], [50, 60, 180]], [22.8, [44, 14, 412], [30, 150, 120]], [25, [-4, 14, 365], [0, 280, 40]],
    [27.2, [-118, 70, 205], [-30, 300, -40]], [29.4, [-135, 165, -120], [-130, 90, -600]], [31.4, [-205, 150, -600], at(150, 20)],
    [33.4, at(60, 46), at(330, 22)], [35.2, at(230, 25), at(480, 24)], [41.4, at(dM - 190, 24), at(dM + 20, 30)], [43.4, at(dM - 30, 30), M], [45.6, at(dM + 95, 42), M],
    [47.6, at(dM + 270, 120), M], [49.6, at(dM + 560, 300), [520, 70, -2000]], [TOUR_T, [1080, 540, -3230], [200, 130, -900]]];
  CAPS = [[0, 'High above Downtown Dubai'], [6, 'Round the Burj Khalifa'], [15, 'Burj Lake and the Dubai Fountain'], [26.6, 'Close past the tower'], [32.4, 'Along Sheikh Zayed Road'], [42.0, 'The Museum of the Future'], [47.8, 'Rising for a last wide view']];
  const n = TOUR_T * HZ + 1; let pos = new Float32Array(n * 3), look = new Float32Array(n * 3);
  for (let i = 0, s = 0; i < n; i++) {
    const t = i / HZ; while (s < K.length - 2 && K[s + 1][0] <= t) s++;
    const a = K[s], b = K[s + 1], u = clamp((t - a[0]) / (b[0] - a[0]), 0, 1);
    for (let c = 0; c < 3; c++) { pos[i * 3 + c] = a[1][c] + (b[1][c] - a[1][c]) * u; look[i * 3 + c] = a[2][c] + (b[2][c] - a[2][c]) * u; }
  }
  for (let r = 0; r < 3; r++) { pos = box(pos, n, 120); look = box(look, n, 180); }
  // never fly through a roof or brush past a wall
  let fixed = 0;
  for (let i = 0; i < n; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2], w = y < 14 ? 3 : 14; if (y > 700) continue; let r = roofAt(x, z);
    for (let q = 0; q < 6; q++) r = Math.max(r, roofAt(x + Math.cos(q * 1.0472) * w, z + Math.sin(q * 1.0472) * w));
    if (r > 0 && y < r + 6) { pos[i * 3 + 1] = r + 6; fixed++; }
  }
  if (fixed) { const y = new Float32Array(n * 3); for (let i = 0; i < n; i++) y[i * 3 + 1] = pos[i * 3 + 1]; let ys = box(y, n, 60); ys = box(ys, n, 60); for (let i = 0; i < n; i++) pos[i * 3 + 1] = Math.max(pos[i * 3 + 1], ys[i * 3 + 1]); }
  return { pos, look, n, fixed, road: R.found };
}

const pv = new THREE.Vector3(), lv = new THREE.Vector3(), fwd = new THREE.Vector3();
export function startTour() {
  if (ctx.touring) { endTour(false); return; }
  if (ctx.introOn) return;
  closePops(); cancelPick(true); cancelFly(); finishBuild();
  if (!path) path = buildTour();
  const { cam, ctl } = ctx; ctl.autoRotate = false; ctl.enabled = false;
  cam.getWorldDirection(fwd);
  from = { p: cam.position.clone(), l: cam.position.clone().addScaledVector(fwd, 400), fov: cam.fov };
  t0 = performance.now(); ctx.touring = true; document.body.classList.add('touring');
  if (isPhone()) setPanel(false);
  syncOffset();
  $('tour').innerHTML = icon('stop') + '<span>Stop tour</span>';
}
export function endTour(done) {
  if (!ctx.touring) return;
  const { cam, ctl } = ctx; ctx.touring = false; document.body.classList.remove('touring');
  cam.fov = BASE_FOV; cam.updateProjectionMatrix(); setPx();
  cam.getWorldDirection(fwd);
  const d = fwd.y < -0.05 ? clamp(-cam.position.y / fwd.y, 30, 4000) : 400; ctx.aim = null;
  ctl.target.copy(cam.position).addScaledVector(fwd, d); if (ctl.target.y < 0) ctl.target.y = 0;
  ctl.enabled = true; ctl.update(); ctx.shadowDirty = true;
  capA = 0; $('cap').classList.remove('show');
  $('tour').innerHTML = icon('tour') + '<span>Tour</span>';
  syncOffset();
}
/** jump to a moment of the tour (used when checking the camera path) */
export const tourPath = () => path || (path = buildTour());
export function seekTour(t) { t0 = performance.now() - t * 1000; tourPath(); const i = Math.round(t * HZ) * 3; return { p: Array.from(path.pos.slice(i, i + 3)).map(Math.round), l: Array.from(path.look.slice(i, i + 3)).map(Math.round) }; }
export function tourStep() {
  if (!ctx.touring) return;
  const t = (performance.now() - t0) / 1000;
  if (t >= TOUR_T) { endTour(true); return; }
  const { cam } = ctx, f = t * HZ, i = Math.min(path.n - 2, Math.floor(f)), u = f - i, P0 = path.pos, L0 = path.look;
  pv.set(P0[i * 3] + (P0[i * 3 + 3] - P0[i * 3]) * u, P0[i * 3 + 1] + (P0[i * 3 + 4] - P0[i * 3 + 1]) * u, P0[i * 3 + 2] + (P0[i * 3 + 5] - P0[i * 3 + 2]) * u);
  lv.set(L0[i * 3] + (L0[i * 3 + 3] - L0[i * 3]) * u, L0[i * 3 + 1] + (L0[i * 3 + 4] - L0[i * 3 + 1]) * u, L0[i * 3 + 2] + (L0[i * 3 + 5] - L0[i * 3 + 2]) * u);
  if (t < 1.5) { const w = sm(t / 1.5); pv.lerpVectors(from.p, pv, w); lv.lerpVectors(from.l, lv, w); }
  cam.position.copy(pv); cam.lookAt(lv);
  const fov = BASE_FOV + 14 * (1 - Math.min(1, pv.y / 300));
  if (Math.abs(fov - cam.fov) > 0.02) { cam.fov = fov; cam.updateProjectionMatrix(); setPx(); }
  const c = capAt(t); capNow = c[0]; capA = c[1];
  const el = $('cap'); if (el.textContent !== capNow) el.textContent = capNow;
  el.style.opacity = capA.toFixed(3); el.classList.toggle('show', capA > 0.01);
}

// ---------------------------------------------------------------- video recording
let rec = null, recState = 'idle', chunks = [], rc = null, rx = null, saveUrl = null, saveExt = 'webm';
const MIMES = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'];
function recLabel(state) { recState = state; $('rec').innerHTML = (state === 'on' ? icon('stop') + '<span>Stop recording</span>' : state === 'save' ? icon('download') + '<span>Save video</span>' : icon('rec') + '<span>Record</span>'); $('rec').classList.toggle('live', state === 'on'); }
function startRec() {
  if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) { toast('This browser cannot record video. Try Chrome, Edge or Firefox on a computer.'); return; }
  const gl = ctx.renderer.domElement, scale = Math.min(1, 1280 / gl.clientWidth);
  rc = document.createElement('canvas'); rc.width = Math.round(gl.clientWidth * scale / 2) * 2; rc.height = Math.round(gl.clientHeight * scale / 2) * 2; rx = rc.getContext('2d'); rx.imageSmoothingQuality = 'high';
  const mime = MIMES.find(m => MediaRecorder.isTypeSupported(m)) || '';
  try { rec = new MediaRecorder(rc.captureStream(30), Object.assign({ videoBitsPerSecond: 6e6 }, mime ? { mimeType: mime } : {})); } catch (e) { rec = null; toast('Recording could not start in this browser.'); return; }
  chunks = []; saveExt = /mp4/.test(rec.mimeType || mime) ? 'mp4' : 'webm';
  rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
  rec.onstop = () => {
    const blob = new Blob(chunks, { type: (rec && rec.mimeType) || mime || 'video/webm' }); rec = null; rc = null; rx = null;
    if (saveUrl) URL.revokeObjectURL(saveUrl);
    saveUrl = URL.createObjectURL(blob); recLabel('save'); toast('Recording ready. Press Save video.', 6000);
  };
  rec.start(500); recLabel('on');
  toast('Recording started. Move the camera freely, or press Tour. Then press Stop recording.', 6000);
}
function stopRec() { if (rec && rec.state !== 'inactive') rec.stop(); }
function save() {
  if (!saveUrl) return;
  const a = document.createElement('a'); a.href = saveUrl; a.download = 'dubai-tour.' + saveExt; document.body.appendChild(a); a.click(); a.remove();
  recLabel('idle'); toast('Saved dubai-tour.' + saveExt + ' to your downloads.', 5000);
}
function pill(x, y, w, h, r) { rx.beginPath(); rx.moveTo(x + r, y); rx.arcTo(x + w, y, x + w, y + h, r); rx.arcTo(x + w, y + h, x, y + h, r); rx.arcTo(x, y + h, x, y, r); rx.arcTo(x, y, x + w, y, r); rx.closePath(); }
/** copy the finished frame to the recording canvas and draw the captions, labels and price tags over it */
export function drawRec() {
  if (!rec || !rx) return;
  const W = rc.width, H = rc.height, gl = ctx.renderer.domElement;
  rx.globalAlpha = 1; rx.drawImage(gl, 0, 0, W, H);
  const k = W / gl.clientWidth;
  rx.textAlign = 'center'; rx.textBaseline = 'middle';
  for (const l of labelRects()) {
    const cx = (l.r.left + l.r.width / 2) * k, cy = (l.r.top + l.r.height / 2) * k;
    rx.font = (l.kind === 'street' ? '600 ' + Math.round(11 * k) : '600 ' + Math.round(12 * k)) + 'px sans-serif';
    rx.lineWidth = 3 * k; rx.strokeStyle = 'rgba(12,16,24,0.78)'; rx.strokeText(l.t, cx, cy);
    rx.fillStyle = l.kind === 'street' ? 'rgba(232,236,242,0.92)' : '#ffffff'; rx.fillText(l.t, cx, cy);
  }
  for (const t of tagRects()) {
    const x = t.r.left * k, y = t.r.top * k, w = t.r.width * k, h = t.r.height * k;
    rx.fillStyle = t.sel ? '#f2b84b' : 'rgba(16,20,28,0.88)'; pill(x, y, w, h, h / 2); rx.fill();
    rx.font = '700 ' + Math.round(12 * k) + 'px sans-serif'; rx.fillStyle = t.sel ? '#14181f' : '#ffffff'; rx.fillText(t.t, x + w / 2, y + h / 2 + 0.5);
  }
  if (ctx.touring && capA > 0.01 && capNow) {
    rx.globalAlpha = capA; rx.font = '600 ' + Math.round(H * 0.034) + 'px sans-serif';
    const tw = rx.measureText(capNow).width, ph = H * 0.07, pw = tw + H * 0.07, x = (W - pw) / 2, y = H * 0.82;
    rx.fillStyle = 'rgba(10,14,24,0.72)'; pill(x, y, pw, ph, ph / 2); rx.fill();
    rx.fillStyle = '#ffffff'; rx.fillText(capNow, W / 2, y + ph / 2 + 1); rx.globalAlpha = 1;
  }
}

export function initTour() {
  $('tour').onclick = startTour;
  $('rec').onclick = () => { if (!isAdmin()) return; if (recState === 'on') stopRec(); else if (recState === 'save') save(); else startRec(); };
  on('flystart', () => { if (ctx.touring) endTour(false); });
  addEventListener('keydown', e => { if (e.key === 'Escape' && ctx.touring) endTour(false); });
  ctx.renderer.domElement.addEventListener('pointerdown', () => { if (ctx.touring) endTour(false); });
  ctx.renderer.domElement.addEventListener('wheel', () => { if (ctx.touring) endTour(false); }, { passive: true });
  if (reduceMotion) $('tour').title = 'A ' + TOUR_T + ' second flight over the city';
}
