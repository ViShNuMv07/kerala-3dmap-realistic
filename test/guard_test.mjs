// Safeguards for real phones, simulated: a browser that caps the page at 30 frames a second, a very slow processor,
// and a graphics context that is taken away and never returned.
import puppeteer from 'puppeteer-core';
const sleep = ms => new Promise(r => setTimeout(r, ms));
import { SRC, CHROME } from './env.mjs';
const only = process.argv[2] || 'all';
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--hide-scrollbars', '--mute-audio', '--no-first-run', '--disable-extensions'] });
const CAP = `(() => { const raf = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = f => raf(() => raf(t => f(t))); })()`;
// Looks at the 3D canvas right after each frame of the map, which is what the browser is about to show. Changing the
// resolution empties the canvas, so a change made after the frame was drawn shows one empty frame: a visible flash.
const PROBE = `(() => { const r = __app.ctx.renderer, gl = r.getContext(), cv = r.domElement, px = new Uint8Array(4), raf = window.requestAnimationFrame.bind(window);
  const P = window.__probe = { changes: 0, empty: 0 }; let w = cv.width, n = __app.frames();
  window.requestAnimationFrame = f => raf(t => { f(t); if (__app.frames() === n) return; n = __app.frames();
    if (cv.width !== w) { w = cv.width; P.changes++; }
    const d = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING), rd = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING); gl.bindFramebuffer(gl.FRAMEBUFFER, null); let sum = 0;
    for (const [x, y] of [[0.5, 0.5], [0.3, 0.3], [0.7, 0.4], [0.6, 0.7], [0.45, 0.2]]) { gl.readPixels(Math.floor(cv.width * x), Math.floor(cv.height * y), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); sum += px[0] + px[1] + px[2]; }
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, d); gl.bindFramebuffer(gl.READ_FRAMEBUFFER, rd); if (!sum) P.empty++; }); })()`;
let pass = 0, fail = 0; const ok = (c, name, extra) => { console.log((c ? 'PASS ' : 'FAIL ') + name + (extra ? '  [' + extra + ']' : '')); c ? pass++ : fail++; };
async function open(opts) {
  const page = await browser.newPage(); await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  page.errs = []; page.on('pageerror', e => page.errs.push(String(e).slice(0, 200)));
  if (opts.cap) await page.evaluateOnNewDocument(CAP);
  if (opts.calm) await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await page.goto(SRC + (opts.q || ''), { waitUntil: 'load' }); await page.waitForFunction('window.__app && window.__app.ctx.ready', { timeout: 120000 });
  return page;
}
async function trace(page, secs) {
  const out = [];
  for (let i = 0; i < secs; i++) { const a = await page.evaluate('[__app.frames(), __app.ctx.renderer.getPixelRatio(), __app.ctx.introOn]'); await sleep(1000); const b = await page.evaluate('__app.frames()'); out.push([b - a[0], a[1], a[2]]); }
  return out;
}
const show = t => t.map(x => x[1].toFixed(2) + (x[2] ? 'i' : '') + '@' + x[0]).join(' ');
try {
  if (only === 'all' || only === 'cap') {
    let p = await open({ cap: true }); let t = await trace(p, 30); console.log('  30 fps cap, with the opening:  ' + show(t));
    ok(t.every(x => x[1] > 1.49), '30 fps cap seen during the opening: resolution is never lowered');
    ok(t.slice(3).every(x => x[0] >= 27 && x[0] <= 33), 'page really ran at about 30 fps', 'fps ' + Math.min(...t.map(x => x[0])) + '-' + Math.max(...t.map(x => x[0])));
    await p.close();
    p = await open({ cap: true, calm: true }); await p.evaluate(PROBE); t = await trace(p, 34); console.log('  30 fps cap, no opening:        ' + show(t));
    ok(Math.min(...t.map(x => x[1])) < 1.0, 'without the opening the resolution is first tried lower');
    ok(t.slice(-6).every(x => x[1] > 1.49), '… and handed back in full once it proves useless', 'last ' + t[t.length - 1][1].toFixed(2));
    const back = t.findIndex((x, i) => i > 3 && x[1] > 1.49 && t.slice(0, i).some(y => y[1] < 1)); console.log('  full resolution back after about ' + back + ' s');
    const pr = await p.evaluate('window.__probe'); ok(pr.changes > 1 && pr.empty === 0, 'no empty frame when the resolution changes (no flash)', pr.changes + ' changes, ' + pr.empty + ' empty frames');
    await p.close();
    p = await open({ calm: true }); t = await trace(p, 12); console.log('  no cap, no opening:            ' + show(t));
    ok(t.every(x => x[1] > 1.49) && t.slice(2).every(x => x[0] >= 57), 'normal phone: full resolution at 60 fps');
    await p.close();
  }
  if (only === 'all' || only === 'slow') {
    const p = await open({});
    ok(await p.evaluate('__app.ctx.tier') === 1, 'emulated phone starts on the balanced level');
    await p.emulateCPUThrottling(45);       // script alone takes several frames' worth of time: the processor is the brake
    let told = null; const t = [];
    for (let i = 0; i < 90 && !told; i++) { await sleep(1000); const s = await p.evaluate(`[__app.ctx.renderer.getPixelRatio(), document.getElementById('toast').className, document.getElementById('toast').textContent, localStorage.getItem('gfx-auto')]`); t.push(s[0].toFixed(2)); if (/act/.test(s[1])) told = s; }
    console.log('  slow processor, pixel ratio each second: ' + t.join(' '));
    ok(t.every(x => +x > 1.49), 'processor-bound device: resolution is left alone (fewer pixels would not help)');
    ok(!!told, 'slow device: a tappable note appears', told ? told[2] : 'none after 90 s');
    ok(told && /"t":0/.test(told[3] || ''), 'slow device: the lighter level is remembered for the next visit', told && told[3]);
    await p.emulateCPUThrottling(1);        // the note stays for 14 s: stop slowing the page down before using it
    await p.screenshot({ path: 'out/g_slow.jpg', type: 'jpeg', quality: 85 });
    if (told) {
      await Promise.all([p.waitForNavigation({ waitUntil: 'load', timeout: 60000 }), p.evaluate(`setTimeout(() => document.getElementById('toast').click(), 30); undefined`)]);
      await p.waitForFunction('window.__app && window.__app.ctx.ready', { timeout: 120000 });
      ok(await p.evaluate('__app.ctx.tier') === 0, 'tapping the note reloads the map on the fast level');
      ok(await p.evaluate(`document.getElementById('optgfx').options[0].textContent`) === 'Auto (Fast)', 'the menu shows Auto (Fast)');
      await p.evaluate(`localStorage.setItem('gfx-auto', JSON.stringify({ t: 0, at: Date.now() - 15 * 864e5 }))`); await p.reload({ waitUntil: 'load' }); await p.waitForFunction('window.__app && window.__app.ctx.ready', { timeout: 120000 });
      ok(await p.evaluate('__app.ctx.tier') === 1, 'the note expires after two weeks');
      await p.evaluate(`localStorage.removeItem('gfx-auto')`);
    }
    ok(p.errs.length === 0, 'no script errors', p.errs.join(' | ')); await p.close();
  }
  if (only === 'all' || only === 'lost') {
    const p = await open({ calm: true }); await sleep(1500);
    await p.evaluate('window.__lose = __app.ctx.renderer.getContext().getExtension("WEBGL_lose_context"); window.__lose.loseContext(); undefined'); await sleep(800);
    ok(!(await p.evaluate(`document.getElementById('lost').classList.contains('show')`)), 'a context that comes straight back shows no notice'); 
    await p.evaluate('window.__lose.restoreContext(); undefined'); await sleep(3500);
    ok(!(await p.evaluate(`document.getElementById('lost').classList.contains('show')`)) && !(await p.evaluate('__app.ctx.renderer.getContext().isContextLost()')), 'context restored, map running again');
    await p.evaluate('window.__lose.loseContext(); undefined'); await sleep(3400);
    ok(await p.evaluate(`document.getElementById('lost').classList.contains('show')`), 'context not returned: the notice appears');
    await p.screenshot({ path: 'out/g_lost.jpg', type: 'jpeg', quality: 85 });
    await p.click('#llater'); ok(!(await p.evaluate(`document.getElementById('lost').classList.contains('show')`)), '"Not now" closes the notice');
    await p.evaluate(`document.getElementById('lost').classList.add('show')`);
    await Promise.all([p.waitForNavigation({ waitUntil: 'load', timeout: 60000 }), p.click('#lgo')]);
    await p.waitForFunction('window.__app && window.__app.ctx.ready', { timeout: 120000 }); await sleep(1200);
    ok(!(await p.evaluate('__app.ctx.renderer.getContext().isContextLost()')), '"Reload the map" brings the map back');
    ok(p.errs.length === 0, 'no script errors', p.errs.join(' | ')); await p.close();
  }
  console.log(pass + ' passed, ' + fail + ' failed'); if (fail) process.exitCode = 1;
} catch (e) { console.log('ERROR ' + (e && e.stack || e)); process.exitCode = 1; }
finally {
  // after a heavy CPU slow-down headless Chrome can take minutes to shut down by itself: ask nicely, then insist
  const proc = browser.process();
  await Promise.race([browser.close().catch(() => {}), sleep(4000)]);
  try { if (proc && proc.exitCode == null) proc.kill('SIGKILL'); } catch (e) { /* already gone */ }
}
process.exit(process.exitCode || 0);        // a leftover handle of the browser connection can otherwise keep this script alive for minutes

