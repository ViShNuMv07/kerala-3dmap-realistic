// Decoded roads, flyover height profiles, the metro viaduct, and spatial grids used for "is something here?" tests.
import { MAP, dec, sm, clamp } from './core.js';

export const RK = MAP.rk;
// how many lanes a road has when the map does not say (both directions together), and how wide the small ones are
const LN = { trunk: 5, primary: 3, secondary: 3, tertiary: 2 }, LW = 3.55;
const W = { residential: 7.2, unclassified: 7.0, living_street: 5.5, service: 5.2, pedestrian: 5, footway: 2.2, path: 1.8, cycleway: 2.6, track: 3.4 };

function subdivide(p, max) {
  const o = [p[0], p[1]];
  for (let i = 2; i < p.length; i += 2) {
    const ax = p[i - 2], az = p[i - 1], bx = p[i], bz = p[i + 1], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / max));
    for (let k = 1; k <= n; k++) o.push(ax + (bx - ax) * k / n, az + (bz - az) * k / n);
  }
  return new Float32Array(o);
}
export const ROADS = MAP.r.map(r => {
  const kind = RK[r[0]], f = r[2], main = r[0] <= 3, link = !!(f & 8), oneway = !!(f & 2);
  const ln = r[3] || (link ? 1 : main ? (oneway ? LN[kind] : 2 * Math.ceil(LN[kind] / 2)) : 2);
  let w = main ? ln * LW + (ln < 2 ? 2.2 : 1.3) : Math.max(W[kind], ln > 2 ? ln * 3.2 : 0);      // hard strips along the edges
  if (!main && oneway && r[0] <= 6 && ln < 2) w = 5.6;
  if (f & 32) w = Math.max(w, 8);                           // roundabout
  const bridge = !!(f & 1) && main;
  return { k: r[0], kind, nm: r[1], f, ln, pts: bridge ? subdivide(dec(r[4]), 10) : dec(r[4]), hw: w / 2, main, path: r[0] >= 8, bridge, oneway, link, ys: null };
});

// ---- flyovers: connected bridge ways form a chain that ramps up, runs level, and ramps down again
(function bridgeProfiles() {
  const key = (x, z) => Math.round(x * 10) + ',' + Math.round(z * 10);
  const br = ROADS.filter(r => r.bridge), ends = new Map();
  const put = (k, r) => { let a = ends.get(k); if (!a) ends.set(k, a = []); a.push(r); };
  for (const r of br) { const n = r.pts.length; put(key(r.pts[0], r.pts[1]), r); put(key(r.pts[n - 2], r.pts[n - 1]), r); }
  const seen = new Set();
  for (const r0 of br) {
    if (seen.has(r0)) continue;
    const chain = [{ r: r0, rev: false }]; seen.add(r0);
    const grow = fwd => {
      for (;;) {
        const last = fwd ? chain[chain.length - 1] : chain[0], r = last.r, n = r.pts.length;
        const atEnd = fwd ? !last.rev : last.rev;
        const k = atEnd ? key(r.pts[n - 2], r.pts[n - 1]) : key(r.pts[0], r.pts[1]);
        const nx = (ends.get(k) || []).find(q => !seen.has(q)); if (!nx) break;
        seen.add(nx);
        const startsHere = key(nx.pts[0], nx.pts[1]) === k, item = { r: nx, rev: fwd ? !startsHere : startsHere };
        if (fwd) chain.push(item); else chain.unshift(item);
      }
    };
    grow(true); grow(false);
    let tot = 0; const lens = chain.map(c => { let l = 0; const p = c.r.pts; for (let i = 2; i < p.length; i += 2) l += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]); tot += l; return l; });
    const top = (chain.some(c => c.r.f & 16) ? 11.5 : 6.4) * clamp((tot - 50) / 170, 0, 1);
    if (top < 1) { for (const c of chain) c.r.bridge = false; continue; }
    const ramp = Math.min(110, tot * 0.44); let s0 = 0;
    chain.forEach((c, ci) => {
      const p = c.r.pts, n = p.length / 2, ys = new Float32Array(n), d = new Float32Array(n);
      for (let i = 1; i < n; i++) d[i] = d[i - 1] + Math.hypot(p[i * 2] - p[i * 2 - 2], p[i * 2 + 1] - p[i * 2 - 1]);
      for (let i = 0; i < n; i++) { const s = s0 + (c.rev ? lens[ci] - d[i] : d[i]); ys[i] = top * sm(clamp(Math.min(s, tot - s) / ramp, 0, 1)); }
      c.r.ys = ys; s0 += lens[ci];
    });
  }
})();

