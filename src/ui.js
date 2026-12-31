// The interface shell: brand, action bar, side panel with tabs, map tools, time-of-day control, toasts.
import { $, STATE, U, ctx, TIER, TIER_CHOSEN, on, emit, esc, clamp, MOBILE } from './core.js';
import { icon } from './icons.js';
import { setDragMode, setViewOffset } from './engine.js';
import { tod, setHour, setMonth, setLive, niceHour, sunTimes, fmtHour } from './atmo.js';
import { goHome, zoomBy, northUp, togglePlan, isPlan, bearing } from './camera.js';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const HTML = `
<div id="hud">
 <button id="brand" class="glass" type="button" title="Back to the full view">
  <span class="mark" aria-hidden="true"><svg viewBox="0 0 32 32" width="30" height="30"><rect width="32" height="32" rx="9" fill="var(--accent)"/><path d="M8 23V13.5l5-2.500V23M13 23V9l6-2.500V23M19 23v-9l5 2v7M6.500 23h19" fill="none" stroke="var(--accent-ink)" stroke-width="1.900" stroke-linejoin="round" stroke-linecap="round"/></svg></span>
  <span class="bt"><b id="brandname"></b><small>Downtown Dubai in 3D</small></span>
 </button>

 <nav id="actions" class="glass" aria-label="Map actions">
  <button id="replay" type="button">${icon('build')}<span>Build city</span></button>
  <button id="tour" type="button">${icon('tour')}<span>Tour</span></button>
  <button id="rec" type="button" class="adm">${icon('rec')}<span>Record</span></button>
  <button id="morebtn" type="button" aria-haspopup="true" aria-expanded="false" aria-controls="more" title="More">${icon('dots')}</button>
 </nav>
 <div id="more" class="glass pop" hidden>
  <button id="introbtn" type="button" class="mi">${icon('globe')}<span>Replay the intro</span></button>
  <button id="fullbtn" type="button" class="mi">${icon('full')}<span>Full screen</span></button>
  <button id="viewas" type="button" class="mi adm">${icon('eye')}<span>View as customer</span></button>
  <label class="mi"><input type="checkbox" id="optlabels" checked><span>Place and street names</span></label>
  <label class="mi"><input type="checkbox" id="opttraffic" checked><span>Traffic</span></label>
  <label class="mi sel"><span>Graphics</span><select id="optgfx"><option value="auto">Auto</option><option value="3">Ultra</option><option value="2">High</option><option value="1">Balanced</option><option value="0">Fast</option></select></label>
  <p class="hint">Drag to move, right-drag or two fingers to turn, scroll or pinch to zoom. Keys: W A S D to fly, Q / E down and up, Shift is faster.</p>
 </div>

 <aside id="panel" class="glass" aria-label="Properties">
  <button id="sheet" type="button" aria-label="Show or hide the list"><i></i><span id="sheetlbl"></span>${icon('chevU')}</button>
  <div id="tabs" class="adm" role="tablist">
   <button type="button" data-t="browse" class="on">${icon('list')}Browse</button><button type="button" data-t="manage">${icon('edit')}Manage</button><button type="button" data-t="labels">${icon('tag')}Labels</button><button type="button" data-t="set">${icon('sliders')}Settings</button>
  </div>
  <div id="pbody">
   <section id="tab-browse">
    <div id="filters">
     <label class="search">${icon('search')}<input id="q" type="search" placeholder="Search address or area" autocomplete="off" aria-label="Search listings"></label>
     <div class="frow"><span>Price</span><b id="pf">any price</b></div>
     <div class="dual"><div class="track"><i id="ptrack"></i></div><input type="range" id="pmin" min="0" max="1000" value="0" aria-label="Lowest price"><input type="range" id="pmax" min="0" max="1000" value="1000" aria-label="Highest price"></div>
     <div class="frow"><span>Bedrooms</span><div class="chips" id="beds" role="group" aria-label="Bedrooms"><button type="button" data-b="0" class="on">Any</button><button type="button" data-b="1">1</button><button type="button" data-b="2">2</button><button type="button" data-b="3">3</button><button type="button" data-b="4">4+</button></div></div>
     <div class="frow"><span>Sort by</span><select id="sort" aria-label="Sort listings"><option value="new">Newest first</option><option value="plh">Price: low to high</option><option value="phl">Price: high to low</option></select></div>
    </div>
    <div id="llist"></div>
   </section>
   <section id="detail" hidden></section>
   <section id="tab-manage" class="admp" hidden>
    <h3 id="fhead">Add a listing</h3>
    <label class="fl">Address<input id="fa" placeholder="Unit, building, street, area"></label>
    <div class="grid2">
     <label class="fl">Price (AED)<input id="fp" placeholder="1.25M or 850K"></label>
     <label class="fl">Type<select id="fty"><option value="">Not set</option><option>Apartment</option><option>Penthouse</option><option>Villa</option><option>Townhouse</option><option>Plot</option><option>Shop</option><option>Office</option><option>Commercial</option></select></label>
     <label class="fl">Bedrooms<input id="fb" type="number" min="0" inputmode="numeric" placeholder="0"></label>
     <label class="fl">Bathrooms<input id="fba" type="number" min="0" inputmode="numeric" placeholder="0"></label>
     <label class="fl">Area (sq ft)<input id="far" type="number" min="0" inputmode="numeric" placeholder="1450"></label>
    </div>
    <label class="fl">One line about it<input id="ft" placeholder="High floor, lake view, vacant on transfer"></label>
    <div class="fl">Photos (up to 6)<input id="fph" type="file" accept="image/*" multiple><div id="fphl"></div></div>
    <div class="btns"><button id="fplace" type="button" class="btn pri">Add, then click its building</button><button id="fcancel" type="button" class="btn" hidden>Cancel</button></div>
    <h3>Paste a list</h3>
    <p class="m">One per line: address | price | beds | note | lat,lon</p>
    <textarea id="fbulk" rows="4" placeholder="Unit 1204, Boulevard Plaza | 2.4M | 2 | Lake view | 25.1994,55.2716"></textarea>
    <div class="btns"><button id="fimp" type="button" class="btn">Import</button><button id="fclr" type="button" class="btn danger">Clear all listings</button></div>
   </section>
   <section id="tab-labels" class="admp" hidden>
    <h3>Map labels</h3>
    <p class="m">Road names, parks and well-known places come from the map data. Add your own streets or popular places here.</p>
    <div id="lbllist"></div>
    <label class="fl">Name<input id="ln" placeholder="Our office"></label>
    <label class="fl">Kind<select id="lt"><option value="place">Popular place</option><option value="street">Street / road</option></select></label>
    <div class="btns"><button id="lplace" type="button" class="btn pri">Add, then click the map</button></div>
   </section>
   <section id="tab-set" class="admp" hidden>
    <h3>Settings</h3>
    <p class="m" id="count"></p>
    <label class="fl">Site name<input id="sb"></label>
    <label class="fl">Welcome title (intro screen)<input id="si"></label>
    <label class="ck"><input type="checkbox" id="sion"><span>Play the intro for visitors</span></label>
    <label class="fl">WhatsApp number with country code, digits only<input id="sw" inputmode="numeric" placeholder="971501234567"></label>
    <label class="ck"><input type="checkbox" id="sp"><span>Show popular places</span></label>
    <label class="ck"><input type="checkbox" id="ss"><span>Show street names</span></label>
    <label class="ck"><input type="checkbox" id="spo"><span>Show hospitals, schools, stations and other landmarks</span></label>
    <h3>Admin password</h3>
    <label class="fl">New password (at least 8 characters)<input id="pw1" type="password" autocomplete="new-password"></label>
    <div class="btns"><button id="pwsave" type="button" class="btn">Save password</button></div>
    <p class="m">Changes live in this browser tab until you press Download updated site and upload that file to your host.</p>
   </section>
  </div>
 </aside>

 <div id="tools" class="glass" role="group" aria-label="Map view">
  <button id="tcompass" type="button" title="Face north"><svg viewBox="0 0 24 24" width="20" height="20" id="needle" aria-hidden="true"><path d="M12 3l3.200 9H8.800z" fill="#d9412f"/><path d="M12 21l3.200-9H8.800z" fill="currentColor" opacity=".45"/></svg></button>
  <button id="tplan" type="button" title="Plan view / 3D view"><b id="tplanl">2D</b></button>
  <button id="tin" type="button" title="Zoom in" class="dk">${icon('plus')}</button>
  <button id="tout" type="button" title="Zoom out" class="dk">${icon('minus')}</button>
  <button id="thome" type="button" title="Whole city">${icon('home')}</button>
  <button id="movebtn" type="button" title="Drag moves the map. Tap to make drag turn it instead." aria-pressed="true">${icon('move')}</button>
 </div>

 <div id="timebar" class="glass" role="group" aria-label="Time of day">
  <button type="button" data-p="day" title="Afternoon">${icon('sun')}<span>Day</span></button>
  <button type="button" data-p="sunset" title="Sunset">${icon('sunset')}<span>Sunset</span></button>
  <button type="button" data-p="night" title="Night" id="night">${icon('moon')}<span>Night</span></button>
  <button type="button" id="clockbtn" aria-haspopup="true" aria-expanded="false" aria-controls="timepop" title="Choose a time">${icon('clock')}<b id="clock"></b></button>
 </div>
 <div id="timepop" class="glass pop" hidden>
  <div class="trow"><b id="tnow"></b><span id="tsun" class="m"></span></div>
  <input type="range" id="thour" min="0" max="24" step="0.05" aria-label="Time of day">
  <div class="tticks"><span>12 AM</span><span>6 AM</span><span>Noon</span><span>6 PM</span><span>12 AM</span></div>
  <div class="trow2"><select id="tmonth" aria-label="Month">${MONTHS.map((m, i) => `<option value="${i}">${m}</option>`).join('')}</select>
   <button type="button" id="tlive" class="btn sm">${icon('target')}Now</button><button type="button" id="tplay" class="btn sm">${icon('play')}<span>Play a day</span></button></div>
 </div>

 <div id="cntbox" class="glass" aria-live="off"><span class="l" id="cntl">Building the city</span><div><b id="cnt">0</b><span id="of"></span></div></div>
 <div id="pubbar" role="status"><span>Unsaved changes</span><button id="pubgo" type="button">${icon('download')}Download updated site</button></div>
 <button id="backadm" type="button">${icon('back')}Back to admin</button>
 <div id="cap" aria-hidden="true"></div>
 <div id="toast" role="status" aria-live="polite"></div>
 <a id="credit" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">Map data © OpenStreetMap contributors</a>
</div>
<div id="labels" aria-hidden="true"></div><div id="tags"></div>
<div id="intro"><div id="itl"></div><div id="isub">Downtown Dubai, UAE</div></div><div id="iwash"></div><button id="iskip" type="button">Skip intro ${icon('back', 'flip')}</button>
<div id="gate" role="dialog" aria-modal="true" aria-labelledby="gt"><form class="gbox glass" id="gform" autocomplete="off"><h2 id="gt">Admin</h2><p class="m" id="gm"></p><input id="gp" type="password" placeholder="Password" autocomplete="current-password" aria-label="Password"><input id="gp2" type="password" placeholder="Repeat password" autocomplete="new-password" aria-label="Repeat password" hidden><p id="ge" role="alert"></p><div class="btns"><button class="btn pri" id="gok" type="submit">Unlock</button><button class="btn" id="gcancel" type="button">Cancel</button></div></form></div>
<div id="lost" role="alertdialog" aria-modal="true" aria-labelledby="lt"><div class="gbox glass"><h2 id="lt">The 3D view was paused</h2><p class="m">Your device put the map to sleep to free memory. Reload to carry on.</p><div class="btns"><button class="btn pri" id="lgo" type="button">Reload the map</button><button class="btn" id="llater" type="button">Not now</button></div></div></div>`;

