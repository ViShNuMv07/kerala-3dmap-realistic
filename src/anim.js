// The "build the city" animation: roads sweep out from the centre, then buildings rise in a wave, low ones first.
import { U, EXT, ctx, emit } from './core.js';
import { sortedDelays, TOT, DUR, WAVE } from './buildings.js';

const BIG = 1e6, RMAX = Math.max(Math.hypot(EXT[0], EXT[1]), Math.hypot(EXT[2], EXT[1]), Math.hypot(EXT[0], EXT[3]), Math.hypot(EXT[2], EXT[3]));      // from the centre to the farthest corner
let t0 = 0, shown = -1, applied = '';
function bs(x) { let lo = 0, hi = sortedDelays.length; while (lo < hi) { const m = (lo + hi) >> 1; if (sortedDelays[m] <= x) lo = m + 1; else hi = m; } return lo; }
const count = n => { if (n !== shown) { shown = n; emit('count', n); } };
export const total = () => TOT;
export function startBuild() { t0 = performance.now(); ctx.state = 'run'; applied = ''; emit('build', 'run'); }
export function holdBuild() { ctx.state = 'idle'; applied = ''; emit('build', 'idle'); }
export function finishBuild() { if (ctx.state !== 'done') { ctx.state = 'done'; applied = ''; } }
/** has this building finished rising? (price tags wait for it) */
export const risen = delay => ctx.state === 'done' || (ctx.state === 'run' && U.uBuildT.value > delay + DUR);
export function buildTick() {
  if (ctx.state === 'idle') {
    if (applied !== 'idle') { applied = 'idle'; U.uBuildT.value = -1; U.uRMain.value = 0; U.uRMinor.value = 0; ctx.shadowDirty = true; count(0); }
    return;
  }
  if (ctx.state === 'run') {
    applied = 'run';
    const el = (performance.now() - t0) / 1000, tb = el - 2.5;
    if (tb < WAVE) {
      const p = Math.min(1, el / 2.2), q = Math.max(0, tb / WAVE);
      U.uRMain.value = p >= 1 ? BIG : p * (2 - p) * RMAX;
      U.uRMinor.value = tb < 0 ? 0 : q >= 1 ? BIG : q * RMAX;
      U.uBuildT.value = tb; count(tb < 0 ? 0 : bs(tb - DUR * 0.5));
      return;
    }
    ctx.state = 'done';
  }
  if (applied !== 'done') { applied = 'done'; U.uBuildT.value = 1000; U.uRMain.value = BIG; U.uRMinor.value = BIG; ctx.shadowDirty = true; count(TOT); emit('build', 'done'); }
}
