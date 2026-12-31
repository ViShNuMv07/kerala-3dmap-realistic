// Names on the map: neighbourhoods, streets (turned to follow the road), parks, well-known places from the map data,
// the sea, and the owner's own labels. Labels are plain DOM elements projected every frame; a light collision
// pass keeps them from piling up.
import { THREE, $, STATE, MAP, ctx, P, nameOf, esc, on } from './core.js';
import { ROADS } from './geo.js';
import { AREAS, wetAt } from './ground.js';
import { roofAt, rayHit } from './buildings.js';
import { glyph } from './icons.js';
import { flyToPoint } from './camera.js';
import { isPhone, setPanel } from './ui.js';

let LB = [], frame = 0;
const AUTO = [];
function autoLabels() {
  // streets: the longest stretches of every named road, a few per name, well apart
  const byName = new Map();
  for (const r of ROADS) {
    if (r.nm < 0 || r.path) continue;
    const p = r.pts, n = p.length / 2; let L = 0; const cum = [0];
    for (let i = 1; i < n; i++) { L += Math.hypot(p[i * 2] - p[i * 2 - 2], p[i * 2 + 1] - p[i * 2 - 1]); cum.push(L); }
    if (L < 60) continue;
    let j = 0; while (j < n - 2 && cum[j + 1] < L / 2) j++;
    const t = (L / 2 - cum[j]) / ((cum[j + 1] - cum[j]) || 1), dx = p[j * 2 + 2] - p[j * 2], dz = p[j * 2 + 3] - p[j * 2 + 1], dl = Math.hypot(dx, dz) || 1;
    const o = { L, x: p[j * 2] + dx * t, z: p[j * 2 + 1] + dz * t, dx: dx / dl, dz: dz / dl, main: r.main, y: r.ys ? r.ys[j] + 2 : 1.5 };
    let a = byName.get(r.nm); if (!a) byName.set(r.nm, a = []); a.push(o);
  }
  for (const [nm, arr] of byName) {
    arr.sort((a, b) => b.L - a.L); const kept = [];
    for (const o of arr) { if (kept.length >= 4) break; if (kept.some(k => Math.hypot(k.x - o.x, k.z - o.z) < 420)) continue; kept.push(o); AUTO.push({ kind: 'street', name: nameOf(nm), x: o.x, z: o.z, y: o.y, dx: o.dx, dz: o.dz, pri: (o.main ? 30 : 10) + Math.min(20, o.L / 40) }); }
  }
  // neighbourhoods, and the sea
  for (const [nm, x, z, pri] of MAP.pl) AUTO.push({ kind: 'area', name: nameOf(nm), x, z, y: 14, pri: pri + 8, far: 4200 });
  for (const [x, z] of [[-3560, -3000], [-2650, -4350], [-4500, -1500]]) if (wetAt(x, z) === 1) AUTO.push({ kind: 'sea', name: 'Arabian Gulf', x, z, y: 0, pri: 95, far: 9000 });       // one of them at a time
  // parks and grounds
  const seen = new Set();
  for (const a of AREAS) {
    if (a.nm < 0 || !['park', 'garden', 'stadium', 'pitch', 'ground', 'wood', 'cemetery', 'water'].includes(a.kind)) continue;
    const k = nameOf(a.nm).toLowerCase().replace(/\s+/g, ''); if (seen.has(k)) continue; seen.add(k);
    AUTO.push({ kind: 'place', cat: 'park', name: nameOf(a.nm), x: a.cx, z: a.cz, y: 12, pri: 40 + Math.min(45, Math.sqrt(a.area) / 9), far: a.area > 60000 ? 6000 : a.area > 9000 ? 2600 : 1200 });
  }
  // landmarks
  for (const p of MAP.p) {
    if (p[1] < 0) continue; const rank = p[4];
    AUTO.push({ kind: 'poi', cat: MAP.pc[p[0]], name: nameOf(p[1]), x: p[2], z: p[3], y: 0, pri: rank, far: rank >= 60 ? 6000 : rank >= 45 ? 2400 : rank >= 30 ? 1300 : 700 });
  }
}

