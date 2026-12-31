// End-to-end check of the owner tools: password set-up, add + place a listing, add a label, settings,
// download the updated site, reopen the downloaded file and log in.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
import { SRC, CHROME } from './env.mjs';
const DL = path.resolve('dl'); for (const f of fs.readdirSync(DL)) fs.rmSync(path.join(DL, f));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--hide-scrollbars', '--mute-audio', '--no-first-run', '--disable-extensions'] });
const out = [];
const ok = (name, cond, extra) => { out.push((cond ? 'PASS ' : 'FAIL ') + name + (extra ? '  -> ' + extra : '')); };
async function open(url, w = 1440, h = 900) {
  const page = await browser.newPage(); await page.setViewport({ width: w, height: h, deviceScaleFactor: 1 });
  page.on('console', m => { if (/^(error|warn)/.test(m.type())) console.log('[' + m.type() + ']', m.text().slice(0, 400)); });
  page.on('pageerror', e => console.log('[pageerror]', String(e.message).slice(0, 800)));
  const c = await page.createCDPSession(); await c.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: DL });
  await page.goto(url, { waitUntil: 'load' }); await page.waitForFunction('window.__app && window.__app.ctx.ready', { timeout: 120000 });
  return page;
}
const clickBuilding = async (page, bi) => {
  const pt = await page.evaluate(i => { const a = __app, b = a.B[i], c = a.ctx; a.cancelFly(); c.cam.position.set(b.cx + 70, 110, b.cz + 110); c.ctl.target.set(b.cx, 0, b.cz); c.ctl.update(); c.cam.updateMatrixWorld(); const v = new a.THREE.Vector3(b.cx, b.h, b.cz).project(c.cam); return [(v.x * 0.5 + 0.5) * innerWidth, (-v.y * 0.5 + 0.5) * innerHeight]; }, bi);
  await sleep(400); await page.mouse.click(pt[0], pt[1]); await sleep(300); return pt;
};
try {
  let page = await open(SRC + '#admin');
  ok('intro does not run on #admin', await page.evaluate('!__app.ctx.introOn'));
  ok('gate shown in set-up mode', await page.evaluate('document.getElementById("gate").classList.contains("show") && document.getElementById("gt").textContent'), await page.evaluate('document.getElementById("gt").textContent'));
  await page.screenshot({ path: 'out/i_gate.jpg', type: 'jpeg', quality: 85 });
  await page.type('#gp', 'short'); await page.type('#gp2', 'short'); await page.click('#gok'); await sleep(200);
  ok('short password refused', await page.evaluate('document.getElementById("ge").textContent') === 'Use at least 8 characters.');
  await page.evaluate('document.getElementById("gp").value="";document.getElementById("gp2").value=""');
  await page.type('#gp', 'correct horse 42'); await page.type('#gp2', 'correct horse 43'); await page.click('#gok'); await sleep(200);
  ok('mismatch refused', await page.evaluate('document.getElementById("ge").textContent') === 'The two passwords do not match.');
  await page.evaluate('document.getElementById("gp2").value=""'); await page.type('#gp2', 'correct horse 42'); await page.click('#gok');
  await page.waitForFunction('document.body.classList.contains("admin")', { timeout: 20000 });
  ok('admin unlocked, tabs visible', await page.evaluate('getComputedStyle(document.getElementById("tabs")).display !== "none" && getComputedStyle(document.getElementById("rec")).display !== "none"'));
  ok('dirty bar visible after setting a password', await page.evaluate('getComputedStyle(document.getElementById("pubbar")).display') === 'flex');
  await sleep(600); await page.screenshot({ path: 'out/i_admin.jpg', type: 'jpeg', quality: 85 });
  // add a listing
  await page.click('#tabs [data-t=manage]'); await sleep(200);
  await page.type('#fa', '14 Al Safa Street, Al Wasl'); await page.type('#fp', '1.35M'); await page.type('#fb', '3'); await page.type('#fba', '2'); await page.type('#far', '1850'); await page.select('#fty', 'Villa'); await page.type('#ft', 'Park facing, <b>freshly</b> painted');
  await page.screenshot({ path: 'out/i_manage.jpg', type: 'jpeg', quality: 85 });
  await page.click('#fplace'); await sleep(300);
  ok('pick mode toast', (await page.evaluate('document.getElementById("toast").textContent')).startsWith('Click the building'));
  await clickBuilding(page, 4100); await sleep(3200);
  const l6 = await page.evaluate('JSON.stringify(__app.STATE.listings.find(l => l.id === 6))');
  ok('listing placed on the clicked building', JSON.parse(l6).bi === 4100, l6);
  ok('detail card open with escaped text', await page.evaluate('!document.getElementById("detail").hidden && document.querySelector(".dtext").textContent') === 'Park facing, <b>freshly</b> painted');
  await page.screenshot({ path: 'out/i_placed.jpg', type: 'jpeg', quality: 85 });
  // edit it
  await page.click('#dedit'); await sleep(200);
  ok('edit form filled', await page.evaluate('document.getElementById("fa").value + "|" + document.getElementById("fp").value + "|" + document.getElementById("fplace").textContent') === '14 Al Safa Street, Al Wasl|1.35M|Save changes');
  await page.evaluate('document.getElementById("fp").value=""'); await page.type('#fp', '1.4M'); await page.click('#fplace'); await sleep(300);
  ok('edit saved', await page.evaluate('__app.STATE.listings.find(l => l.id === 6).price') === 1400000);
  // bulk import
  await page.click('#tabs [data-t=manage]'); await sleep(100);
  await page.evaluate('document.getElementById("fbulk").value = "9 Al Attar Street | 950K | 2 | Near the park | 25.2002,55.2620\\nNo place given | 400K | 1 | note"');
  await page.click('#fimp'); await sleep(300);
  ok('bulk import', await page.evaluate('__app.STATE.listings.length') === 8, await page.evaluate('document.getElementById("toast").textContent'));
  ok('imported one is on a building', await page.evaluate('__app.STATE.listings[6].bi != null && __app.STATE.listings[6].price === 950000 && __app.STATE.listings[7].bi == null'));
  await page.screenshot({ path: 'out/i_list.jpg', type: 'jpeg', quality: 85 });
  // label
  await page.click('#tabs [data-t=labels]'); await sleep(100); await page.type('#ln', 'Test Market'); await page.click('#lplace'); await sleep(200);
  await page.mouse.click(900, 500); await sleep(400);
  ok('label added', await page.evaluate('__app.STATE.labels.length') === 2, await page.evaluate('JSON.stringify(__app.STATE.labels[1])'));
  // settings
  await page.click('#tabs [data-t=set]'); await sleep(100);
  await page.evaluate('document.getElementById("sb").value=""'); await page.type('#sb', 'Test Realty'); await page.type('#sw', '+971 50 000 0000');
  ok('brand applied', await page.evaluate('document.getElementById("brandname").textContent + "|" + document.title + "|" + __app.STATE.wa') === 'Test Realty|Test Realty|971500000000');
  await page.screenshot({ path: 'out/i_settings.jpg', type: 'jpeg', quality: 85 });
  // view as customer and back
  await page.click('#morebtn'); await sleep(100); await page.click('#viewas'); await sleep(300);
  ok('view as customer', await page.evaluate('!document.body.classList.contains("admin") && document.body.classList.contains("viewas") && getComputedStyle(document.getElementById("backadm")).display') === 'flex');
  await page.click('#backadm'); await sleep(300);
  ok('back to admin without the password again', await page.evaluate('document.body.classList.contains("admin")'));
  // download
  await page.click('#pubgo'); let file = path.join(DL, 'index.html');
  for (let i = 0; i < 60 && !fs.existsSync(file); i++) await sleep(250);
  ok('download written', fs.existsSync(file), fs.existsSync(file) ? (fs.statSync(file).size / 1024).toFixed(0) + ' KB' : '');
  ok('dirty flag cleared', await page.evaluate('!document.body.classList.contains("dirty")'));
  await page.close();
  // reopen the downloaded copy
  const html = fs.readFileSync(file, 'utf8');
  const st = JSON.parse(/<script id="state" type="application\/json">([\s\S]*?)<\/script>/.exec(html)[1]);
  ok('saved state', st.brand === 'Test Realty' && st.listings.length === 8 && st.labels.length === 2 && st.pw && st.pw.i === 150000 && st.wa === '971500000000', JSON.stringify({ brand: st.brand, n: st.listings.length, labels: st.labels.length, pw: !!st.pw }));
  ok('title rewritten', /<title>Test Realty<\/title>/.test(html));
  page = await open('file://' + file + '#admin');
  ok('gate asks for the password', await page.evaluate('document.getElementById("gt").textContent') === 'Admin login');
  await page.type('#gp', 'wrong password'); await page.click('#gok'); await page.waitForFunction('document.getElementById("ge").textContent !== ""', { timeout: 20000 });
  ok('wrong password refused', await page.evaluate('document.getElementById("ge").textContent + "|" + document.body.classList.contains("admin")') === 'Wrong password.|false');
  await page.evaluate('document.getElementById("gp").value=""'); await page.type('#gp', 'correct horse 42'); await page.click('#gok');
  await page.waitForFunction('document.body.classList.contains("admin")', { timeout: 20000 });
  ok('right password unlocks the downloaded copy', true);
  ok('listings survive the round trip', await page.evaluate('document.querySelectorAll("#llist .lr").length') === 8);
  await sleep(800); await page.screenshot({ path: 'out/i_reopened.jpg', type: 'jpeg', quality: 85 });
  // customers see the WhatsApp link
  await page.evaluate('location.hash = ""'); await sleep(300);
  await page.evaluate('__app.openCard(6, false)'); await sleep(300);
  const wa = await page.evaluate('document.getElementById("cwa").href');
  ok('WhatsApp link', wa.startsWith('https://wa.me/971500000000?text=Hi%2C%20I%20am%20interested%20in%20this%20property%3A%2014%20Al%20Safa%20Street'), wa.slice(0, 140));
  ok('unplaced listing hidden from customers', await page.evaluate('document.querySelectorAll("#llist .lr").length') === 7);
  // clear all (two presses)
  await page.evaluate('location.hash = "#admin"'); await sleep(300); await page.click('#tabs [data-t=manage]'); await sleep(100);
  await page.evaluate('document.getElementById("fclr").click()'); await sleep(100);
  ok('clear all asks twice', await page.evaluate('__app.STATE.listings.length + "|" + document.getElementById("fclr").textContent') === '8|Press again to delete all 8');
  await page.evaluate('document.getElementById("fclr").click()'); await sleep(200);
  ok('clear all', await page.evaluate('__app.STATE.listings.length') === 0);
  await page.close();
} catch (e) { out.push('ERROR ' + (e && e.stack || e)); }
finally { await browser.close(); console.log(out.join('\n')); if (out.some(l => !l.startsWith('PASS'))) process.exitCode = 1; }
