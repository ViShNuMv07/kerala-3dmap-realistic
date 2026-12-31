// Listings: filters, the list, floating price tags, the detail card with photos, nearby places and
// the WhatsApp inquiry, and picking a building on the map.
import { THREE, $, STATE, MAP, ctx, esc, emit, on, LL, nameOf } from './core.js';
import { B, groups, setHot, pickAt, buildingAt, roofAt } from './buildings.js';
import { AREAS } from './ground.js';
import { risen, finishBuild } from './anim.js';
import { flyToPoint, reduceMotion } from './camera.js';
import { icon, glyph } from './icons.js';
import { toast, isAdmin, showDetail, showTab, setPanel, setSheetLabel, isPhone, closePops } from './ui.js';

export const F = { min: 0, max: 1000, beds: 0, q: '', sort: 'new' };
let PMAX = 1e6, sel = null, pickFor = null, hoverId = null;
const hot = new Map(), tagEls = new Map();

const CUR = 'AED\u00a0', short = (x, u) => CUR + (x >= 100 ? x.toFixed(0) : x >= 10 ? x.toFixed(1) : x.toFixed(2)).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '') + u;
/** prices in dirhams: AED 1.25M, AED 850K, AED 9,500 */
export const fmtP = v => {
  if (v >= 999.5e6) return short(v / 1e9, 'B');
  if (v >= 999500) return short(v / 1e6, 'M');
  if (v >= 1e4) return short(v / 1e3, 'K');
  return CUR + Math.round(v).toLocaleString('en-US');
};
export const fullP = v => CUR + Math.round(v).toLocaleString('en-US');
const UNIT = { k: 1e3, thousand: 1e3, m: 1e6, mn: 1e6, mil: 1e6, mio: 1e6, million: 1e6, b: 1e9, bn: 1e9, billion: 1e9 };
/** "1.25M", "850k", "AED 2,400,000", "2.4 million" -> dirhams; a unit it does not know is an error, not a price of 85 dirhams */
export function parsePrice(s) {
  const m = String(s).toLowerCase().replace(/[,\u00a0]|aed|dhs?\.?|dirhams?/g, ' ').replace(/(\d) (?=\d{3}\b)/g, '$1').match(/(\d+(?:\.\d+)?|\.\d+)\s*([a-z]*)/); if (!m) return NaN;
  const v = parseFloat(m[1]), u = m[2]; return !u ? v : UNIT[u] ? v * UNIT[u] : v >= 1e4 ? v : NaN;
}
export function touch() { ctx.dirty = true; document.body.classList.add('dirty'); }
const all = () => STATE.listings;
export const byId = id => all().find(l => l.id === id);
const placed = l => l.bi != null && !!B[l.bi];
const inFilter = l => l.price >= F.min / 1000 * PMAX - 1 && (F.max >= 1000 || l.price <= F.max / 1000 * PMAX + 1)
  && (!F.beds || (F.beds >= 4 ? (l.beds || 0) >= 4 : (l.beds || 0) === F.beds))
  && (!F.q || ((l.address || '') + ' ' + (l.text || '') + ' ' + (l.type || '')).toLowerCase().includes(F.q));
export const visL = l => placed(l) && inFilter(l);
const filtered = () => F.min > 0 || F.max < 1000 || F.beds || F.q;
const facts = l => { const a = []; if (l.beds) a.push(l.beds + ' bed'); if (l.baths) a.push(l.baths + ' bath'); if (l.area) a.push(Number(l.area).toLocaleString('en-US') + ' sq ft'); if (l.type) a.push(esc(l.type)); return a; };
export const selected = () => sel;

