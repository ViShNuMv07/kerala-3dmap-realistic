// Layout check: at many window sizes and UI states, no two HUD pieces may overlap and none may leave the window.
import puppeteer from 'puppeteer-core';
import { SRC, CHROME } from './env.mjs';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const SIZES = (process.argv[2] ? JSON.parse(process.argv[2]) : [[320, 568], [360, 740], [390, 844], [430, 932], [600, 900], [719, 900], [720, 900], [768, 1024], [820, 1180], [1024, 768], [1080, 800], [1100, 800], [1200, 800], [1280, 720], [1366, 768], [1440, 900], [1920, 1080], [844, 390], [932, 430]]);
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--hide-scrollbars', '--mute-audio', '--no-first-run', '--disable-extensions'] });
// pairs that are meant to sit on top of each other
const ALLOWED = new Set(['more|panel', 'more|tools', 'more|cntbox', 'more|backadm', 'more|pubbar', 'panel|timepop', 'timepop|tools', 'credit|timepop', 'timepop|toast', 'panel|toast', 'credit|toast', 'toast|tools', 'timebar|toast', 'more|timebar', 'credit|more', 'more|timepop']);
const MEASURE = `(() => {
  const ids = ['brand','actions','panel','tools','timebar','credit','cntbox','pubbar','backadm','timepop','more','toast','cap'];
  const W = innerWidth, H = innerHeight, vis = [], out = [];
  for (const id of ids) {
    const el = document.getElementById(id); if (!el || el.hidden) continue;
    const cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity < 0.05) continue;
    const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2) continue;
    vis.push({ id, l: r.left, t: r.top, r: r.right, b: r.bottom });
    const sheet = id === 'panel' && W < 720;      // the phone sheet slides below the window by design
    if (r.left < -0.5 || r.top < -0.5 || r.right > W + 0.5 || (r.bottom > H + 0.5 && !sheet)) out.push(id + ' leaves the window [' + [r.left, r.top, r.right, r.bottom].map(v => Math.round(v)).join(',') + ']');
  }
  for (let i = 0; i < vis.length; i++) for (let j = i + 1; j < vis.length; j++) {
    const a = vis[i], b = vis[j], ox = Math.min(a.r, b.r) - Math.max(a.l, b.l), oy = Math.min(a.b, b.b) - Math.max(a.t, b.t);
    if (ox > 1 && oy > 1) out.push([a.id, b.id].sort().join('|') + ' overlap ' + Math.round(ox) + 'x' + Math.round(oy));
  }
  return out;
})()`;
let bad = 0, n = 0;
const STATES = [
  ['home, panel open', `document.body.classList.remove('pclosed'); window.dispatchEvent(new Event('resize'))`],
  ['home, panel closed', `document.body.classList.add('pclosed'); window.dispatchEvent(new Event('resize'))`],
  ['card open', `__app.openCard(5, false)`],
  ['time pop-over', `__app.closeCard(); document.body.classList.add('pclosed'); document.getElementById('clockbtn').click()`],
  ['more menu', `document.getElementById('clockbtn').click(); document.getElementById('morebtn').click()`],
  ['more menu, panel open', `document.body.classList.remove('pclosed')`],
  ['building counter', `document.getElementById('morebtn').click(); document.body.classList.add('building')`],
  ['building counter, panel closed', `document.body.classList.add('pclosed')`],
  ['owner, unsaved changes', `document.body.classList.remove('building','pclosed'); document.body.classList.add('admin','dirty')`],
  ['owner, unsaved, panel closed', `document.body.classList.add('pclosed')`],
  ['owner viewing as customer', `document.body.classList.remove('admin','pclosed'); document.body.classList.add('viewas','dirty')`],
  ['viewing as customer + counter', `document.body.classList.add('building')`],
  ['toast', `document.body.classList.remove('building','viewas','dirty'); __app.toast('Link copied. Paste it anywhere to share this property.', 60000)`],
  ['toast, panel closed', `document.body.classList.add('pclosed')`],
];
try {
  for (const [w, h] of SIZES) {
    const page = await browser.newPage(); const mobile = w < 720 || h < 500;
    await page.setViewport({ width: w, height: h, deviceScaleFactor: 1, isMobile: mobile, hasTouch: mobile });
    await page.goto(SRC, { waitUntil: 'load' }); await page.waitForFunction('window.__app && window.__app.ctx.ready', { timeout: 120000 });
    await page.evaluate('__app.endIntro(true)'); await sleep(350);
    for (const [name, js] of STATES) {
      await page.evaluate(js); await sleep(520);
      const res = (await page.evaluate(MEASURE)).filter(s => !ALLOWED.has(s.split(' ')[0]));
      n++; if (res.length) { bad++; console.log(w + 'x' + h + '  ' + name + ':  ' + res.join(' ; ')); }
    }
    await page.close();
  }
} finally { await browser.close(); }
console.log(bad ? bad + ' of ' + n + ' layouts have problems' : 'all ' + n + ' layouts clean'); if (bad) process.exitCode = 1;
