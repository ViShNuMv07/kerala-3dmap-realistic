// Start-up: build the city in stages behind the loader, switch on the interface, then run the frame loop.
import { THREE, U, ctx, $, STATE } from './core.js';
import { initEngine, HOME_AT, render, sunFollow, keepInBounds, adapt, cadence, warmUp, drs } from './engine.js';
import { updateAtmo, setHour, tod } from './atmo.js';
import { pipe } from './post.js';
import { buildBuildings, B } from './buildings.js';
import { buildGround } from './ground.js';
import { buildRoads } from './roads.js';
import { planTrees, buildTrees, updateTrees } from './scenery.js';
import { buildLights, updateLights } from './lights.js';
import { buildLandmarks } from './landmarks.js';
import { buildDetails } from './details.js';
import { updateTiles } from './tiles.js';
import { initTextures } from './textures.js';
import { buildTraffic, updateTraffic, buildTrains } from './traffic.js';
import { buildTick, startBuild, holdBuild, total } from './anim.js';
import { initUI, closePops, toast } from './ui.js';
import { initListings, tagStep, openCard, closeCard } from './listings.js';
import { initLabels, labelStep } from './labels.js';
import { initAdmin } from './admin.js';
import { initTour, tourStep, drawRec, startTour, endTour, seekTour, tourPath } from './tour.js';
import { initIntro, introDue, preloadIntro, prepareIntro, introStep, earth, startIntro, endIntro } from './intro.js';
import { flyStep, moveStep, cancelFly, goHome, flyToPoint } from './camera.js';

const bar = $('bootbar'), msg = $('boots'), log = [];
/** let the browser paint the loader between the heavy steps */
const paint = () => new Promise(res => { let done = false; const go = () => { if (!done) { done = true; res(); } }; requestAnimationFrame(() => setTimeout(go, 0)); setTimeout(go, 90); });
async function stage(pct, text, f) {
  if (msg) msg.textContent = text; if (bar) bar.style.width = pct + '%';
  await paint(); const a = performance.now(), r = await f(); log.push(text + ' ' + Math.round(performance.now() - a) + 'ms'); return r;
}
function fail(e) {
  console.error(e);
  const box = $('boot'); if (!box) return;
  box.querySelector('.bt').textContent = 'The 3D map could not start';
  box.querySelector('.bb').style.display = 'none';
  $('boots').textContent = 'This device or browser does not support the 3D graphics the map needs. Please try a recent version of Chrome, Edge, Safari or Firefox.';
}

let last = 0, frames = 0;
function frame() {
  requestAnimationFrame(frame);
  const now = performance.now(), raw = (now - last) / 1000, dt = Math.min(0.1, raw); last = now; frames++;
  U.uTime.value += dt;
  buildTick();
  updateAtmo(dt);
  const globe = introStep();
  tourStep(); flyStep(); moveStep(dt);
  if (!ctx.touring && !ctx.flying && !ctx.introOn) { ctx.ctl.update(); keepInBounds(); }
  if (globe) { const E = earth(); render(E.scene, E.cam); }
  else { sunFollow(); updateTrees(); updateTiles(); updateTraffic(dt); updateLights(); render(); }
  tagStep(); labelStep(); drawRec();
  if (globe) cadence(raw); else adapt(raw, (performance.now() - now) / 1000);       // the globe says nothing about how heavy the city is, but it shows the screen's own rhythm
}

async function boot() {
  const t0 = performance.now();
  initEngine(); if (introDue()) preloadIntro();
  await stage(3, 'Unpacking the surfaces', initTextures);
  await stage(6, 'Raising the buildings', () => { buildBuildings(); buildLandmarks(); });
  let trees; await stage(34, 'Planting trees', () => { trees = planTrees(); });
  await stage(44, 'Laying out parks and water', () => buildGround(trees));
  await stage(62, 'Paving the roads', buildRoads);
  await stage(72, 'Growing the canopy', buildTrees);
  await stage(76, 'Furnishing the roofs', buildDetails);
  await stage(80, 'Switching on the street lights', buildLights);
  await stage(84, 'Starting the traffic', () => { buildTraffic(); buildTrains(); });
  await stage(90, 'Opening the map', () => { initUI(); initListings(); initLabels(); initTour(); initAdmin(); });
  $('of').textContent = 'of ' + total().toLocaleString('en-US');
  $('replay').onclick = () => { if (ctx.introOn) return; closePops(); endTour(false); startBuild(); };
  ctx.ctl.target.copy(HOME_AT); ctx.aim = HOME_AT; ctx.ctl.update();
  // compile the shaders now so the first frames do not stutter
  await stage(96, 'Warming up the graphics', () => warmUp(() => { updateTrees(); updateTiles(); updateTraffic(0); updateLights(); }));
  if (introDue()) await stage(99, 'Turning the globe', prepareIntro);
  if (bar) bar.style.width = '100%';
  ctx.ready = true;
  const auto = initIntro();
  if (!auto) ctx.openFromHash();
  last = performance.now(); frame();
  const box = $('boot'); if (box) { box.classList.add('gone'); setTimeout(() => box.remove(), 800); }
  log.push('total ' + Math.round(performance.now() - t0) + 'ms'); console.log('BOOT ' + log.join(' | '));
}

window.__app = { ctx, THREE, U, STATE, B, tod, setHour, startBuild, holdBuild, startTour, endTour, seekTour, tourPath, goHome, flyToPoint, render, sunFollow, pipe, startIntro, endIntro, openCard, closeCard, cancelFly, toast, drs, frames: () => frames };
boot().catch(fail);
