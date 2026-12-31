// Owner tools, reached by adding #admin to the address: password gate, add / edit / import listings,
// own map labels, site settings, and "Download updated site" (the page writes out its own new file).
import { $, STATE, ctx, P, LON0, LAT0, KX, KY, on, emit } from './core.js';
import { B, buildingAt, nearestBuilding } from './buildings.js';
import { buildPage } from './shell.js';
import { toast, showTab, applyBrand, closePops } from './ui.js';
import { refresh, touch, parsePrice, fmtP, startPick, openCard, closeCard, byId, selected } from './listings.js';
import { buildLabels } from './labels.js';
import { total } from './anim.js';

let editId = null, formPhotos = [], unlocked = false, failN = 0;
const FIELDS = ['fa', 'fp', 'fb', 'fba', 'far', 'ft'];

function renderFormPhotos() { $('fphl').innerHTML = formPhotos.map((s, i) => '<span class="ph"><img src="' + s.replace(/"/g, '&quot;') + '" alt=""><button type="button" data-i="' + i + '" aria-label="Remove photo">\u2715</button></span>').join(''); }
function shrinkPhoto(file) {
  return new Promise((res, rej) => {
    const fr = new FileReader(); fr.onerror = rej;
    fr.onload = () => { const im = new Image(); im.onerror = rej; im.onload = () => { const s = Math.min(1, 1000 / Math.max(im.width, im.height)), c = document.createElement('canvas'); c.width = Math.round(im.width * s); c.height = Math.round(im.height * s); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); res(c.toDataURL('image/jpeg', 0.78)); }; im.src = fr.result; };
    fr.readAsDataURL(file);
  });
}
/** the price as the owner would type it: 1.25M when that is exact, otherwise every digit, so saving never rounds it */
const priceText = p => { const s = fmtP(p).replace(/^AED\s*/, ''); return parsePrice(s) === p ? s : Math.round(p).toLocaleString('en-US'); };
function endEdit() { editId = null; for (const i of FIELDS) $(i).value = ''; $('fty').value = ''; formPhotos = []; renderFormPhotos(); $('fhead').textContent = 'Add a listing'; $('fplace').textContent = 'Add, then click its building'; $('fcancel').hidden = true; }
function editListing(id) {
  const l = byId(id); if (!l) return;
  editId = id; $('fa').value = l.address || ''; $('fp').value = priceText(l.price); $('fb').value = l.beds || ''; $('fba').value = l.baths || ''; $('far').value = l.area || ''; $('fty').value = l.type || ''; $('ft').value = l.text || '';
  formPhotos = (l.photos || []).slice(); renderFormPhotos(); showTab('manage');
  $('fhead').textContent = 'Edit listing'; $('fplace').textContent = 'Save changes'; $('fcancel').hidden = false; toast('Edit the fields, then press Save changes.');
}

// ---- password: PBKDF2 hash stored in the page, checked in the browser
const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b))), unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function hashPw(pw, salt, iters) { const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']); return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iters }, k, 256)); }
async function makePw(pw) { const salt = crypto.getRandomValues(new Uint8Array(16)), i = 150000; return { s: b64(salt), i, h: b64(await hashPw(pw, salt, i)) }; }
async function checkPw(pw) { const p = STATE.pw; if (!p) return false; const h = await hashPw(pw, unb64(p.s), p.i), e = unb64(p.h); let d = h.length ^ e.length; for (let k = 0; k < h.length; k++) d |= h[k] ^ e[k]; return d === 0; }
function showGate() {
  const setup = !STATE.pw;
  $('gt').textContent = setup ? 'Create admin password' : 'Admin login';
  $('gm').textContent = setup ? 'Choose a password (at least 8 characters). It goes live when you upload the downloaded file to your host.' : 'Enter the admin password.';
  $('gp2').hidden = !setup; $('gp').value = ''; $('gp2').value = ''; $('ge').textContent = ''; $('gok').textContent = setup ? 'Set password' : 'Unlock';
  $('gate').classList.add('show'); setTimeout(() => $('gp').focus(), 50);
}
const hideGate = () => $('gate').classList.remove('show');
function unlock() { unlocked = true; try { sessionStorage.setItem('adm-ok', '1'); } catch (e) { /* private mode */ } hideGate(); applyMode(); }
function applyMode() {
  const adm = location.hash === '#admin';
  if (adm && !unlocked) { if (!$('gate').classList.contains('show')) showGate(); } else hideGate();
  const was = document.body.classList.contains('admin'), now = adm && unlocked;
  document.body.classList.toggle('admin', now); document.body.classList.toggle('viewas', unlocked && !adm);
  if (was !== now) { closeCard(); showTab('browse'); }
  $('count').textContent = total().toLocaleString('en-US') + ' buildings on the map, ' + STATE.listings.length + ' listings.';
  refresh();
}

function downloadSite() {
  const html = buildPage({ title: STATE.brand || 'Dubai properties', css: $('css').textContent, state: JSON.stringify(STATE).replace(/</g, '\\u003c'), map: $('mapdata').textContent, surfaces: $('surfaces').textContent, earth: $('earth').textContent, app: $('app').textContent });
  const u = URL.createObjectURL(new Blob([html], { type: 'text/html' })), a = document.createElement('a');
  a.href = u; a.download = 'index.html'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 5000);
  ctx.dirty = false; document.body.classList.remove('dirty');
  toast('Downloaded index.html. Upload it to your host (for example Cloudflare Pages) to make the changes live.', 8000);
}