export function refresh() {
  const LS = all(), adm = isAdmin();
  const mx = LS.reduce((a, l) => Math.max(a, l.price || 0), 0); PMAX = Math.max(1e6, Math.ceil(mx / 1e6) * 1e6);
  $('pf').textContent = F.min <= 0 && F.max >= 1000 ? 'Any price' : F.min <= 0 ? 'Up to ' + fmtP(F.max / 1000 * PMAX) : F.max >= 1000 ? fmtP(F.min / 1000 * PMAX) + ' and above' : fmtP(F.min / 1000 * PMAX) + ' \u2013 ' + fmtP(F.max / 1000 * PMAX);
  $('ptrack').style.left = F.min / 10 + '%'; $('ptrack').style.right = (100 - F.max / 10) + '%';
  if (sel != null && !byId(sel)) { sel = null; showDetail(false); }
  // gold on every listed building, brighter on the one that is open
  const want = new Map();
  for (const l of LS) { if (!placed(l)) continue; if (l.id === sel) want.set(l.bi, 2); else if (inFilter(l) && !want.has(l.bi)) want.set(l.bi, 1); }
  for (const bi of [...hot.keys()]) if (!want.has(bi)) { setHot(bi, 0); hot.delete(bi); }
  for (const [bi, v] of want) if (hot.get(bi) !== v) { setHot(bi, v); hot.set(bi, v); }
  // price tags
  const box = $('tags'); box.textContent = ''; tagEls.clear();
  for (const l of LS) {
    if (!placed(l)) continue;
    const el = document.createElement('button'); el.type = 'button'; el.className = 'tag' + (l.id === sel ? ' sel' : ''); el.textContent = fmtP(l.price);
    el.setAttribute('aria-label', fmtP(l.price) + ', ' + l.address); el.style.display = 'none'; el.onclick = () => openCard(l.id, true);
    box.appendChild(el); tagEls.set(l.id, el);
  }
  // the list
  const shown = LS.filter(l => (placed(l) ? inFilter(l) : adm));
  if (F.sort === 'plh') shown.sort((a, b) => a.price - b.price); else if (F.sort === 'phl') shown.sort((a, b) => b.price - a.price); else shown.sort((a, b) => b.id - a.id);
  if (adm) shown.sort((a, b) => (placed(a) ? 1 : 0) - (placed(b) ? 1 : 0));
  const nPlaced = LS.filter(placed).length, nShown = shown.filter(placed).length;
  const label = nPlaced === 0 ? 'No properties yet' : (filtered() ? nShown + ' of ' + nPlaced : nPlaced) + (nPlaced === 1 ? ' property' : ' properties');
  setSheetLabel(label);
  $('llist').innerHTML = shown.map(l => {
    const f = facts(l), ok = placed(l), th = l.photos && l.photos[0];
    return '<div class="lr' + (l.id === sel ? ' on' : '') + (ok ? '' : ' un') + '" data-i="' + l.id + '"' + (ok ? ' role="button" tabindex="0"' : '') + '>'
      + '<span class="th">' + (th ? '<img src="' + esc(th) + '" alt="" loading="lazy">' : icon('build')) + '</span>'
      + '<span class="li"><b>' + fmtP(l.price) + '</b><span class="la">' + esc(l.address) + '</span>' + (ok ? (f.length ? '<span class="lm">' + f.join(' \u00b7 ') + '</span>' : '') : '<span class="lm warn">Not on the map yet</span>') + '</span>'
      + (adm ? '<span class="lb">' + (ok ? '' : '<button type="button" data-a="place" title="Click its building on the map">Place</button>') + '<button type="button" data-a="edit" title="Edit" aria-label="Edit">' + icon('edit') + '</button><button type="button" data-a="del" title="Delete" aria-label="Delete">' + icon('trash') + '</button></span>' : '')
      + '</div>';
  }).join('') || (nPlaced && filtered()
    ? '<div class="empty"><p>Nothing matches these filters.</p><button type="button" class="btn" id="fclear">Clear filters</button></div>'
    : '<div class="empty"><p>' + (adm ? 'No listings yet. Add the first one under Manage.' : 'No properties are listed yet. Please check back soon.') + '</p></div>');
  const fc = $('fclear'); if (fc) fc.onclick = clearFilters;
  emit('listings');
}
export function clearFilters() {
  F.min = 0; F.max = 1000; F.beds = 0; F.q = ''; $('pmin').value = 0; $('pmax').value = 1000; $('q').value = '';
  for (const b of $('beds').children) b.classList.toggle('on', b.dataset.b === '0');
  refresh();
}

