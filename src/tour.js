// The 20-second guided flight (high view, Civil Lines, the cathedral, a drive down a street, back up)
// and the video recorder that saves what is on screen, captions and labels included.
import { THREE, $, ctx, P, clamp, sm, on } from './core.js';
import { B, buildingAt, roofAt } from './buildings.js';
import { getRoutes } from './traffic.js';
import { setPx } from './engine.js';
import { finishBuild } from './anim.js';
import { cancelFly, reduceMotion } from './camera.js';
import { toast, isAdmin, syncOffset, closePops, setPanel, isPhone } from './ui.js';
import { icon } from './icons.js';
import { labelRects } from './labels.js';
import { tagRects, cancelPick } from './listings.js';

const TOUR_T = 20, HZ = 60, BASE_FOV = 42;
const CPT = P(81.8266, 25.4512);          // All Saints Cathedral
const CAPS_A = [[0, 'High above Kerala'], [2.5, 'Civil Lines downtown'], [7, 'All Saints Cathedral (Patthar Girja)'], [11, 'Down the street, Civil Lines'], [16.5, 'Rising for a last wide view']];
const CAPS_B = [[0, 'High above Kerala'], [2.5, 'Civil Lines downtown'], [7.4, 'Down the street, Civil Lines'], [13.3, 'All Saints Cathedral (Patthar Girja)'], [17.6, 'Rising for a last wide view']];
let CAPS = CAPS_A;
let path = null, t0 = 0, from = null, capNow = '', capA = 0;

function capAt(t) {
  let i = 0; while (i < CAPS.length - 1 && CAPS[i + 1][0] <= t) i++;
  const a = CAPS[i][0], b = i < CAPS.length - 1 ? CAPS[i + 1][0] : TOUR_T;
  return [CAPS[i][1], Math.max(0, Math.min(1, (t - a) / 0.6) * Math.min(1, (b - t) / 0.5))];
}

