// Frame-rate measurement with the whole interface on screen (headless Chrome on this machine only). Run it with nothing else going.
//   node test/fps_test.mjs [desktop|retina|phone] [quality level 0-3]
import puppeteer from 'puppeteer-core';
import { SRC, CHROME } from './env.mjs';
const sleep = ms => new Promise(r => setTimeout(r, ms)), only = process.argv[2], level = process.argv[3];
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--hide-scrollbars', '--mute-audio', '--no-first-run', '--disable-extensions'] });
async function measure(page, name, shot) {
  await page.evaluate('window.__f0 = __app.frames(); window.__t0 = performance.now(); undefined');
  await sleep(5000);
  // the draw calls are counted over 30 frames: shadows, reflections and the steps after the drawing are renders of their own
  const r = await page.evaluate(`(async () => { const f = (__app.frames() - window.__f0) / ((performance.now() - window.__t0) / 1000), info = __app.ctx.renderer.info, tick = () => new Promise(requestAnimationFrame);
    info.autoReset = false; await tick(); info.reset(); const n0 = __app.frames(); for (let k = 0; k < 30; k++) await tick();
    const n = Math.max(1, __app.frames() - n0), calls = Math.round(info.render.calls / n), tri = info.render.triangles / n / 1e6; info.autoReset = true;
    return f.toFixed(1) + ' fps | tier ' + __app.ctx.tier + ' | pixel ratio ' + __app.drs().ratio.toFixed(2) + ', ' + (__app.pipe() ? __app.drs().samples || 1 : 1) + ' samples | ' + calls + ' draw calls | ' + tri.toFixed(2) + ' M triangles a frame'; })()`);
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
  await page.evaluate('{ const c = __app.ctx; c.cam.position.set(60, 26, -1470); c.ctl.target.set(330, 18, -1940); c.ctl.update(); c.shadowDirty = true; }'); await sleep(2500);
  await measure(page, label + ' street, night', 'out/t_' + label + '_night_street.jpg');
  await page.evaluate('__app.setHour(17.05)'); await sleep(2500);
  await measure(page, label + ' street, sunset', 'out/t_' + label + '_sunset_street.jpg');
  await page.evaluate('__app.goHome()'); await sleep(4000);
  await measure(page, label + ' home, sunset', 'out/t_' + label + '_sunset_home.jpg');
  await page.close();
}
try {
  for (const [name, ...o] of [['desktop', 1440, 900, 1, false], ['retina', 1440, 900, 2, false], ['phone', 390, 844, 3, true]]) if (!only || only === name) await run(name, ...o, level);
} finally { await browser.close(); }