export function buildLabels() {
  const box = $('labels'); box.textContent = ''; LB = [];
  const S = STATE.set || {}, mine = [];
  const add = o => {
    const plain = o.kind === 'street' || o.kind === 'area' || o.kind === 'sea', el = document.createElement(plain ? 'div' : 'button'); el.className = 'lbl ' + (plain ? o.kind : 'place') + (o.own ? ' own' : '');
    if (plain) el.textContent = o.name;
    else { el.type = 'button'; el.tabIndex = -1; el.innerHTML = '<i class="pg ' + (o.cat || 'place') + '">' + glyph(o.cat || 'place') + '</i><span>' + esc(o.name) + '</span>'; el.onclick = () => { flyToPoint(o.x, o.z, roofAt(o.x, o.z), 70, 1.8); if (isPhone()) setPanel(false); }; }
    box.appendChild(el); o.el = el; o.vis = false; o.w = o.kind === 'sea' ? 190 : o.kind === 'area' ? o.name.length * 10.5 : Math.min(230, o.name.length * 6.6 + (o.kind === 'street' ? 8 : 30)); o.h = 20;
    if (!plain && !o.y) o.y = roofAt(o.x, o.z) + 9;
    LB.push(o);
  };
  for (const c of STATE.labels || []) {
    if (!(c.type === 'street' ? S.streets : S.places)) continue;
    const q = P(c.lon, c.lat), o = { kind: c.type === 'street' ? 'street' : 'place', own: true, cat: 'place', name: c.name, x: q[0], z: q[1], y: c.type === 'street' ? 1.5 : 0, pri: 200, far: 9000, dx: 1, dz: 0 };
    if (o.kind === 'street') {            // lie along the nearest road
      let bd = 60; for (const a of AUTO) { if (a.kind !== 'street') continue; const d = Math.hypot(a.x - o.x, a.z - o.z); if (d < bd) { bd = d; o.dx = a.dx; o.dz = a.dz; } }
      for (const r of ROADS) { if (r.path) continue; const p = r.pts; for (let i = 2; i < p.length; i += 2) { const ax = p[i - 2], az = p[i - 1], dx = p[i] - ax, dz = p[i + 1] - az, l2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((o.x - ax) * dx + (o.z - az) * dz) / l2)), d = Math.hypot(o.x - ax - dx * t, o.z - az - dz * t); if (d < bd) { bd = d; const l = Math.sqrt(l2); o.dx = dx / l; o.dz = dz / l; } } }
    }
    mine.push(o);
  }
  const norm = s => s.toLowerCase().replace(/\(.*?\)/g, '').replace(/[^a-z0-9]+/g, '');
  const same = (m, a) => {
    if (a.kind === 'sea' || (m.kind === 'street') !== (a.kind === 'street')) return false;
    const d = Math.hypot(m.x - a.x, m.z - a.z), nm = norm(m.name), na = norm(a.name);
    if (a.kind === 'street') return nm === na;
    return d < 45 || (d < 160 && nm.length > 3 && na.length > 3 && (nm.includes(na.slice(0, 8)) || na.includes(nm.slice(0, 8))));
  };
  for (const a of AUTO) {
    if (a.kind === 'street' ? !S.streets : a.kind === 'poi' ? S.pois === false : !S.places) continue;
    if (mine.some(m => same(m, a))) continue;      // the owner's own label wins over the map's label for the same thing
    add(Object.assign({}, a));
  }
  for (const m of mine) add(m);
  LB.sort((a, b) => b.pri - a.pri);
  const list = $('lbllist');
  if (list) list.innerHTML = (STATE.labels || []).map(c => '<div class="lr"><span class="li"><b>' + esc(c.name) + '</b><span class="lm">' + (c.type === 'place' ? 'Popular place' : 'Street') + '</span></span><span class="lb"><button type="button" data-i="' + c.id + '" aria-label="Delete label" title="Delete">\u2715</button></span></div>').join('') || '<p class="m">No labels of your own yet.</p>';
}