/** how far can a camera travel from (x,z) along (dx,dz) before it would enter a building? */
function freeRun(x, z, dx, dz, max) {
  for (let d = 0; d <= max; d += 4) {
    const px = x + dx * d, pz = z + dz * d;
    if (buildingAt(px, pz) >= 0 || buildingAt(px - dz * 3.5, pz + dx * 3.5) >= 0 || buildingAt(px + dz * 3.5, pz - dx * 3.5) >= 0) return d;
  }
  return max;
}
/** a straight stretch of a main road close to the cathedral, to drive down */
function findStreet() {
  let best = null, bs = -1e9;
  for (const R of getRoutes()) {
    const p = R.p, n = R.n;
    for (let i = 0; i < n - 1; i++) {
      const x = p[i * 2], z = p[i * 2 + 1], dc = Math.hypot(x - CPT[0], z - CPT[1]);
      if (dc > 750 || R.y[i] > 0.5) continue;
      for (const dir of [1, -1]) {
        // heading over the next 45 m, then how long the road stays on that line
        let j = i, len = 0, ok = true;
        while (len < 45) { const k = j + dir; if (k < 0 || k >= n) { ok = false; break; } len += Math.hypot(p[k * 2] - p[j * 2], p[k * 2 + 1] - p[j * 2 + 1]); j = k; }
        if (!ok) continue;
        let dx = p[j * 2] - x, dz = p[j * 2 + 1] - z; const dl = Math.hypot(dx, dz); if (dl < 20) continue; dx /= dl; dz /= dl;
        let straight = dl, k = j, flat = true;
        for (;;) {
          const m = k + dir; if (m < 0 || m >= n) break;
          const rx = p[m * 2] - x, rz = p[m * 2 + 1] - z, along = rx * dx + rz * dz, lat = Math.abs(rx * dz - rz * dx);
          if (lat > 4.5 || along < straight) break;
          if (R.y[m] > 0.5) { flat = false; break; }
          straight = along; k = m;
        }
        if (straight < 110) continue;
        const F = Math.min(straight, freeRun(x, z, dx, dz, 420)), Bk = freeRun(x, z, -dx, -dz, 160);
        if (F < 110) continue;
        const s = Math.min(F, 300) + Math.min(Bk, 120) * 0.6 - dc * 0.45 + (flat ? 0 : -40) + Math.min(R.hw[i], 9) * 6;
        if (s > bs) { bs = s; best = { ox: x, oz: z, dx, dz, F, B: Bk }; }
      }
    }
  }
  if (best) return best;
  // fallback: look for any open line near the cathedral
  for (let a = 0; a < 16; a++) {
    const dx = Math.cos(a * Math.PI / 8), dz = Math.sin(a * Math.PI / 8);
    for (let r = 0; r < 400; r += 40) {
      const x = CPT[0] + dx * r, z = CPT[1] + dz * r; if (buildingAt(x, z) >= 0) continue;
      const F = freeRun(x, z, dx, dz, 300), Bk = freeRun(x, z, -dx, -dz, 150);
      if (F > bs) { bs = F; best = { ox: x, oz: z, dx, dz, F, B: Bk }; }
    }
  }
  return best || { ox: CPT[0], oz: CPT[1], dx: 1, dz: 0, F: 60, B: 20 };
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
  const S = findStreet(), { ox, oz, dx, dz } = S;
  const k = clamp((S.B - 8) / 110, 0.15, 1);
  const at = (d, y) => [ox + dx * d, y, oz + dz * d];
  let church = null; for (const b of B) if (b.cathedral) { church = b; break; }
  let K;
  if (church && Math.hypot(church.cx - ox, church.cz - oz) < 420 && (church.cx - ox) * dx + (church.cz - oz) * dz < -30) {
    // the street runs straight up to the cathedral: come down onto it, drive toward the tower, then climb round it
    const Ls = clamp(S.F * 0.6, 60, 150), cx = church.cx, cz = church.cz, C = y => [cx, y, cz];
    const sg = (-dz * cx + dx * cz) >= 0 ? -1 : 1, nx = -dz * sg, nz = dx * sg;          // the side that faces the city centre
    const side = (d, lat, y) => [cx + dx * d + nx * lat, y, cz + dz * d + nz * lat];
    K = [[0, [200, 760, 520], [0, 40, 0]], [2.5, [-150, 640, 220], [-700, 20, -150]],
      [6.2, at(Ls + 250, 150), at(Ls, 8)], [8.2, at(Ls + 105, 40), at(Ls - 25, 6)], [9.6, at(Ls + 34, 9.5), at(Ls - 55, 5)],
      [10.6, at(Ls, 3.6), at(Ls - 75, 5)], [13.4, at(8, 3.6), C(15)],
      [15.3, side(52, 58, 44), C(22)], [17.3, side(-135, 80, 150), C(10)], [18.6, side(-265, 60, 300), C(10)], [20, side(-430, 40, 500), side(250, 0, 0)]];
    CAPS = CAPS_B;
  } else {
    const Ls = clamp(S.F * 0.6, 40, 100), sg = (dz * ox - dx * oz) >= 0 ? 1 : -1, bp = at(Ls + 70, 20), mid = [bp[0] - dz * sg * 450, 20, bp[2] + dx * sg * 450];
    K = [[0, [200, 760, 520], [0, 40, 0]], [2.5, [-150, 640, 220], [-700, 20, -150]], [7, at(-300, 280), [ox, 12, oz]], [9, at(-110 * k, 70), at(40, 8)], [10.5, at(-35 * k, 14), at(60, 5)],
      [12, at(5, 3.6), at(75, 4.5)], [15, at(Ls, 3.6), at(Ls + 75, 5)], [17.5, at(Ls + 70, 160), mid], [20, at(Ls + 240, 560), [0, 30, 0]]];
    CAPS = CAPS_A;
  }
  const n = TOUR_T * HZ + 1; let pos = new Float32Array(n * 3), look = new Float32Array(n * 3);
  for (let i = 0, s = 0; i < n; i++) {
    const t = i / HZ; while (s < K.length - 2 && K[s + 1][0] <= t) s++;
    const a = K[s], b = K[s + 1], u = clamp((t - a[0]) / (b[0] - a[0]), 0, 1);
    for (let c = 0; c < 3; c++) { pos[i * 3 + c] = a[1][c] + (b[1][c] - a[1][c]) * u; look[i * 3 + c] = a[2][c] + (b[2][c] - a[2][c]) * u; }
  }
  for (let r = 0; r < 3; r++) { pos = box(pos, n, 120); look = box(look, n, 180); }
  // never fly through a roof
  let fixed = false;
  for (let i = 0; i < n; i++) { const y = pos[i * 3 + 1]; if (y < 45) { const r = roofAt(pos[i * 3], pos[i * 3 + 2]); if (r > 0 && y < r + 6) { pos[i * 3 + 1] = r + 6; fixed = true; } } }
  if (fixed) { const y = new Float32Array(n * 3); for (let i = 0; i < n; i++) y[i * 3 + 1] = pos[i * 3 + 1]; let ys = box(y, n, 60); ys = box(ys, n, 60); for (let i = 0; i < n; i++) pos[i * 3 + 1] = Math.max(pos[i * 3 + 1], ys[i * 3 + 1]); }
  return { pos, look, n };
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
  const d = fwd.y < -0.05 ? clamp(-cam.position.y / fwd.y, 30, 4000) : 400;
  ctl.target.copy(cam.position).addScaledVector(fwd, d); if (ctl.target.y < 0) ctl.target.y = 0;
  ctl.enabled = true; ctl.update(); ctx.shadowDirty = true;
  capA = 0; $('cap').classList.remove('show');
  $('tour').innerHTML = icon('tour') + '<span>Tour</span>';
  syncOffset();
}
/** jump to a moment of the tour (used when checking the camera path) */
export function seekTour(t) { t0 = performance.now() - t * 1000; if (!path) path = buildTour(); const i = Math.round(t * HZ) * 3; return { p: Array.from(path.pos.slice(i, i + 3)).map(Math.round), l: Array.from(path.look.slice(i, i + 3)).map(Math.round) }; }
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
  rc = document.createElement('canvas'); rc.width = Math.round(gl.clientWidth * scale / 2) * 2; rc.height = Math.round(gl.clientHeight * scale / 2) * 2; rx = rc.getContext('2d');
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
  const a = document.createElement('a'); a.href = saveUrl; a.download = 'kerala-tour.' + saveExt; document.body.appendChild(a); a.click(); a.remove();
  recLabel('idle'); toast('Saved kerala-tour.' + saveExt + ' to your downloads.', 5000);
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
  if (reduceMotion) $('tour').title = 'A 20 second flight over the city';
}