// ---- the metro runs on a viaduct: deck line, and its stations with the direction of the track
export const DECK_Y = 10.5;
export const METRO = (() => {
  const p = subdivide(dec(MAP.metro.deck), 12), n = p.length / 2, cum = new Float32Array(n);
  for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + Math.hypot(p[i * 2] - p[i * 2 - 2], p[i * 2 + 1] - p[i * 2 - 1]);
  const st = MAP.metro.st.map(([nm, x, z]) => {
    let bd = 1e9, q = 0; for (let i = 0; i < n; i++) { const d = Math.hypot(p[i * 2] - x, p[i * 2 + 1] - z); if (d < bd) { bd = d; q = i; } }
    const a = Math.max(0, q - 3), b = Math.min(n - 1, q + 3), dx = p[b * 2] - p[a * 2], dz = p[b * 2 + 1] - p[a * 2 + 1], l = Math.hypot(dx, dz) || 1;
    return { nm, x: p[q * 2], z: p[q * 2 + 1], dx: dx / l, dz: dz / l, s: cum[q] };
  });
  return { p, n, cum, L: cum[n - 1], st };
})();
/** a point on the viaduct, s metres along it: [x, z, dx, dz] */
export function deckAt(s) {
  const { p, n, cum } = METRO; let lo = 0, hi = n - 2; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (cum[m] <= s) lo = m; else hi = m - 1; }
  const l = cum[lo + 1] - cum[lo] || 1, t = (s - cum[lo]) / l, dx = p[lo * 2 + 2] - p[lo * 2], dz = p[lo * 2 + 3] - p[lo * 2 + 1];
  return [p[lo * 2] + dx * t, p[lo * 2 + 1] + dz * t, dx / l, dz / l];
}

// ---- uniform grid of line segments with a half-width: fast "am I on a road?" tests
export function makeGrid(C = 40) {
  const G = new Map(), K = (cx, cz) => (cx + 2048) * 8192 + (cz + 2048);
  return {
    add(ax, az, bx, bz, hw) {
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / (C * 0.5))), seg = [ax, az, bx, bz, hw]; let lk = -1;
      for (let k = 0; k <= n; k++) {
        const key = K(Math.floor((ax + (bx - ax) * k / n) / C), Math.floor((az + (bz - az) * k / n) / C));
        if (key === lk) continue; lk = key; let a = G.get(key); if (!a) G.set(key, a = []); if (a[a.length - 1] !== seg) a.push(seg);
      }
    },
    addLine(p, hw) { for (let i = 2; i < p.length; i += 2) this.add(p[i - 2], p[i - 1], p[i], p[i + 1], hw); },
    /** distance to the nearest segment edge (negative = inside), limited to neighbours */
    dist(x, z) {
      const cx = Math.floor(x / C), cz = Math.floor(z / C); let best = 1e9;
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
        const a = G.get(K(cx + i, cz + j)); if (!a) continue;
        for (const s of a) {
          const dx = s[2] - s[0], dz = s[3] - s[1], l2 = dx * dx + dz * dz || 1, t = clamp(((x - s[0]) * dx + (z - s[1]) * dz) / l2, 0, 1);
          const d = Math.hypot(x - s[0] - dx * t, z - s[1] - dz * t) - s[4]; if (d < best) best = d;
        }
      }
      return best;
    },
    blocked(x, z, m) { return this.dist(x, z) < m; },
  };
}
export const roadGrid = makeGrid(), mainGrid = makeGrid(), metroGrid = makeGrid();
for (const r of ROADS) { roadGrid.addLine(r.pts, r.hw); if (r.main) mainGrid.addLine(r.pts, r.hw); }
metroGrid.addLine(METRO.p, 5.2);

/** all ground lines in one geometry builder: a ribbon with (across, along, class) per vertex */
export function ribbon(out, p, hw, y, cls, ys, y0 = 0) {
  // out: {pos:[], att:[], idx:[]} ; att = across(-1..1), along metres, class, half width
  const n = p.length / 2; if (n < 2) return;
  let d = 0, base = out.pos.length / 3;
  for (let i = 0; i < n; i++) {
    const x = p[i * 2], z = p[i * 2 + 1];
    let ax = 0, az = 0, bx = 0, bz = 0;
    if (i > 0) { ax = x - p[i * 2 - 2]; az = z - p[i * 2 - 1]; const l = Math.hypot(ax, az) || 1; d += l; ax /= l; az /= l; }
    if (i < n - 1) { bx = p[i * 2 + 2] - x; bz = p[i * 2 + 3] - z; const l = Math.hypot(bx, bz) || 1; bx /= l; bz /= l; }
    if (i === 0) { ax = bx; az = bz; } if (i === n - 1) { bx = ax; bz = az; }
    // miter
    let tx = ax + bx, tz = az + bz; const tl = Math.hypot(tx, tz);
    if (tl < 1e-4) { tx = ax; tz = az; } else { tx /= tl; tz /= tl; }
    const nx = -tz, nz = tx, c = Math.max(0.35, nx * -az + nz * ax), m = hw / c;
    const yy = (ys ? ys[i] : 0) + y + y0;
    out.pos.push(x + nx * m, yy, z + nz * m, x - nx * m, yy, z - nz * m);
    out.att.push(1, d, cls, hw, -1, d, cls, hw);
    if (i > 0) { const a = base + i * 2 - 2; out.idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  }
}
/** round cap / joint filler */
export function disc(out, x, z, hw, y, cls, d = 0, seg = 10) {
  const base = out.pos.length / 3; out.pos.push(x, y, z); out.att.push(0, d, cls, hw);
  for (let k = 0; k <= seg; k++) { const t = k / seg * 6.2832; out.pos.push(x + Math.cos(t) * hw, y, z + Math.sin(t) * hw); out.att.push(1, d, cls, hw); }
  for (let k = 0; k < seg; k++) out.idx.push(base, base + k + 2, base + k + 1);
}
