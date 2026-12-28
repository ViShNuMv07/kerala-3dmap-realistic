// Frame-rate measurement with the whole interface on screen (headless Chrome on this machine only).
import puppeteer from 'puppeteer-core';
import { SRC, CHROME } from './env.mjs';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--hide-scrollbars', '--mute-audio', '--no-first-run', '--disable-extensions'] });
async function measure(page, name, shot) {
  await page.evaluate('window.__f0 = __app.frames(); window.__t0 = performance.now(); undefined');
  await sleep(5000);
  const r = await page.evaluate(`(() => { const f = (__app.frames() - window.__f0) / ((performance.now() - window.__t0) / 1000), i = __app.ctx.renderer.info.render;
    return f.toFixed(1) + ' fps | tier ' + __app.ctx.tier + ' | pixel ratio ' + __app.ctx.renderer.getPixelRatio().toFixed(2) + ' | ' + i.calls + ' draw calls | ' + Math.round(i.triangles / 1000) + 'k triangles'; })()`);
  console.log(name.padEnd(28) + r);
  if (shot) await page.screenshot({ path: shot, type: 'jpeg', quality: 88 });
}
async function run(label, w, h, dpr, mobile, q) {
  const page = await browser.newPage(); await page.setViewport({ width: w, height: h, deviceScaleFactor: dpr, isMobile: mobile, hasTouch: mobile });
  await page.goto(SRC + (q != null ? '?q=' + q : ''), { waitUntil: 'load' }); await page.waitForFunction('window.__app && window.__app.ctx.ready', { timeout: 120000 });
  await page.evaluate('__app.endIntro(true)'); await sleep(2500);
  await measure(page, label + ' home, day');
  await page.evaluate('__app.setHour(21.5)'); await sleep(2500);
  await measure(page, label + ' home, night', 'out/t_' + label + '_night_home.jpg');
  await page.evaluate('{ const c = __app.ctx; c.cam.position.set(-1100, 40, -120); c.ctl.target.set(-1347, 12, -189); c.ctl.update(); c.shadowDirty = true; }'); await sleep(2500);
  await measure(page, label + ' street, night', 'out/t_' + label + '_night_street.jpg');
  await page.evaluate('__app.setHour(16.77)'); await sleep(2500);
  await measure(page, label + ' street, sunset', 'out/t_' + label + '_sunset_street.jpg');
  await page.evaluate('{ const c = __app.ctx; c.cam.position.set(900, 760, 1250); c.ctl.target.set(0, 0, 0); c.ctl.update(); c.shadowDirty = true; }'); await sleep(2500);
  await measure(page, label + ' home, sunset', 'out/t_' + label + '_sunset_home.jpg');
  await page.close();
}
try {
  await run('desktop', 1440, 900, 1, false);
  await run('retina', 1440, 900, 2, false);
  await run('phone', 390, 844, 3, true);
} finally { await browser.close(); }