// ---- nearby places (straight-line distances)
const NEAR = [['transit', 'Station'], ['hospital', 'Hospital'], ['school', 'School'], ['shopping', 'Shopping'], ['bank', 'Bank'], ['cinema', 'Cinema']];
const fmtD = d => (d < 950 ? Math.max(10, Math.round(d / 10) * 10) + ' m' : (d / 1000).toFixed(1) + ' km');
function nearby(b) {
  const out = [];
  for (const [cat, what] of NEAR) {
    const ci = MAP.pc.indexOf(cat); let best = null, bd = 4000;
    for (const p of MAP.p) { if (p[0] !== ci || p[1] < 0) continue; const d = Math.hypot(p[2] - b.cx, p[3] - b.cz); if (d < bd) { bd = d; best = p; } }
    if (best) out.push({ cat, what, name: nameOf(best[1]), d: bd, x: best[2], z: best[3] });
  }
  let bp = null, bd = 4000;
  for (const a of AREAS) { if (a.nm < 0 || !['park', 'garden', 'stadium'].includes(a.kind) || a.area < 3000) continue; const d = Math.hypot(a.cx - b.cx, a.cz - b.cz); if (d < bd) { bd = d; bp = a; } }
  if (bp) out.push({ cat: 'park', what: 'Park', name: nameOf(bp.nm), d: bd, x: bp.cx, z: bp.cz });
  return out.sort((p, q) => p.d - q.d).slice(0, 6);
}

