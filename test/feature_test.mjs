// Checks of the visitor features: filters, deep link, build replay, recording, keyboard flying, the tour, quality tiers and
// what each of them switches on (reflections, soft shadows, light shafts, bloom, multisampling).
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
import { SRC, CHROME } from './env.mjs';
const only = process.argv[2] || 'all', part = n => only === 'all' || only === n;           // 'opening', 'visit' or 'tiers' runs one part of the checks
const DL = path.resolve('dl'); for (const f of fs.readdirSync(DL)) fs.rmSync(path.join(DL, f));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--hide-scrollbars', '--mute-audio', '--no-first-run', '--disable-extensions'] });
const out = [], errs = [];
const ok = (name, cond, extra) => { out.push((cond ? 'PASS ' : 'FAIL ') + name + (extra != null ? '  -> ' + extra : '')); };
async function open(url, w = 1440, h = 900, mobile = false) {
  const page = await browser.newPage(); await page.setViewport({ width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile });
  page.on('console', m => { if (/^(error|warn)/.test(m.type())) errs.push('[' + m.type() + '] ' + m.text().slice(0, 300)); });
  page.on('pageerror', e => errs.push('[pageerror] ' + String(e.message).slice(0, 600)));
  const c = await page.createCDPSession(); await c.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: DL });
  await page.goto(url, { waitUntil: 'load' }); await page.waitForFunction('window.__app && window.__app.ctx.ready', { timeout: 120000 });
  return page;
}
try {
  let page;
  if (part('opening')) {
  // ---- a visitor who lets the opening play to its end, and plays it once more
  page = await open(SRC + '?q=2');
  const mem = () => page.evaluate('__app.ctx.renderer.info.memory.textures'), t0 = Date.now(), globe = await mem();
  await sleep(2300); ok('the title stands over the globe', await page.evaluate('+getComputedStyle(document.getElementById("intro")).opacity > 0.9'));
  await page.screenshot({ path: 'out/p_globe.jpg', type: 'jpeg', quality: 85 });
  await page.waitForFunction('!__app.ctx.introOn', { timeout: 20000 }).catch(() => {}); const secs = (Date.now() - t0) / 1000, city = await mem();
  ok('the opening ends by itself after 13 seconds', secs > 11 && secs < 15.5, secs.toFixed(1) + ' s');
  ok('… and hands back the memory of the globe', city < globe, globe + ' -> ' + city + ' textures');
  await page.waitForFunction('__app.ctx.state === "done"', { timeout: 12000 }).catch(() => {});
  ok('… and the city has built itself to the end', await page.evaluate('__app.ctx.state === "done" && !document.body.classList.contains("intro")'));
  await page.click('#morebtn'); await sleep(300); await page.click('#introbtn'); await sleep(2300);
  ok('the menu plays it again, with its pictures', await page.evaluate('__app.ctx.introOn') && await mem() === city + 3 && await page.evaluate('+getComputedStyle(document.getElementById("intro")).opacity > 0.9'), city + ' -> ' + await mem() + ' textures');
  await page.click('#iskip'); await sleep(400);
  ok('skipping it hands them back too', await page.evaluate('!__app.ctx.introOn && __app.ctx.state === "done"') && await mem() === city);
  await page.close();
  }
  if (part('visit')) {
  // ---- first visit: intro runs, skip works
  page = await open(SRC);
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
  ok('sort low to high', await page.evaluate('[...document.querySelectorAll("#llist .lr b")].map(b=>b.textContent).join(",")') === '2.6M,3.6M,5.4M,11.5M,18M'.split(',').map(p => 'AED\u00a0' + p).join(','));
  // ---- open from the list, then by clicking the building on the map
  await page.click('#llist .lr'); await sleep(2800);
  ok('card opens from the list', await page.evaluate('!document.getElementById("detail").hidden && document.querySelector(".dprice").firstChild.textContent') === 'AED\u00a02.6M');
  ok('orbit starts after the flight', await page.evaluate('__app.ctx.ctl.autoRotate'));
  await page.keyboard.press('Escape'); await sleep(200);
  ok('Esc closes the card', await page.evaluate('document.getElementById("detail").hidden'));
  const pt = await page.evaluate('(()=>{const a=__app,b=a.B[a.STATE.listings.find(l=>l.id===4).bi],c=a.ctx;c.cam.updateMatrixWorld();const v=new a.THREE.Vector3(b.cx,b.h*0.5,b.cz).project(c.cam);return [(v.x*0.5+0.5)*innerWidth,(-v.y*0.5+0.5)*innerHeight];})()');
  await page.mouse.click(pt[0], pt[1]); await sleep(600);
  ok('clicking a listed building opens its card', await page.evaluate('!document.getElementById("detail").hidden && document.querySelector(".daddr").textContent') === 'Sample 4, Marasi Drive, Business Bay', JSON.stringify(pt.map(Math.round)));
  await sleep(2500);
  // ---- nearby jump, directions link
  ok('directions link', (await page.evaluate('document.getElementById("cdir").href')).startsWith('https://www.google.com/maps/dir/?api=1&destination=25.18'));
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
  ok('shared link opens its property without the intro', await page.evaluate('!__app.ctx.introOn && !document.getElementById("detail").hidden && document.querySelector(".daddr").textContent') === 'Sample 3, 52a Street, Al Wasl');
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
  for (let i = 0; i < 40 && !vid; i++) { await sleep(250); vid = fs.readdirSync(DL).find(f => /^dubai-tour\.(webm|mp4)$/.test(f)); }
  ok('video file saved', !!vid && fs.statSync(path.join(DL, vid)).size > 50000, vid ? vid + ' ' + (fs.statSync(path.join(DL, vid)).size / 1024).toFixed(0) + ' KB' : 'none');
  await page.close();
  }
  // ---- quality tiers
  // draws one frame and looks at a small copy of it: how bright it is on average, and how much it varies
  const LOOK = '(() => { __app.render(); const c = document.createElement("canvas"); c.width = 96; c.height = 60; const g = c.getContext("2d"); g.drawImage(__app.ctx.renderer.domElement, 0, 0, 96, 60); const d = g.getImageData(0, 0, 96, 60).data; let s = 0, q = 0; for (let i = 0; i < d.length; i += 4) { const v = (d[i] + d[i + 1] + d[i + 2]) / 3; s += v; q += v * v; } const n = d.length / 4; return [s / n, Math.sqrt(q / n - s * s / n / n)]; })()';
  for (const q of part('tiers') ? [0, 1, 2, 3] : []) {
    page = await open(SRC + '?q=' + q + '#admin'); const shaders = 'new Set(__app.ctx.renderer.info.programs.map(p => p.id)).size + ":" + Math.max(...__app.ctx.renderer.info.programs.map(p => p.id))', ready = await page.evaluate(shaders);
    await page.evaluate('document.getElementById("gate").classList.remove("show")'); await sleep(1500);
    const day = await page.evaluate(LOOK), fmt = v => v.map(x => x.toFixed(0)).join(' +- ');
    ok('tier ' + q + ' renders', await page.evaluate('__app.ctx.tier') === q && day[0] > 90 && day[0] < 215 && day[1] > 20, 'brightness ' + fmt(day));
    await page.screenshot({ path: 'out/p_tier' + q + '.jpg', type: 'jpeg', quality: 85 });
    // low over Burj Lake: water in the picture, the towers mirrored in it
    await page.evaluate('{ const c = __app.ctx; __app.cancelFly(); c.cam.position.set(300, 60, 520); c.ctl.target.set(60, 0, 200); c.ctl.update(); c.shadowDirty = true; }'); await sleep(900);
    const on = await page.evaluate('(() => { const u = __app.U, p = __app.pipe(); return [!!p, u.uEnvOn.value, u.uMirrorOn.value, u.uFarShOn.value, p ? __app.drs().samples : 0, !!(p && p.ao && p.vol), p ? p.mips.length : 0].map(Number).join(); })()');
    ok('tier ' + q + (q < 2 ? ' draws straight to the screen by day' : ' has reflections, water mirror, city-wide shadows, contact shade, light shafts and bloom'), q < 2 ? on === '0,0,0,0,0,0,0' : /^1,1,1,1,\d,1,6$/.test(on) && (q < 3 || +on.split(',')[4] >= 2), on);
    await page.evaluate('__app.setHour(21.5,false)'); await sleep(1500); const night = await page.evaluate(LOOK);
    ok('tier ' + q + ' at night: dark, with lights', night[0] < 75 && night[1] > 8, 'brightness ' + fmt(night));
    await page.screenshot({ path: 'out/p_tier' + q + '_night.jpg', type: 'jpeg', quality: 85 });
    ok('tier ' + q + ': no graphics errors', await page.evaluate('__app.ctx.renderer.getContext().getError()') === 0);
    if (q > 1) {                     // a shader compiled later stops the picture, for seconds on a first visit; the build animation once needed nine new ones
      await page.evaluate('{ const c = __app.ctx; c.cam.position.set(-1930, 40, 215); c.ctl.target.set(-1960, 3, 170); c.ctl.update(); __app.setHour(17.4, false); }'); await sleep(900);
      await page.evaluate('__app.goHome(); __app.startBuild(); undefined'); await sleep(1500); const later = await page.evaluate(shaders); await page.evaluate('__app.startIntro(); __app.endIntro(true); undefined');      // (which finishes the city at once)
      ok('tier ' + q + ': every shader was ready before the map appeared', later === ready, ready + ' -> ' + later);
      ok('tier ' + q + ': the canvas has the full resolution of the screen', await page.evaluate('(() => { const c = __app.ctx.renderer.domElement, d = Math.min(devicePixelRatio, 2); return c.width === Math.floor(innerWidth * d) && c.height === Math.floor(innerHeight * d) && __app.drs().ratio <= d * 1.51; })()'));
    }
    if (q === 3) {                   // the graphics context is taken away and given back: everything has to be drawn anew
      await page.evaluate('__app.setHour(10,false)'); await sleep(1500); const was = await page.evaluate(LOOK);
      await page.evaluate('window.__lose = __app.ctx.renderer.getContext().getExtension("WEBGL_lose_context"); window.__lose.loseContext(); undefined'); await sleep(600);
      await page.evaluate('window.__lose.restoreContext(); undefined'); await sleep(3500); const now = await page.evaluate(LOOK);
      ok('tier 3 looks the same after a lost graphics context', Math.abs(was[0] - now[0]) < 6 && Math.abs(was[1] - now[1]) < 6 && await page.evaluate('__app.ctx.renderer.getContext().getError()') === 0, fmt(was) + ' -> ' + fmt(now));
      await page.screenshot({ path: 'out/p_restored.jpg', type: 'jpeg', quality: 85 });
    }
    if (q === 0) {                   // the flight path: it finds the road, keeps clear of the roofs and never jumps
      const t = await page.evaluate('(() => { const t = __app.tourPath(), P = t.pos; let m = 0; for (let i = 1; i < t.n; i++) m = Math.max(m, Math.hypot(P[i * 3] - P[i * 3 - 3], P[i * 3 + 1] - P[i * 3 - 2], P[i * 3 + 2] - P[i * 3 - 1]) * 60); return [t.road, t.fixed, Math.round(m)]; })()');
      ok('tour path', t[0] === true && t[1] < 60 && t[2] < 400, 'road found ' + t[0] + ', lifted over roofs ' + t[1] + ' of ' + 52 * 60 + ' steps, fastest ' + t[2] + ' m/s');
    }
    await page.close();
  }
} catch (e) { out.push('ERROR ' + (e && e.stack || e)); }
finally { await browser.close(); console.log(out.join('\n')); console.log('--- console problems: ' + errs.length); console.log([...new Set(errs)].slice(0, 12).join('\n')); if (errs.length || out.some(l => !l.startsWith('PASS'))) process.exitCode = 1; }