export function initAdmin() {
  try { unlocked = sessionStorage.getItem('adm-ok') === '1'; } catch (e) { /* private mode */ }
  on('edit', editListing);
  // ---- manage
  $('fph').onchange = async e => {
    const files = [...e.target.files].slice(0, Math.max(0, 6 - formPhotos.length));
    for (const f of files) { try { formPhotos.push(await shrinkPhoto(f)); } catch (err) { toast('Could not read ' + f.name); } }
    e.target.value = ''; renderFormPhotos(); if (files.length) toast(files.length + ' photo(s) added. Now save the listing.');
  };
  $('fphl').onclick = e => { const b = e.target.closest('button'); if (!b) return; formPhotos.splice(+b.dataset.i, 1); renderFormPhotos(); };
  $('fcancel').onclick = endEdit;
  $('fplace').onclick = () => {
    const a = $('fa').value.trim(), p = parsePrice($('fp').value);
    if (!a || !(p > 0)) { toast('Add an address and a price like 1.25M or 850K.'); return; }
    const vals = { address: a, price: p, beds: +$('fb').value || 0, baths: +$('fba').value || 0, area: +$('far').value || 0, type: $('fty').value, text: $('ft').value.trim(), photos: formPhotos.slice() };
    if (editId != null) {
      const l = byId(editId), id = editId; if (l) { Object.assign(l, vals); delete l.sample; }
      endEdit(); touch(); refresh(); if (l) { if (l.bi != null) openCard(id, false); else showTab('browse'); toast('Saved.'); }
      return;
    }
    const l = Object.assign({ id: STATE.nextId++ }, vals, { bi: null }); STATE.listings.push(l);
    endEdit(); touch(); refresh(); startPick(l.id);
  };
  $('fimp').onclick = () => {
    let ok = 0, pl = 0;
    for (const line of $('fbulk').value.split('\n')) {
      const c = line.split('|').map(s => s.trim()); if (c.length < 2 || !c[0]) continue;
      const p = parsePrice(c[1]); if (!(p > 0)) continue;
      const l = { id: STATE.nextId++, address: c[0], price: p, beds: +c[2] || 0, text: c[3] || '', bi: null }, m = (c[4] || '').match(/(-?[\d.]+)\s*,\s*(-?[\d.]+)/);
      if (m) { const q = P(+m[2], +m[1]); let bi = buildingAt(q[0], q[1]); if (bi < 0) bi = nearestBuilding(q[0], q[1], 50); if (bi >= 0) { l.bi = bi; pl++; } }
      STATE.listings.push(l); ok++;
    }
    $('fbulk').value = ''; if (ok) touch(); refresh(); if (ok) showTab('browse');
    toast(ok ? ok + ' imported, ' + pl + ' placed on the map' + (ok > pl ? '. Use Place on the rest.' : '.') : 'Nothing imported. Use: address | price | beds | note | lat,lon', 7000);
  };
  let armed = 0;
  $('fclr').onclick = () => {
    const b = $('fclr'), n = STATE.listings.length; if (!n) { toast('There are no listings to clear.'); return; }
    if (Date.now() - armed > 5000) { armed = Date.now(); b.textContent = 'Press again to delete all ' + n; setTimeout(() => { b.textContent = 'Clear all listings'; }, 5000); return; }
    armed = 0; b.textContent = 'Clear all listings'; STATE.listings = []; closeCard(); touch(); refresh(); toast('All listings deleted. Nothing is final until you download the site.');
  };
  // ---- labels
  on('addlabel', d => {
    STATE.labels.push({ id: STATE.nextLabel++, type: d.type, name: d.name, lon: +(LON0 + d.x / KX).toFixed(6), lat: +(LAT0 - d.z / KY).toFixed(6) });
    touch(); buildLabels(); toast('Label added.');
  });
  $('lbllist').onclick = e => { const b = e.target.closest('button'); if (!b) return; STATE.labels = STATE.labels.filter(c => c.id !== +b.dataset.i); touch(); buildLabels(); };
  $('lplace').onclick = () => { const n = $('ln').value.trim(); if (!n) { toast('Type a name first.'); return; } const t = $('lt').value; $('ln').value = ''; startPick({ label: { name: n, type: t } }); };
  // ---- settings
  STATE.set = STATE.set || { places: true, streets: true }; STATE.labels = STATE.labels || []; STATE.nextLabel = STATE.nextLabel || 1;
  $('sb').value = STATE.brand || ''; $('sw').value = STATE.wa || ''; $('sp').checked = !!STATE.set.places; $('ss').checked = !!STATE.set.streets; $('spo').checked = STATE.set.pois !== false;
  $('si').value = STATE.intro.title || ''; $('sion').checked = STATE.intro.on !== false;
  $('sb').oninput = () => { STATE.brand = $('sb').value.trim(); touch(); applyBrand(); };
  $('sw').oninput = () => { STATE.wa = $('sw').value.replace(/\D/g, ''); touch(); if (selected() != null) openCard(selected(), false); };
  $('sp').onchange = () => { STATE.set.places = $('sp').checked; touch(); buildLabels(); };
  $('ss').onchange = () => { STATE.set.streets = $('ss').checked; touch(); buildLabels(); };
  $('spo').onchange = () => { STATE.set.pois = $('spo').checked; touch(); buildLabels(); };
  $('si').oninput = () => { STATE.intro.title = $('si').value.trim(); touch(); };
  $('sion').onchange = () => { STATE.intro.on = $('sion').checked; touch(); };
  $('pwsave').onclick = async () => {
    const v = $('pw1').value; if (v.length < 8) { toast('Use at least 8 characters.'); return; }
    if (!window.crypto || !crypto.subtle) { toast('This browser cannot set passwords here. Open the site over https.'); return; }
    STATE.pw = await makePw(v); $('pw1').value = ''; touch(); toast('New password saved. Use Download updated site, then upload it to your host.', 7000);
  };
  $('pubgo').onclick = downloadSite;
  // ---- gate
  $('gform').onsubmit = async e => {
    e.preventDefault(); const pw = $('gp').value; $('ge').textContent = '';
    if (!window.crypto || !crypto.subtle) { $('ge').textContent = 'This browser cannot check passwords here. Open the site over https.'; return; }
    if (!STATE.pw) {
      if (pw.length < 8) { $('ge').textContent = 'Use at least 8 characters.'; return; }
      if (pw !== $('gp2').value) { $('ge').textContent = 'The two passwords do not match.'; return; }
      STATE.pw = await makePw(pw); touch(); unlock(); toast('Password set. Use Download updated site, then upload the file to your host.', 8000); return;
    }
    if (failN >= 3) await new Promise(r => setTimeout(r, Math.min(8000, 1000 * (failN - 2))));
    if (await checkPw(pw)) { failN = 0; unlock(); } else { failN++; $('ge').textContent = 'Wrong password.'; }
  };
  $('gcancel').onclick = () => { hideGate(); history.replaceState(null, '', location.pathname + location.search); applyMode(); };
  addEventListener('hashchange', applyMode);
  $('viewas').onclick = () => { closePops(); location.hash = ''; };
  $('backadm').onclick = () => { location.hash = '#admin'; };
  addEventListener('beforeunload', e => { if (ctx.dirty && unlocked) { e.preventDefault(); e.returnValue = ''; } });
  applyMode();
}