const v = new THREE.Vector3(), v2 = new THREE.Vector3();
const used = [], UI = ['panel', 'brand', 'actions', 'tools', 'timebar', 'cntbox'];
// A name behind a tower stays off the picture. The line of sight is tested again once the view has moved a little, a few
// names at a time, those that matter most first.
let tests = 0;
function hidden(b) {
  const c = ctx.cam.position, d = b.d; if ((b.kind === 'area' || b.kind === 'sea') && c.y - b.y > d * 0.2) return false;       // names of whole areas lie over the roofs when seen from above
  if (b.o && Math.abs(c.x - b.o[0]) + Math.abs(c.y - b.o[1]) + Math.abs(c.z - b.o[2]) < 0.5 + d * 0.012) return b.occ;
  if (tests <= 0) return b.occ !== false;
  tests--; b.o = [c.x, c.y, c.z]; return b.occ = !!rayHit(c.x, c.y, c.z, (b.x - c.x) / d, (b.y - c.y) / d, (b.z - c.z) / d, d - 12);
}
function clash(x, y, w, h) { for (const u of used) if (Math.abs(u[0] - x) < (u[2] + w) / 2 + 6 && Math.abs(u[1] - y) < (u[3] + h) / 2 + 4) return true; used.push([x, y, w, h]); return false; }
export function labelStep() {
  if (!LB.length) return;
  const cam = ctx.cam, W = innerWidth, H = innerHeight, cp = cam.position;
  const live = !ctx.touring && !ctx.introOn && ctx.state === 'done' && ctx.labelsOn !== false;
  const decide = frame++ % 6 === 0;
  if (decide) {
    used.length = 0; for (const id of UI) { const e = $(id); if (!e) continue; const r = e.getBoundingClientRect(); if (r.width > 0 && r.height > 0) used.push([r.left + r.width / 2, r.top + r.height / 2, r.width, r.height]); }
    for (const e of $('tags').children) { if (!e._on) continue; const r = e.getBoundingClientRect(); used.push([r.left + r.width / 2, r.top + r.height / 2 + 6, r.width, r.height + 12]); }     // price tags come first: names step aside
    const said = new Set(); tests = 40;
    let nP = 0, nS = 0, nA = 0, nSea = 0; const maxA = isPhone() ? 4 : 9, maxP = isPhone() ? 14 : 30, maxS = isPhone() ? 10 : 22, camH = cp.y;
    for (const b of LB) {
      let want = false;
      if (live) {
        const d = Math.hypot(b.x - cp.x, b.y - cp.y, b.z - cp.z); b.d = d;
        if (b.kind === 'street' ? d < (b.own ? 1600 : 950) && nS < maxS && camH < 900 : b.kind === 'area' ? d < b.far && d > 260 && camH > 90 && nA < maxA : b.kind === 'sea' ? !nSea && d < b.far && camH > 60 : d < b.far && nP < maxP && !said.has(b.name)) {
          v.set(b.x, b.y, b.z).project(cam);
          if (v.z < 1 && Math.abs(v.x) < 0.98 && Math.abs(v.y) < 0.96) {
            const sx = (v.x * 0.5 + 0.5) * W, sy = (-v.y * 0.5 + 0.5) * H;
            if (sx - b.w / 2 > 4 && sx + b.w / 2 < W - 4 && !hidden(b) && !clash(sx, sy, b.w, b.kind === 'street' ? 26 : b.h)) { want = true; if (b.kind !== 'street') said.add(b.name); if (b.kind === 'street') nS++; else if (b.kind === 'area') nA++; else if (b.kind === 'sea') nSea++; else nP++; }
          }
        }
      }
      if (want !== b.vis) { b.vis = want; b.el.classList.toggle('on', want); }
    }
  }
  for (const b of LB) {
    if (!b.vis) continue;
    v.set(b.x, b.y, b.z).project(cam);
    if (v.z > 1) { b.vis = false; b.el.classList.remove('on'); continue; }
    const sx = (v.x * 0.5 + 0.5) * W, sy = (-v.y * 0.5 + 0.5) * H;
    if (b.kind === 'street') {
      v2.set(b.x + b.dx * 25, b.y, b.z + b.dz * 25).project(cam);
      let a = Math.atan2(-(v2.y - v.y) * H, (v2.x - v.x) * W) * 180 / Math.PI; if (a > 90) a -= 180; else if (a < -90) a += 180;
      b.el.style.transform = 'translate(' + sx.toFixed(1) + 'px,' + sy.toFixed(1) + 'px) translate(-50%,-50%) rotate(' + a.toFixed(1) + 'deg)';
    } else b.el.style.transform = 'translate(' + sx.toFixed(1) + 'px,' + sy.toFixed(1) + 'px) translate(-50%,-50%)';
  }
}
/** visible labels as screen rectangles (for the video recorder) */
export function labelRects() { return LB.filter(b => b.vis).map(b => ({ r: b.el.getBoundingClientRect(), t: b.name, kind: b.kind })); }
export function initLabels() { autoLabels(); buildLabels(); on('labels', () => {}); }