let toastT = 0, toastDo = null;
/** a short message; with `act` the message itself can be tapped */
export function toast(s, ms = 4500, act) {
  const t = $('toast'); t.textContent = s; toastDo = act || null; t.classList.toggle('act', !!act); t.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => { t.classList.remove('show', 'act'); toastDo = null; }, ms);
}
export const isAdmin = () => document.body.classList.contains('admin');
export const isPhone = () => innerWidth < 720;

// ---- side panel / bottom sheet
let tab = 'browse', detailOpen = false;
export function panelOpen() { return !document.body.classList.contains('pclosed'); }
export function setPanel(open) { document.body.classList.toggle('pclosed', !open); $('sheet').setAttribute('aria-expanded', String(open)); syncOffset(); }
export function showTab(t) {
  tab = t; detailOpen = false;
  for (const b of $('tabs').children) b.classList.toggle('on', b.dataset.t === t);
  for (const k of ['browse', 'manage', 'labels', 'set']) $('tab-' + k).hidden = k !== t;
  $('detail').hidden = true; $('pbody').scrollTop = 0;
}
export function showDetail(on) {
  detailOpen = on; $('detail').hidden = !on;
  for (const k of ['browse', 'manage', 'labels', 'set']) $('tab-' + k).hidden = on || k !== tab;
  if (on) { $('pbody').scrollTop = 0; setPanel(true); }
}
export const currentTab = () => tab;
export function setSheetLabel(s) { $('sheetlbl').textContent = s; }
/** keep the point of interest in the part of the map the panel does not cover */
export function syncOffset() {
  const quiet = ctx.touring || ctx.introOn || document.body.classList.contains('intro');
  if (quiet || !panelOpen()) { setViewOffset(0, 0); return; }
  const r = $('panel').getBoundingClientRect();
  if (isPhone()) setViewOffset(0, -r.height / 2 + 30); else setViewOffset((r.right + 8) / 2, 0);     // the sheet may still be sliding: use its size, not its position
}

