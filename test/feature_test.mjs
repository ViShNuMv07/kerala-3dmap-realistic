// Checks of the visitor features: filters, deep link, build replay, recording, keyboard flying, quality tiers.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
import { SRC, CHROME } from './env.mjs';
const DL = path.resolve('dl'); for (const f of fs.readdirSync(DL)) fs.rmSync(path.join(DL, f));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--hide-scrollbars', '--mute-audio', '--no-first-run', '--disable-extensions'] });
const out = [], errs = [];
const ok = (name, cond, extra) => { out.push((cond ? 'PASS ' : 'FAIL ') + name + (extra != null ? '  -> ' + extra : '')); };
async function open(url, w = 1440, h = 900, mobile = false) {
  const page = await browser.newPage(); await page.setViewport({ width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile });
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errs.push('[' + m.type() + '] ' + m.text().slice(0, 300)); });
  page.on('pageerror', e => errs.push('[pageerror] ' + String(e.message).slice(0, 600)));
  const c = await page.createCDPSession(); await c.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: DL });
  await page.goto(url, { waitUntil: 'load' }); await page.waitForFunction('window.__app && window.__app.ctx.ready', { timeout: 120000 });
  return page;
}
try {
  // ---- first visit: intro runs, skip works
  let page = await open(SRC);
  ok('intro starts on a first visit', await page.evaluate('__app.ctx.introOn && document.body.classList.contains("intro")'));
  await sleep(700); await page.click('#iskip'); await sleep(300);
  ok('skip ends the intro with the city built', await page.evaluate('!__app.ctx.introOn && __app.ctx.state === "done" && !document.body.classList.contains("intro")'));
  await page.reload({ waitUntil: 'load' }); await page.waitForFunction('window.__app && window.__app.ctx.ready');
  ok('intro not repeated in the same session', await page.evaluate('!__app.ctx.introOn'));
  // ---- filters
  await sleep(500);
  ok('five listings and five tags', await page.evaluate('document.querySelectorAll("#llist .lr").length + "/" + document.querySelectorAll("#tags .tag").length') === '5/5');
  await page.click('#beds [data-b="2"]'); await sleep(150);
  ok('bedroom filter', await page.evaluate('document.querySelectorAll("#llist .lr").length + "|" + document.getElementById("sheetlbl").textContent') === '2|2 of 5 properties');
  await page.click('#beds [data-b="0"]'); await page.type('#q', 'sample 5'); await sleep(150);
  ok('search filter', await page.evaluate('document.querySelectorAll("#llist .lr").length') === 1);
  await page.evaluate('document.getElementById("q").value="zzz";document.getElementById("q").dispatchEvent(new Event("input"))'); await sleep(100);
  ok('empty state offers to clear', await page.evaluate('!!document.getElementById("fclear")'));
  await page.click('#fclear'); await sleep(100);
  await page.evaluate('{const m=document.getElementById("pmax");m.value=300;m.dispatchEvent(new Event("input"))}'); await sleep(100);
  ok('price filter', await page.evaluate('document.querySelectorAll("#llist .lr").length + "|" + document.getElementById("pf").textContent'), await page.evaluate('document.querySelectorAll("#llist .lr").length + "|" + document.getElementById("pf").textContent'));
  await page.evaluate('{const m=document.getElementById("pmax");m.value=1000;m.dispatchEvent(new Event("input"))}');
  await page.select('#sort', 'plh'); await sleep(100);
  ok('sort low to high', await page.evaluate('[...document.querySelectorAll("#llist .lr b")].map(b=>b.textContent).join(",")') === '₹65 L,₹85 L,₹1.2 Cr,₹2.4 Cr,₹3.1 Cr');
  // ---- open from the list, then by clicking the building on the map
  await page.click('#llist .lr'); await sleep(2800);
  ok('card opens from the list', await page.evaluate('!document.getElementById("detail").hidden && document.querySelector(".dprice").firstChild.textContent') === '₹65 L');
  ok('orbit starts after the flight', await page.evaluate('__app.ctx.ctl.autoRotate'));
  await page.keyboard.press('Escape'); await sleep(200);
  ok('Esc closes the card', await page.evaluate('document.getElementById("detail").hidden'));
  const pt = await page.evaluate('(()=>{const a=__app,b=a.B[a.STATE.listings.find(l=>l.id===4).bi],c=a.ctx;c.cam.updateMatrixWorld();const v=new a.THREE.Vector3(b.cx,b.h*0.5,b.cz).project(c.cam);return [(v.x*0.5+0.5)*innerWidth,(-v.y*0.5+0.5)*innerHeight];})()');
  await page.mouse.click(pt[0], pt[1]); await sleep(600);
  ok('clicking a listed building opens its card', await page.evaluate('!document.getElementById("detail").hidden && document.querySelector(".daddr").textContent') === 'Sample 4, New Bus Stand Road', JSON.stringify(pt.map(Math.round)));
  await sleep(2500);
  // ---- nearby jump, directions link
  ok('directions link', (await page.evaluate('document.getElementById("cdir").href')).startsWith('https://www.google.com/maps/dir/?api=1&destination=11.7'));
  await page.click('.near button'); await sleep(2300);
  ok('nearby place flies the camera', await page.evaluate('!__app.ctx.flying'));
  // ---- keyboard flying
  const before = await page.evaluate('__app.ctx.ctl.target.toArray()');
  await page.keyboard.down('w'); await sleep(600); await page.keyboard.up('w');
  const after = await page.evaluate('__app.ctx.ctl.target.toArray()');
  ok('W key moves the camera', Math.hypot(after[0] - before[0], after[2] - before[2]) > 5, Math.hypot(after[0] - before[0], after[2] - before[2]).toFixed(1) + ' m');
  // ---- map tools
  await page.click('#thome'); await sleep(2000);
  await page.click('#tplan'); await sleep(1000);
  ok('plan view', await page.evaluate('document.getElementById("tplanl").textContent') === '3D');
  await page.screenshot({ path: 'out/p_plan.jpg', type: 'jpeg', quality: 85 });
  await page.click('#tplan'); await sleep(1000);
  await page.click('#tin'); await sleep(600);
  // ---- build replay
  await page.click('#replay'); await sleep(500);
  ok('build replay running, counter shown', await page.evaluate('__app.ctx.state === "run" && getComputedStyle(document.getElementById("cntbox")).display') === 'block');
  await sleep(4500); await page.screenshot({ path: 'out/p_build.jpg', type: 'jpeg', quality: 85 });
  await page.evaluate('__app.ctx.state="done"'); await sleep(300);
  // ---- time presets
  await page.click('#timebar [data-p=sunset]'); await sleep(3500);
  ok('sunset preset', await page.evaluate('Math.round(__app.tod.elev)'), await page.evaluate('__app.tod.hour.toFixed(2) + "h, sun " + __app.tod.elev.toFixed(1) + " deg"'));
  await page.screenshot({ path: 'out/p_sunset.jpg', type: 'jpeg', quality: 85 });
  await page.click('#night'); await sleep(4500);
  ok('night preset switches the theme', await page.evaluate('document.body.classList.contains("dusk")'));
  await page.click('#timebar [data-p=day]'); await sleep(4500);
  ok('day preset', await page.evaluate('!document.body.classList.contains("dusk")'));
  // ---- labels toggle
  await page.click('#morebtn'); await sleep(100);
  const n1 = await page.evaluate('document.querySelectorAll(".lbl.on").length');
  await page.click('#optlabels'); await sleep(400);
  ok('labels can be switched off', n1 > 0 && await page.evaluate('document.querySelectorAll(".lbl.on").length') === 0, n1 + ' -> 0');
  await page.click('#optlabels'); await page.keyboard.press('Escape');
  await page.close();
  // ---- deep link
  page = await open(SRC + '#listing-3');
  await sleep(3200);
  ok('shared link opens its property without the intro', await page.evaluate('!__app.ctx.introOn && !document.getElementById("detail").hidden && document.querySelector(".daddr").textContent') === 'Sample 3, Lotus Road');
  await page.close();
  // ---- recording (owner only)
  page = await open(SRC + '#admin');
  await page.type('#gp', 'correct horse 42'); await page.type('#gp2', 'correct horse 42'); await page.click('#gok');
  await page.waitForFunction('document.body.classList.contains("admin")');
  await page.click('#rec'); await sleep(400);
  ok('recording starts', await page.evaluate('document.getElementById("rec").textContent') === 'Stop recording');
  await page.click('#tour'); await sleep(3000); await page.screenshot({ path: 'out/p_rec.jpg', type: 'jpeg', quality: 85 });
  await page.click('#rec'); await sleep(1200);
  ok('recording stops, save offered', await page.evaluate('document.getElementById("rec").textContent') === 'Save video');
  await page.click('#rec'); let vid = null;
  for (let i = 0; i < 40 && !vid; i++) { await sleep(250); vid = fs.readdirSync(DL).find(f => /^thalassery-tour\.(webm|mp4)$/.test(f)); }
  ok('video file saved', !!vid && fs.statSync(path.join(DL, vid)).size > 50000, vid ? vid + ' ' + (fs.statSync(path.join(DL, vid)).size / 1024).toFixed(0) + ' KB' : 'none');
  await page.close();
  // ---- quality tiers
  for (const q of [0, 1]) {
    page = await open(SRC + '?q=' + q + '#admin');
    await sleep(1500);
    ok('tier ' + q + ' renders', await page.evaluate('__app.ctx.tier') === q);
    await page.evaluate('document.getElementById("gate").classList.remove("show")');
    await page.screenshot({ path: 'out/p_tier' + q + '.jpg', type: 'jpeg', quality: 85 });
    await page.evaluate('__app.setHour(21.5,false)'); await sleep(1500); await page.screenshot({ path: 'out/p_tier' + q + '_night.jpg', type: 'jpeg', quality: 85 });
    await page.close();
  }
} catch (e) { out.push('ERROR ' + (e && e.stack || e)); }
finally { await browser.close(); console.log(out.join('\n')); console.log('--- console problems: ' + errs.length); console.log([...new Set(errs)].slice(0, 12).join('\n')); if (errs.length || out.some(l => !l.startsWith('PASS'))) process.exitCode = 1; }