// ---- detail card
function waLink(l, name) {
  const n = (STATE.wa || '').replace(/\D/g, ''); if (!n) return '';
  const msg = 'Hi, I am interested in this property: ' + l.address + ' (' + fullP(l.price) + (l.beds ? ', ' + l.beds + ' bed' : '') + '). ' + (name ? 'My name is ' + name + '. ' : '') + 'Please share more details.';
  return 'https://wa.me/' + n + '?text=' + encodeURIComponent(msg);
}
async function share(l) {
  const url = location.href.split('#')[0] + '#listing-' + l.id, text = l.address + ' \u00b7 ' + fmtP(l.price);
  try { if (navigator.share) { await navigator.share({ title: STATE.brand || document.title, text, url }); return; } } catch (e) { if (e && e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(url); toast('Link copied. Paste it anywhere to share this property.'); } catch (e) { toast('Copy this link: ' + url, 9000); }
}
export function closeCard() {
  if (sel == null) { showDetail(false); return; }
  sel = null; ctx.ctl.autoRotate = false; showDetail(false); refresh();
}
export function openCard(id, fly) {
  const l = byId(id); if (!l) return;
  sel = id; closePops(); if (isAdmin()) showTab('browse');
  const ph = l.photos || [], b = placed(l) ? B[l.bi] : null, adm = isAdmin(), f = [];
  if (l.beds) f.push(icon('bed') + l.beds + (l.beds > 1 ? ' beds' : ' bed'));
  if (l.baths) f.push(icon('bath') + l.baths + (l.baths > 1 ? ' baths' : ' bath'));
  if (l.area) f.push(icon('area') + Number(l.area).toLocaleString('en-US') + ' sq ft');
  if (l.type) f.push(icon('build') + esc(l.type));
  const near = b ? nearby(b) : [], brief = fmtP(l.price), full = fullP(l.price);
  $('detail').innerHTML = '<div class="dhead"><button type="button" id="dback" class="lnk">' + icon('back') + 'All properties</button><button type="button" id="dshare" class="lnk">' + icon('share') + 'Share</button></div>'
    + (ph.length ? '<div class="gal"><div class="gscroll" id="gscroll" tabindex="0" aria-label="Photos">' + ph.map((s, i) => '<img src="' + esc(s) + '" alt="Photo ' + (i + 1) + ' of ' + ph.length + '">').join('') + '</div>'
      + (ph.length > 1 ? '<button type="button" class="gb gl" id="gprev" aria-label="Previous photo">' + icon('back') + '</button><button type="button" class="gb gr" id="gnext" aria-label="Next photo">' + icon('back', 'flip') + '</button><span class="gc" id="gcnt"></span>' : '') + '</div>' : '')
    + '<div class="dprice">' + brief + (brief !== full ? '<small>' + full + '</small>' : '') + '</div>'
    + '<h2 class="daddr">' + esc(l.address) + '</h2>'
    + (f.length ? '<div class="facts">' + f.map(x => '<span>' + x + '</span>').join('') + '</div>' : '')
    + (l.sample && adm ? '<p class="note">This is a sample listing. Edit or delete it.</p>' : '')
    + (l.text ? '<p class="dtext">' + esc(l.text) + '</p>' : '')
    + (adm ? '<div class="btns"><button type="button" class="btn sm" id="dedit">' + icon('edit') + 'Edit</button><button type="button" class="btn sm" id="dmove">' + icon('pin') + 'Move</button><button type="button" class="btn sm danger" id="ddel">' + icon('trash') + 'Delete</button></div>' : '')
    + '<div class="inq"><label class="fl">Your name (optional)<input id="cn" autocomplete="name" maxlength="60"></label>'
    + '<a class="btn wa" id="cwa" target="_blank" rel="noopener noreferrer">' + icon('chat') + 'Inquire on WhatsApp</a>'
    + '<div class="grid2"><a class="btn" id="ccall">' + icon('phone') + '<span>Call</span></a><a class="btn" id="cdir" target="_blank" rel="noopener noreferrer">' + icon('route') + 'Directions</a></div>'
    + '<p class="m" id="cok"></p></div>'
    + (near.length ? '<h3 class="nh">Nearby</h3><ul class="near">' + near.map((p, i) => '<li><button type="button" data-n="' + i + '"><i class="pg ' + p.cat + '">' + glyph(p.cat) + '</i><span><b>' + esc(p.name) + '</b><small>' + p.what + '</small></span><em>' + fmtD(p.d) + '</em></button></li>').join('') + '</ul><p class="m">Straight-line distances from the building.</p>' : '');
  $('dback').onclick = closeCard; $('dshare').onclick = () => share(l);
  if (ph.length > 1) {
    const sc = $('gscroll'), cnt = $('gcnt'), cur = () => Math.round(sc.scrollLeft / Math.max(1, sc.clientWidth));
    const go = i => sc.scrollTo({ left: ((i + ph.length) % ph.length) * sc.clientWidth, behavior: reduceMotion ? 'auto' : 'smooth' });
    const upd = () => { cnt.textContent = (cur() + 1) + ' / ' + ph.length; };
    $('gprev').onclick = () => go(cur() - 1); $('gnext').onclick = () => go(cur() + 1); sc.onscroll = upd;
    sc.onkeydown = e => { if (e.key === 'ArrowLeft') { go(cur() - 1); e.preventDefault(); } else if (e.key === 'ArrowRight') { go(cur() + 1); e.preventDefault(); } };
    upd();
  }
  const num = (STATE.wa || '').replace(/\D/g, ''), call = $('ccall'), dir = $('cdir');
  const upd = () => { const link = waLink(l, $('cn').value.trim()), a = $('cwa'); if (link) { a.href = link; a.classList.remove('off'); $('cok').textContent = 'Opens WhatsApp with your message ready to send.'; } else { a.removeAttribute('href'); a.classList.add('off'); $('cok').textContent = adm ? 'Add your WhatsApp number under Settings to switch this on.' : 'Inquiries are not switched on yet.'; } };
  upd(); $('cn').oninput = upd;
  if (num) { call.href = 'tel:+' + num; call.querySelector('span').textContent = 'Call +' + num; } else call.hidden = true;
  if (b) { const ll = LL(b.cx, b.cz); dir.href = 'https://www.google.com/maps/dir/?api=1&destination=' + ll[1].toFixed(6) + ',' + ll[0].toFixed(6); } else dir.hidden = true;
  if (call.hidden || dir.hidden) call.parentNode.classList.add('one');
  const nl = $('detail').querySelector('.near');
  if (nl) nl.onclick = e => { const t = e.target.closest('button'); if (!t) return; const p = near[+t.dataset.n]; ctx.ctl.autoRotate = false; flyToPoint(p.x, p.z, roofAt(p.x, p.z), 60, 1.8); if (isPhone()) setPanel(false); };
  if (adm) {
    $('dedit').onclick = () => emit('edit', l.id);
    $('dmove').onclick = () => startPick(l.id);
    $('ddel').onclick = () => removeListing(l.id);
  }
  showDetail(true); refresh();
  if (fly && b) flyToPoint(b.cx, b.cz, b.top || b.h, Math.max(Math.sqrt(b.area), 0.6 * Math.hypot(b.bb[2] - b.bb[0], b.bb[3] - b.bb[1])), 2.2, () => { if (!reduceMotion && sel === id) ctx.ctl.autoRotate = true; });
}
export function removeListing(id) {
  STATE.listings = all().filter(x => x.id !== id); if (sel === id) { sel = null; showDetail(false); }
  touch(); refresh(); toast('Listing deleted.');
}

// ---- picking a spot on the map (placing listings and labels)
export function startPick(t) {
  closePops(); finishBuild(); pickFor = t; ctx.renderer.domElement.style.cursor = 'crosshair';
  if (isPhone()) setPanel(false);
  toast(typeof t === 'object' ? 'Click the spot on the map. Esc to cancel.' : 'Click the building on the map. Esc to cancel.', 7000);
}
export function cancelPick(silent) { if (pickFor == null) return; pickFor = null; ctx.renderer.domElement.style.cursor = ''; if (!silent) toast('Cancelled.'); }

const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), box = new THREE.Box3(), hp = new THREE.Vector3();
const parts = bi => (B[bi].grp ? groups.get(B[bi].grp) : [bi]);         // a tower is often made of several sections
/** the listed building at this spot of the screen, unless another building stands in front of it */
function listingUnder(x, y) {
  const r = ctx.renderer.domElement.getBoundingClientRect(); ndc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1); ray.setFromCamera(ndc, ctx.cam);
  let best = null, bd = 1e9;
  for (const l of all()) {
    if (!visL(l)) continue;
    for (const i of parts(l.bi)) {
      const b = B[i]; box.min.set(b.bb[0], b.y0, b.bb[1]); box.max.set(b.bb[2], b.h, b.bb[3]);
      if (ray.ray.intersectBox(box, hp)) { const d = hp.distanceTo(ctx.cam.position); if (d < bd) { bd = d; best = l; } }
    }
  }
  if (!best) return null;
  const hit = pickAt(x, y); if (!hit || hit.bi < 0) return best;
  const key = B[hit.bi].key; if (B[best.bi].key === key) return best;
  return all().find(l => visL(l) && B[l.bi].key === key) || (hit.d < bd - 2 ? null : best);
}
export function initListings() {
  const el = ctx.renderer.domElement; let down = null, lastMove = 0;
  el.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; ctx.ctl.autoRotate = false; });
  el.addEventListener('wheel', () => { ctx.ctl.autoRotate = false; }, { passive: true });
  el.addEventListener('pointerup', e => {
    if (!down) return; const mv = Math.hypot(e.clientX - down[0], e.clientY - down[1]); down = null;
    if (mv > 6 || ctx.touring || ctx.introOn || ctx.flying) return;
    if (pickFor == null) { const l = listingUnder(e.clientX, e.clientY); if (l) openCard(l.id, true); return; }
    const hit = pickAt(e.clientX, e.clientY); if (!hit) return;
    if (typeof pickFor === 'object') { const d = pickFor.label; cancelPick(true); emit('addlabel', { name: d.name, type: d.type, x: hit.x, z: hit.z }); return; }
    const bi = hit.bi >= 0 ? hit.bi : buildingAt(hit.x, hit.z);
    if (bi < 0) { toast('That is not a building. Click one of the buildings.'); return; }
    const l = byId(pickFor); cancelPick(true); if (!l) return;
    l.bi = bi; touch(); refresh(); openCard(l.id, true); toast('Placed on the map.');
  });
  el.addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse' || e.buttons || pickFor != null) return;
    const now = performance.now(); if (now - lastMove < 70) return; lastMove = now;
    const l = ctx.touring || ctx.introOn || ctx.flying ? null : listingUnder(e.clientX, e.clientY), id = l ? l.id : null;
    if (id !== hoverId) { const a = tagEls.get(hoverId), b = tagEls.get(id); if (a) a.classList.remove('hov'); if (b) b.classList.add('hov'); hoverId = id; el.style.cursor = id != null ? 'pointer' : ''; }
  });
  addEventListener('keydown', e => { if (e.key !== 'Escape') return; if (pickFor != null) cancelPick(); else if (sel != null && !/INPUT|TEXTAREA|SELECT/.test(e.target.tagName || '')) closeCard(); });
  // filters
  $('q').oninput = e => { F.q = e.target.value.trim().toLowerCase(); refresh(); };
  $('pmin').oninput = () => { F.min = +$('pmin').value; if (F.min > F.max) { F.max = F.min; $('pmax').value = F.max; } refresh(); };
  $('pmax').oninput = () => { F.max = +$('pmax').value; if (F.max < F.min) { F.min = F.max; $('pmin').value = F.min; } refresh(); };
  $('beds').onclick = e => { const b = e.target.closest('button'); if (!b) return; F.beds = +b.dataset.b; for (const c of $('beds').children) c.classList.toggle('on', c === b); refresh(); };
  $('sort').onchange = e => { F.sort = e.target.value; refresh(); };
  const act = e => {
    const btn = e.target.closest('button'), row = e.target.closest('.lr'); if (!row) return;
    const id = +row.dataset.i, l = byId(id); if (!l) return;
    if (!btn) { if (placed(l)) openCard(id, true); return; }
    const a = btn.dataset.a;
    if (a === 'del') removeListing(id); else if (a === 'place') startPick(id); else if (a === 'edit') emit('edit', id);
  };
  $('llist').onclick = act;
  $('llist').onkeydown = e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.classList.contains('lr')) { e.preventDefault(); act(e); } };
  on('home', () => { ctx.ctl.autoRotate = false; });
  on('tab', () => { if (sel != null) { sel = null; refresh(); } });
  // a shared link opens its property
  const fromHash = () => { const m = /^#listing-(\d+)$/.exec(location.hash); if (!m) return false; const l = byId(+m[1]); if (!l || !placed(l)) return false; finishBuild(); openCard(l.id, true); return true; };
  addEventListener('hashchange', fromHash);
  ctx.openFromHash = fromHash;
  refresh();
}