// ---- pop-overs
function popover(btn, pop) {
  const set = v => { pop.hidden = !v; btn.setAttribute('aria-expanded', String(v)); };
  btn.addEventListener('click', e => { e.stopPropagation(); const open = pop.hidden; closePops(); set(open); });
  pop.addEventListener('click', e => e.stopPropagation());
  pops.push(() => set(false));
}
const pops = [];
export function closePops() { for (const f of pops) f(); }

export function applyBrand() { const n = STATE.brand || 'Dubai properties'; $('brandname').textContent = n; document.title = n; }

export function initUI() {
  document.body.insertAdjacentHTML('beforeend', HTML);
  // how much further back a flight must stop so the building fits the part of the window the panel leaves free
  ctx.fitScale = () => {
    const W = innerWidth, H = innerHeight; let fw = W, fh = H;
    if (panelOpen()) { const r = $('panel').getBoundingClientRect(); if (isPhone()) fh = Math.max(120, H - r.height); else fw = Math.max(120, W - r.right); }
    return clamp(Math.max(0.80 * H / fw, 0.76 * H / fh), 1, 2.4);
  };
  applyBrand();
  if (isPhone()) document.body.classList.add('pclosed');
  $('brand').onclick = () => { emit('home'); goHome(); };
  // tabs and sheet
  $('tabs').onclick = e => { const b = e.target.closest('button'); if (b) { emit('tab', b.dataset.t); showTab(b.dataset.t); } };
  $('sheet').onclick = () => setPanel(!panelOpen());
  addEventListener('resize', syncOffset);
  // pop-overs
  popover($('morebtn'), $('more')); popover($('clockbtn'), $('timepop'));
  addEventListener('pointerdown', e => { if (!e.target.closest('.pop') && !e.target.closest('[aria-haspopup]')) closePops(); });
  addEventListener('keydown', e => { if (e.key === 'Escape') closePops(); });
  // map tools
  $('tcompass').onclick = northUp; $('tplan').onclick = togglePlan; $('tin').onclick = () => zoomBy(0.6); $('tout').onclick = () => zoomBy(1.6); $('thome').onclick = () => { emit('home'); goHome(); };
  const mv = $('movebtn');
  mv.onclick = () => {
    const move = ctx.dragMode !== 'move'; setDragMode(move ? 'move' : 'turn');
    mv.innerHTML = icon(move ? 'move' : 'turn'); mv.setAttribute('aria-pressed', String(move));
    mv.title = move ? 'Drag moves the map. Tap to make drag turn it instead.' : 'Drag turns the map. Tap to make drag move it instead.';
    toast(move ? 'Drag now moves the map.' : 'Drag now turns the map.', 1800);
  };
  // more menu
  $('fullbtn').onclick = () => { closePops(); const d = document; try { if (d.fullscreenElement) d.exitFullscreen(); else d.documentElement.requestFullscreen().catch(() => toast('Full screen is not available here.')); } catch (e) { toast('Full screen is not available here.'); } };
  if (!document.documentElement.requestFullscreen) $('fullbtn').hidden = true;
  $('optlabels').onchange = e => { ctx.labelsOn = e.target.checked; emit('labels'); };
  $('opttraffic').onchange = e => { ctx.trafficOn = e.target.checked; };
  let pref = null; try { pref = localStorage.getItem('gfx'); } catch (e) { /* private mode */ }
  const gf = $('optgfx'); gf.value = pref != null && /^[0123]$/.test(pref) ? pref : 'auto';
  if (!TIER_CHOSEN) gf.options[0].textContent = 'Auto (' + ['Fast', 'Balanced', 'High', 'Ultra'][TIER] + ')';
  // the map could not keep up even at its lowest resolution: start one level lower from the next visit on, and offer it now
  on('slow', () => {
    if (TIER === 0 || TIER_CHOSEN || isAdmin()) return;
    try { localStorage.setItem('gfx-auto', JSON.stringify({ t: TIER - 1, at: Date.now() })); } catch (e) { return; }
    toast('This device is finding the map heavy. Tap here to switch to lighter graphics.', 14000, () => location.reload());
  });
  $('toast').onclick = () => { const f = toastDo; if (f) { toastDo = null; f(); } };
  // the browser took the 3D view away and did not give it back
  on('gllost', v => $('lost').classList.toggle('show', !!v));
  $('lgo').onclick = () => location.reload();
  $('llater').onclick = () => $('lost').classList.remove('show');
  gf.onchange = () => { try { if (gf.value === 'auto') localStorage.removeItem('gfx'); else localStorage.setItem('gfx', gf.value); } catch (e) { /* ignore */ } if (ctx.dirty) { toast('Download your changes first, then reload to change graphics.'); return; } location.reload(); };
  // time of day
  const presets = { day: () => niceHour(), sunset: () => sunTimes().set - 0.6, night: () => 21.5 };
  $('timebar').addEventListener('click', e => { const b = e.target.closest('button[data-p]'); if (!b) return; tod.playing = false; setHour(presets[b.dataset.p]()); });
  const hr = $('thour');
  hr.oninput = () => { tod.playing = false; setHour(+hr.value, false); };
  $('tmonth').onchange = e => setMonth(+e.target.value);
  $('tlive').onclick = () => { tod.playing = false; setLive(true); };
  $('tplay').onclick = () => { tod.live = false; tod.playing = !tod.playing; emit('tod'); };
  const syncTime = () => {
    const e = tod.elev, mode = e > 9 ? 'day' : e > -5 ? (tod.hour > 12 ? 'sunset' : 'dawn') : 'night';      // at dawn no preset is lit
    for (const b of $('timebar').querySelectorAll('button[data-p]')) b.classList.toggle('on', b.dataset.p === mode);
    $('clock').textContent = fmtHour(tod.hour); $('tnow').textContent = fmtHour(tod.hour) + ' · ' + MONTHS[tod.month];
    if (document.activeElement !== hr) hr.value = tod.hour;
    document.body.classList.toggle('dusk', U.uNight.value > 0.42);
  };
  const syncStatic = () => {
    const t = sunTimes(); $('tsun').textContent = 'Sunrise ' + fmtHour(t.rise) + ' · Sunset ' + fmtHour(t.set);
    $('tmonth').value = tod.month; $('tlive').classList.toggle('on', tod.live);
    $('tplay').classList.toggle('on', tod.playing); $('tplay').innerHTML = icon(tod.playing ? 'pause' : 'play') + '<span>' + (tod.playing ? 'Pause' : 'Play a day') + '</span>';
    syncTime();
  };
  on('tod', syncStatic); on('todtick', syncTime); syncStatic();
  // building counter
  on('count', n => { $('cnt').textContent = n.toLocaleString('en-US'); });
  on('build', s => { document.body.classList.toggle('building', s === 'run'); });
  setInterval(() => { $('needle').style.transform = 'rotate(' + bearing().toFixed(1) + 'deg)'; $('tplanl').textContent = isPlan() ? '3D' : '2D'; }, 120);
}