// ---- price tags follow their buildings
const vv = new THREE.Vector3();
let pbox = null, nth = 0;                     // where the side panel is: a tag half under it would only shine through
export function tagStep() {
  const cam = ctx.cam, W = innerWidth, H = innerHeight, live = !ctx.touring && !ctx.introOn;
  if (nth++ % 10 === 0) pbox = $('panel').getBoundingClientRect();
  for (const l of all()) {
    const el = tagEls.get(l.id); if (!el) continue;
    let show = live && (visL(l) || l.id === sel) && placed(l) && risen(B[l.bi].delay);
    if (show) {
      const b = B[l.bi]; vv.set(b.cx, (b.top || b.h) + 5, b.cz).project(cam);
      if (vv.z > 1 || Math.abs(vv.x) > 1.1 || Math.abs(vv.y) > 1.1) show = false;
      else {
        const x = (vv.x * 0.5 + 0.5) * W, y = (-vv.y * 0.5 + 0.5) * H, w = (el._w || (el._w = el.offsetWidth) || 90) / 2 - 6;
        if (pbox.width > 0 && x - w < pbox.right && x + w > pbox.left && y > pbox.top + 6 && y - 34 < pbox.bottom) show = false;
        else { el.style.transform = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px) translate(-50%,-100%)'; el.style.zIndex = l.id === sel ? 2000 : Math.round(1000 * (1 - vv.z)); }
      }
    }
    if (el._on !== show) { el._on = show; el.style.display = show ? 'block' : 'none'; }
  }
}
/** visible price tags as screen rectangles (for the video recorder) */
export function tagRects() { const out = []; for (const el of tagEls.values()) if (el._on) out.push({ r: el.getBoundingClientRect(), t: el.textContent, sel: el.classList.contains('sel') }); return out; }
