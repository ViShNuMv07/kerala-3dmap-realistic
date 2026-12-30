// Trees: coconut palms above all, then mango, jackfruit and rain trees along the roads and in every open compound.
// Near the camera a palm has some 280 triangles and feathered fronds, a broadleaf crown is a cluster of soft lobes set
// with sprigs of leaves;
// further out both turn into simple stand-ins (a wide view shows tens of thousands of trees at once, so the far
// models decide the frame rate).
import { THREE, MAP, ctx, dec, EXT, TIER, rng, hash1, lerp, clamp } from './core.js';
import { patch, patchDepth } from './atmo.js';
import { ROADS, roadGrid, railGrid } from './geo.js';
import { B, buildingAt } from './buildings.js';
import { AREAS, BEACH, areaAt, pipA, wetAt } from './ground.js';

const V_PARS = 'attribute float aLeaf;varying float vLeaf;varying vec3 vWn;';
const V_MAIN = `vLeaf=aLeaf;vWn=normal;
#ifdef USE_INSTANCING
{vec3 ip=instanceMatrix[3].xyz;float rv=1.0-smoothstep(uRMinor-90.0,uRMinor,length(ip.xz));transformed*=rv;vWn=normalize(mat3(instanceMatrix)*normal);
float sw=sin(uTime*1.25+ip.x*0.05+ip.z*0.07)*0.030+sin(uTime*2.1+ip.x*0.11)*0.016;
transformed.xz+=sw*max(position.y-0.7,0.0)*aLeaf*vec2(1.0,0.6);}
#endif`;
const D_MAIN = `
#ifdef USE_INSTANCING
{vec3 ip=instanceMatrix[3].xyz;transformed*=1.0-smoothstep(uRMinor-90.0,uRMinor,length(ip.xz));}
#endif`;
// palms: aFr = place on the frond (0 root .. 1 tip, -1 .. 1 across), x = -1 on the trunk; the whole tree bends in the
// sea wind and the fronds rise and fall a little on top of that
const PALM_H = 2.75;
const VP_PARS = 'attribute vec2 aFr;varying vec2 vFr;';
const VP_MAIN = `vFr=aFr;
#ifdef USE_INSTANCING
{vec3 ip=instanceMatrix[3].xyz;float rv=1.0-smoothstep(uRMinor-90.0,uRMinor,length(ip.xz));
float ph=ip.x*0.05+ip.z*0.07,h=position.y*${(1 / PALM_H).toFixed(4)},tip=max(aFr.x,0.0);
transformed.xz+=(sin(uTime*1.05+ph)*0.060+sin(uTime*1.9+ip.x*0.11)*0.026)*h*h*vec2(1.0,0.6);
transformed.y+=sin(uTime*2.2+ph*3.0+position.x*3.0+position.z*4.0)*0.045*tip*tip;transformed*=rv;}
#endif`;

const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
/** crown made of displaced lobes [x, y, z, radius, squash] plus a trunk */
/** a crown of soft lobes on a trunk; sprigs: how many cards painted with leaves are set all over it (see leafTexture) */
function tree(lobes, detail, seed, trunkH, trunkSides, sprigs = 0) {
  const P = [], N = [], L = [], A = [], S = [];
  for (const [lx, ly, lz, lr, sy] of lobes) {
    const g = new THREE.IcosahedronGeometry(1, detail), p = g.attributes.position, s = seed * 7.31 + lx * 3.1 + lz * 5.7;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const d = 1 + 0.20 * Math.sin(2.3 * x + s) * Math.cos(2.7 * z + s * 1.7) + 0.14 * Math.sin(3.6 * y + s * 0.6 + 2 * x) + 0.09 * Math.sin(6.3 * x + s) * Math.sin(5.6 * z + s * 2.1);
      const w = lr * d * (sprigs ? 0.87 : 1);         // behind the sprigs the lobes only fill the gaps
      P.push(lx + x * w, ly + y * w * (y < 0 ? sy * 0.72 : sy), lz + z * w); N.push(x, y, z);
    }
    g.dispose();
  }
  if (sprigs) {
    const rnd = rng(seed * 977), V = THREE.Vector3, d = new V(), m = new V(), a = new V(), b = new V(), q = new V(), sum = lobes.reduce((s, l) => s + l[3] * l[3], 0); S.length = P.length; S.fill(0);
    for (let i = 0, t = 0; i < sprigs && t < sprigs * 9; t++) {
      let w = rnd() * sum, k = 0; while (k < lobes.length - 1 && w > lobes[k][3] ** 2) { w -= lobes[k][3] ** 2; k++; }
      const [lx, ly, lz, lr, sy] = lobes[k], u = rnd() * 1.75 - 0.75, f = rnd() * 6.2832, h = Math.sqrt(1 - u * u); d.set(h * Math.cos(f), u, h * Math.sin(f)); const e = lr * (0.94 + rnd() * 0.16);
      q.set(lx + d.x * e, ly + d.y * e * (d.y < 0 ? sy * 0.72 : sy), lz + d.z * e); if (lobes.some((l, j) => j !== k && Math.hypot(q.x - l[0], (q.y - l[1]) / l[4], q.z - l[2]) < l[3] * 0.86)) continue;
      m.set(d.x + (rnd() - 0.5) * 1.1, d.y + (rnd() - 0.5) * 1.1 + 0.25, d.z + (rnd() - 0.5) * 1.1).normalize(); a.set(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).cross(m).normalize(); b.crossVectors(m, a); const s = (0.15 + rnd() * 0.07) * (lobes.length > 1 ? 1 : 1.45);
      const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
      for (const j of [0, 1, 2, 0, 2, 3, 0, 2, 1, 0, 3, 2]) { P.push(q.x + (a.x * c[j][0] + b.x * c[j][1]) * s, q.y + (a.y * c[j][0] + b.y * c[j][1]) * s, q.z + (a.z * c[j][0] + b.z * c[j][1]) * s); N.push(d.x, d.y, d.z); S.push((c[j][0] + 1) / 2, (c[j][1] + 1) / 2, 1); }      // both sides
      i++;
    }
  }
  const n = P.length / 3; let cy = 0, y0 = 1e9, y1 = -1e9, rm = 0;
  for (let i = 0; i < n; i++) { cy += P[i * 3 + 1]; y0 = Math.min(y0, P[i * 3 + 1]); y1 = Math.max(y1, P[i * 3 + 1]); }
  cy /= n; for (let i = 0; i < n; i++) rm = Math.max(rm, Math.hypot(P[i * 3], P[i * 3 + 1] - cy, P[i * 3 + 2]));
  for (let i = 0; i < n; i++) {
    const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
    // blend each lobe's own normal with the direction out of the whole crown: soft, cloud-like shading
    const ox = x, oy = y - (cy - 0.4), oz = z, ol = Math.hypot(ox, oy, oz) || 1, k = 0.62;
    const nx = N[i * 3] * (1 - k) + ox / ol * k, ny = N[i * 3 + 1] * (1 - k) + oy / ol * k, nz = N[i * 3 + 2] * (1 - k) + oz / ol * k;
    const nl = Math.hypot(nx, ny, nz) || 1; N[i * 3] = nx / nl; N[i * 3 + 1] = ny / nl; N[i * 3 + 2] = nz / nl;
    L.push(1); A.push((0.40 + 0.60 * sstep(0.30, 0.95, Math.hypot(x, y - cy, z) / rm)) * (0.58 + 0.42 * sstep(y0, y0 + (y1 - y0) * 0.62, y)));
  }
  const t = new THREE.CylinderGeometry(0.065, 0.12, trunkH, trunkSides, 1, true).translate(0, trunkH / 2, 0).toNonIndexed();
  const tp = t.attributes.position, tn = t.attributes.normal;
  for (let i = 0; i < tp.count; i++) { P.push(tp.getX(i), tp.getY(i), tp.getZ(i)); N.push(tn.getX(i), tn.getY(i), tn.getZ(i)); L.push(0); A.push(1); }
  t.dispose();
  const col = new Float32Array(P.length); for (let i = 0; i < A.length; i++) col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = A[i];
  const at = { position: [P, 3], normal: [N, 3], aLeaf: [L, 1], color: [col, 3] }; if (sprigs) { while (S.length < P.length) S.push(0); at.aSprig = [S, 3]; }
  return geo(at);
}
/** a sprig of leaves on a card: red = light and dark, green = where there is a leaf */
function leafTexture() {
  const S = 256, cv = document.createElement('canvas'), rnd = rng(311); cv.width = cv.height = S; const c = cv.getContext('2d'); c.fillStyle = 'rgb(120,0,0)'; c.fillRect(0, 0, S, S);
  for (let i = 0; i < 46; i++) {
    const t = i * 2.39996, r = Math.sqrt((i + 0.5) / 46) * S * 0.36, l = S * (0.11 + rnd() * 0.05), w = l * (0.34 + rnd() * 0.12), v = Math.round(70 + 150 * (1 - i / 46) * rnd() + 60 * rnd());
    c.save(); c.translate(S / 2 + Math.cos(t) * r, S / 2 + Math.sin(t) * r); c.rotate(t + (rnd() - 0.5) * 1.5);
    c.beginPath(); c.moveTo(-l, 0); c.quadraticCurveTo(-l * 0.2, -w * 1.5, l, 0); c.quadraticCurveTo(-l * 0.2, w * 1.5, -l, 0); c.fillStyle = 'rgb(' + v + ',255,0)'; c.fill();
    c.strokeStyle = 'rgb(' + Math.min(255, v + 46) + ',255,0)'; c.lineWidth = 2; c.beginPath(); c.moveTo(-l * 0.9, 0); c.lineTo(l * 0.9, 0); c.stroke(); c.restore();
  }
  const t = new THREE.CanvasTexture(cv); t.anisotropy = 4; return t;
}
function geo(at) { const g = new THREE.BufferGeometry(); for (const k in at) g.setAttribute(k, new THREE.Float32BufferAttribute(at[k][0], at[k][1])); return g; }
/** a coconut palm of crown radius 1: leaning trunk, arching fronds, nuts. detail 2 = near, 1 = middle, 0 = far */
function palm(detail) {
  const P = [], N = [], F = [], C = [], V = THREE.Vector3, a = new V(), b = new V(), n = new V(), up = new V(0, 1, 0);
  const bend = y => 0.30 * (y / PALM_H) ** 2, top = new V(bend(PALM_H), PALM_H, 0);
  /** v = [position, along, across, normal, colour] three times; turned so that the upper side is the front */
  const tri = (p, q, r) => { a.subVectors(q[0], p[0]); b.subVectors(r[0], p[0]); n.crossVectors(a, b); for (const v of n.y < 0 ? [p, r, q] : [p, q, r]) { P.push(v[0].x, v[0].y, v[0].z); F.push(v[1], v[2]); N.push(v[3].x, v[3].y, v[3].z); C.push(...v[4]); } };
  if (detail === 0) {
    // seen from more than a kilometre away: a drooping star and a stick
    const m = 8, rim = i => { const t = i / m * 6.2832, k = i % 2 ? 0.5 : 1.0, d = new V(Math.cos(t), 0, Math.sin(t)); return [d.clone().multiplyScalar(k).add(top).setY(top.y + (i % 2 ? 0.12 : -0.28)), 0.8, 0.5, d.multiplyScalar(0.55).add(up).normalize(), [0.92, 0.92, 0.92]]; };
    for (let i = 0; i < m; i++) tri([top.clone().setY(top.y + 0.26), 0.2, 0.5, up, [0.7, 0.7, 0.7]], rim(i), rim((i + 1) % m));
    const st = (x, y) => [new V(x, y, 0), -1, 0, new V(0, 0.3, 1).normalize(), [1, 1, 1]]; tri(st(-0.06, 0), st(0.06, 0), st(top.x, PALM_H));
    return geo({ position: [P, 3], normal: [N, 3], aFr: [F, 2], color: [C, 3] });
  }
  const nf = detail === 2 ? 15 : 10, seg = detail === 2 ? 4 : 2, sides = detail === 2 ? 5 : 3, ts = detail === 2 ? 3 : 1;
  for (let i = 0; i < nf; i++) {
    const f = i / (nf - 1), az = i * 2.39996 + 0.4, dry = detail === 2 && i >= nf - 2;        // young fronds stand up, old ones hang and turn brown
    const len = 1.10 - 0.12 * Math.abs(f - 0.45) + 0.05 * Math.sin(i * 5.1); let el = (1.18 - 1.75 * f), y = top.y + 0.05, r = 0.03; const e1 = 1.05 + 0.35 * f;
    const dir = new V(Math.cos(az), 0, Math.sin(az)), sd = new V(-dir.z, 0, dir.x), rows = [];
    for (let k = 0; k <= seg; k++) {
      const s = k / seg, w = k === seg ? 0 : 0.185 * Math.pow(Math.sin(Math.PI * (0.13 + 0.80 * s)), 0.8), c = dir.clone().multiplyScalar(r).add(top).setY(y), slope = el - e1 * s, nm = dir.clone().multiplyScalar(-Math.sin(slope)).addScaledVector(up, Math.cos(slope)).lerp(dir.clone().multiplyScalar(0.5).add(up), 0.45).normalize();
      const sh = 0.50 + 0.50 * sstep(0.05, 0.75, s) - 0.16 * f, cl = dry ? [sh * 1.75, sh * 1.0, sh * 0.62] : [sh, sh, sh], side = q => [c.clone().addScaledVector(sd, q * w).setY(y - w * 0.52), s, q, nm.clone().addScaledVector(sd, q * 0.45).normalize(), cl];
      rows.push([side(-1), [c, s, 0, nm, cl], side(1)]);
      const e = el - e1 * (s + 0.5 / seg); r += Math.cos(e) * len / seg; y += Math.sin(e) * len / seg;
    }
    for (let k = 0; k < seg; k++) { const p = rows[k], q = rows[k + 1]; if (k < seg - 1) { tri(p[0], q[0], q[1]); tri(p[0], q[1], p[1]); tri(p[1], q[1], q[2]); tri(p[1], q[2], p[2]); } else { tri(p[0], q[1], p[1]); tri(p[1], q[1], p[2]); } }
  }
  const pt = (k, q) => { const y = k / ts * PALM_H, t = q / sides * 6.2832, rad = 0.052 - 0.020 * k / ts + (k === 0 ? 0.022 : 0), d = new V(Math.cos(t), 0, Math.sin(t)); return [d.clone().multiplyScalar(rad).add(new V(bend(y), y, 0)), -1, 0, d, [1, 1, 1]]; };
  const wall = (p, q, r) => { for (const v of [p, q, r]) { P.push(v[0].x, v[0].y, v[0].z); F.push(v[1], v[2]); N.push(v[3].x, v[3].y, v[3].z); C.push(...v[4]); } };
  for (let k = 0; k < ts; k++) for (let q = 0; q < sides; q++) { wall(pt(k, q), pt(k + 1, q), pt(k + 1, q + 1)); wall(pt(k, q), pt(k + 1, q + 1), pt(k, q + 1)); }
  if (detail === 2) for (let i = 0; i < 4; i++) {
    const g = new THREE.OctahedronGeometry(0.052, 0), p = g.attributes.position, t = i * 1.7, o = new V(Math.cos(t) * 0.085, -0.075 - 0.02 * (i % 2), Math.sin(t) * 0.085).add(top);
    for (let q = 0; q < p.count; q++) { a.fromBufferAttribute(p, q); N.push(...a.clone().normalize().toArray()); a.add(o); P.push(a.x, a.y, a.z); F.push(0.05, 0.5); C.push(i % 2 ? 1.5 : 0.95, i % 2 ? 0.95 : 0.9, 0.55); }
    g.dispose();
  }
  return geo({ position: [P, 3], normal: [N, 3], aFr: [F, 2], color: [C, 3] });
}

// smooth value noise for natural clumping
const hh = (a, b) => hash1((a * 73856093) ^ (b * 19349663));
function vnoise(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z), fx = x - xi, fz = z - zi, u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  return lerp(lerp(hh(xi, zi), hh(xi + 1, zi), u), lerp(hh(xi, zi + 1), hh(xi + 1, zi + 1), u), v);
}

export const TREES = [];            // [x, z, crown radius, height factor, type] per tree; type 0 round, 1 spreading, 2 palm, 3 bush
/** decide where the trees stand (done before the ground is painted so each one gets a patch of shade) */
export function planTrees() {
  const rnd = rng(20260101), budget = TIER === 2 ? 50000 : TIER === 1 ? 25000 : 9000;
  const list = TREES; list.length = 0;
  const free = (x, z, m) => !wetAt(x, z) && roadGrid.dist(x, z) > m && railGrid.dist(x, z) > 2.5 && buildingAt(x, z) < 0;
  const clear = (x, z, R) => { const q = R * 0.5; return buildingAt(x + q, z) < 0 && buildingAt(x - q, z) < 0 && buildingAt(x, z + q) < 0 && buildingAt(x, z - q) < 0; };
  const onSand = (x, z) => wetAt(x + 11, z) === 1 || wetAt(x - 11, z) === 1 || wetAt(x, z + 11) === 1 || wetAt(x, z - 11) === 1;
  const add = (x, z, R, hk, type) => { list.push([x, z, R, hk, type]); };
  const coco = (x, z) => {
    if (rnd() < 0.12) add(x, z, 1.9 + rnd() * 0.5, 2.0 + rnd() * 0.7, 2);                       // areca nut: a thin stem and a small head
    else add(x, z, 3.7 + rnd() * 1.2, 0.80 + rnd() * 0.62, 2);
  };
  const broad = (x, z, s) => {
    if (rnd() > 0.975 && s > 0.8) add(x, z, 7.5 + rnd() * 3, 0.8 + rnd() * 0.2, 1);             // a grand old banyan or rain tree
    else add(x, z, (2.8 + rnd() * 2.6) * s, 0.92 + rnd() * 0.42, rnd() < 0.62 ? 0 : 1);
  };
  const clump = (x, z) => { const c = vnoise(x / 55, z / 55) * 0.6 + vnoise(x / 17 + 9, z / 17 + 4) * 0.4; return c * c * 2.6; };

  // 1. parks, woods, wetlands (low mangrove along the creeks). [trees per square metre, share of palms]
  const DENS = { wood: [1 / 30, 0.2], park: [1 / 90, 0.35], garden: [1 / 80, 0.35], nursery: [1 / 46, 0.2], cemetery: [1 / 150, 0.4], scrub: [1 / 160, 0.4], grass: [1 / 420, 0.4], military: [1 / 250, 0.4], religious: [1 / 190, 0.6], wetland: [1 / 85, 0], farm: [1 / 260, 0.8] };
  const plan = []; let total = 0;
  for (const a of AREAS) { const d = DENS[a.kind]; if (!d || a.area < 150) continue; const n = Math.min(5200, Math.floor(a.area * d[0])); total += n; plan.push([a, n, d[1]]); }
  const kk = Math.min(1, budget * 0.36 / Math.max(1, total)), sports = ['pitch', 'court', 'stadium'];
  for (const [a, n0, share] of plan) {
    const n = Math.floor(n0 * kk); let got = 0, tries = 0; const b = a.bb, marsh = a.kind === 'wetland';
    while (got < n && tries < n * 14) {
      tries++; const x = b[0] + rnd() * (b[2] - b[0]), z = b[1] + rnd() * (b[3] - b[1]);
      if (rnd() > clump(x, z) + (marsh ? -0.1 : 0.12)) continue;
      if (!pipA(x, z, a.ring) || a.holes.some(h => pipA(x, z, h)) || !free(x, z, 1.8) || areaAt(x, z, sports)) continue;
      if (marsh) add(x, z, 1.5 + rnd() * 1.9, 0.62 + rnd() * 0.25, 0); else if (rnd() < share) coco(x, z); else broad(x, z, 0.9 + rnd() * 0.45);
      got++;
    }
  }
  // 2. avenue trees along the roads
  let nRoad = 0; const capRoad = budget * 0.16;
  const along = (r, step, skip, size) => {
    const p = r.pts; let d = rnd() * step;
    for (let k = 0; k < p.length / 2 - 1; k++) {
      const ax = p[k * 2], az = p[k * 2 + 1], dx = p[k * 2 + 2] - ax, dz = p[k * 2 + 3] - az, L = Math.hypot(dx, dz); if (!L) continue;
      const ux = dx / L, uz = dz / L;
      while (d < L) {
        for (const sd of [1, -1]) {
          if (rnd() < skip) continue; const off = (r.hw + 3.4 + rnd() * 1.6) * sd, x = ax + ux * d + uz * off, z = az + uz * d - ux * off;
          if (!free(x, z, 1.5) || onSand(x, z)) continue;
          if (rnd() < 0.45) { coco(x, z); nRoad++; } else if (clear(x, z, 3)) { broad(x, z, size + rnd() * 0.3); nRoad++; }
        }
        d += step * (0.8 + rnd() * 0.4);
      }
      d -= L;
    }
  };
  for (const r of ROADS) { if (r.main && !r.ys && nRoad < capRoad) along(r, 15, 0.42, 0.9); }
  for (const r of ROADS) { if (!r.main && !r.path && r.k < 6 && nRoad < capRoad) along(r, 26, 0.62, 0.75); }
  for (const tr of MAP.tr) { const p = dec(tr); for (let k = 0; k < p.length / 2 - 1; k++) { const ax = p[k * 2], az = p[k * 2 + 1], dx = p[k * 2 + 2] - ax, dz = p[k * 2 + 3] - az, L = Math.hypot(dx, dz); for (let d = 0; d < L; d += 8) add(ax + dx * d / L, az + dz * d / L, 2.6 + rnd(), 1.1, 0); } }
  // 3. palms behind the beach, and the islands
  for (const [ax, az, bx, bz] of BEACH) {
    const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz); if (L < 1) continue;
    for (let q = L / 6.5; q > 0; q--) { if (q < 1 && rnd() > q) break; const t = rnd(), o = 15 + rnd() * rnd() * 42, x = ax + dx * t + dz / L * o, z = az + dz * t - dx / L * o; if (free(x, z, 1.4) && !onSand(x, z) && vnoise(x / 40, z / 40) > 0.38) coco(x, z); }
  }
  for (const r of MAP.sea.i.map(dec)) {
    let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (let i = 0; i < r.length; i += 2) { x0 = Math.min(x0, r[i]); x1 = Math.max(x1, r[i]); z0 = Math.min(z0, r[i + 1]); z1 = Math.max(z1, r[i + 1]); }
    if (Math.hypot(x0, z0) > 9000) continue;
    for (let q = Math.min(700, (x1 - x0) * (z1 - z0) / 90) * (TIER === 0 ? 0.4 : 1); q > 0; q--) { const x = x0 + rnd() * (x1 - x0), z = z0 + rnd() * (z1 - z0); if (pipA(x, z, r)) { if (rnd() < 0.6) coco(x, z); else broad(x, z, 1); } }
  }
  // 4. everything else: groves, compounds, backyards, verges, and a little past the edge of the map
  const DC = 70, dens = new Map(), E = 260;
  for (const b of B) { const k = Math.floor(b.cx / DC) * 4096 + Math.floor(b.cz / DC); dens.set(k, (dens.get(k) || 0) + b.area); }
  let tries = 0; const noTree = ['pitch', 'court', 'stadium', 'ground', 'railway', 'wetland', 'farm', 'beach'];
  while (list.length < budget && tries < budget * 22) {
    tries++; const x = EXT[0] - E + rnd() * (EXT[2] - EXT[0] + 2 * E), z = EXT[1] - E + rnd() * (EXT[3] - EXT[1] + 2 * E);
    if (wetAt(x, z)) continue;
    const cover = (dens.get(Math.floor(x / DC) * 4096 + Math.floor(z / DC)) || 0) / (DC * DC);
    const pr = (cover < 0.02 ? 0.80 : cover < 0.25 ? 1.0 : cover < 0.42 ? 0.55 : 0.18) * (0.25 + clump(x, z));
    if (rnd() > pr || !free(x, z, 1.6) || onSand(x, z) || areaAt(x, z, noTree)) continue;
    if (rnd() < 0.64) { coco(x, z); continue; }
    const s = cover > 0.35 ? 0.62 + rnd() * 0.25 : 0.85 + rnd() * 0.45;
    if (clear(x, z, 3.5 * s)) broad(x, z, s);
  }
  // 5. garden greenery around the houses: bushes and banana plants. Too small to see from afar, so they are not drawn there
  if (TIER > 0) for (let i = 0, n = TIER === 2 ? 17000 : 8000, t = 0; i < n && t < n * 8; t++) {
    const b = B[Math.floor(rnd() * B.length)], a = rnd() * 6.283, d = Math.sqrt(b.area) * 0.6 + 1.5 + rnd() * 9, x = b.cx + Math.cos(a) * d, z = b.cz + Math.sin(a) * d;
    if (b.shop || !free(x, z, 0.8) || onSand(x, z) || areaAt(x, z, noTree)) continue;
    if (rnd() < 0.24) add(x, z, 1.7 + rnd() * 0.6, 0.42 + rnd() * 0.2, 2); else add(x, z, 0.8 + rnd() * 1.1, 0.55 + rnd() * 0.35, 3);
    i++;
  }
  return list;
}

const tilesT = [];
export function buildTrees() {
  const list = TREES, rnd = rng(4242);
  const hiD = TIER > 0 ? 1 : 0, sides = TIER > 0 ? 6 : 4;
  // 0 round (mango, jackfruit), 1 spreading (banyan, rain tree), 2 palm
  const LOBES = [
    [[0, 1.30, 0, 0.72, 0.95], [0.48, 1.18, 0.10, 0.52, 0.9], [-0.30, 1.15, 0.42, 0.50, 0.9], [-0.28, 1.22, -0.44, 0.52, 0.9], [0.10, 1.72, -0.05, 0.50, 0.85]],
    [[0, 1.12, 0, 0.62, 0.8], [0.62, 1.05, 0.15, 0.50, 0.72], [-0.45, 1.02, 0.52, 0.50, 0.72], [-0.42, 1.08, -0.55, 0.52, 0.72], [0.28, 1.10, -0.62, 0.46, 0.7], [0.05, 1.42, 0.05, 0.52, 0.7]],
  ];
  const BUSH = [[0, 0.62, 0, 0.95, 0.85]];
  const lo = [tree([[0, 1.36, 0, 1.0, 0.86]], hiD, 1, 0.85, 4), tree([[0, 1.14, 0, 1.12, 0.62]], hiD, 2, 0.8, 4), palm(1), tree(BUSH, 0, 3, 0.1, 3)];
  const hi = TIER === 0 ? null : [tree(LOBES[0], hiD, 1, 0.85, sides), tree(LOBES[1], hiD, 2, 0.8, sides), palm(2), tree(BUSH, 1, 3, 0.1, 3)];
  const near = TIER < 2 ? hi : [tree(LOBES[0], 1, 1, 0.85, 7, 190), tree(LOBES[1], 1, 2, 0.8, 7, 210), palm(2), tree(BUSH, 1, 3, 0.1, 3, 46)];
  const far = TIER === 0 ? null : [tree([[0, 1.36, 0, 1.0, 0.86]], 0, 1, 0.85, 3), tree([[0, 1.14, 0, 1.12, 0.62]], 0, 2, 0.8, 3), palm(0), null];
  /** sprigs: the variant for the trees in front of the camera, whose cards are cut out around the painted leaves */
  const crownMat = sprigs => patch(new THREE.MeshLambertMaterial({ vertexColors: true }), {
    uniforms: sprigs ? { uSprig: { value: leafTexture() } } : null,
    vPars: V_PARS + (sprigs ? 'attribute vec3 aSprig;varying vec3 vSpr;' : ''), vMain: V_MAIN + (sprigs ? '\nvSpr=aSprig;' : ''), fPars: (sprigs ? 'uniform sampler2D uSprig;varying vec3 vSpr;' : '') + `varying float vLeaf;varying vec3 vWn;
// leaf clusters, projected from the side the surface faces so they do not smear into stripes
float leaves(vec3 p,vec3 w,float f){return vn(p.zy*f+3.1)*w.x+vn(p.xz*f)*w.y+vn(p.xy*f+7.7)*w.z;}`,
    fColor: `{float td=length(vWPos-cameraPosition);vec3 w=abs(vWn);w=w*w*w;w/=w.x+w.y+w.z+1e-4;
 float n1=leaves(vWPos,w,0.95),nz=n1;
 if(td<320.0){float k=1.0-smoothstep(140.0,320.0,td);nz=mix(n1,n1*0.40+leaves(vWPos,w,3.1)*0.60,k);if(td<130.0)nz=mix(nz,nz*0.62+vn(vWPos.xz*8.5+vWPos.y*vec2(7.1,-6.3))*0.38,1.0-smoothstep(50.0,130.0,td));}
 vec3 lf=diffuseColor.rgb*(0.34+1.28*nz*nz+0.18*nz);
 lf=mix(lf,lf*vec3(1.24,1.14,0.62),smoothstep(0.55,0.85,nz)*0.55);
 ${sprigs ? `float fr=smoothstep(170.0,330.0,td);
 if(vSpr.z>0.5){vec2 sp=texture2D(uSprig,vSpr.xy).rg;if(sp.g<mix(0.5,0.32,smoothstep(20.0,120.0,td))+fr)discard;lf=mix(diffuseColor.rgb*(0.30+1.25*sp.r)*(0.62+0.76*n1),lf,fr);lf=mix(lf,lf*vec3(1.30,1.16,0.60),smoothstep(0.62,0.95,sp.r)*0.5);}
 else lf*=mix(0.46,1.0,fr);` : ''}
 diffuseColor.rgb=mix(vec3(0.085,0.062,0.045),lf,vLeaf);}`,
  });
  const mat = crownMat(false), sprigMat = TIER === 2 ? crownMat(true) : null;
  /** feather: cut the fronds into leaflets (only for the few palms right in front of the camera, cutting is costly) */
  const palmMat = feather => patch(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), {
    vPars: VP_PARS, vMain: VP_MAIN, fPars: 'varying vec2 vFr;',
    fColor: `{float td=length(vWPos-cameraPosition);
 if(vFr.x<-0.5){diffuseColor.rgb=vec3(0.200,0.170,0.128)*(0.80+0.12*sin(vWPos.y*11.0)*(1.0-smoothstep(30.0,140.0,td))+0.30*vn(vWPos.xz*2.0+vWPos.y*0.7));}
 else{
  float ac=abs(vFr.y),comb=fract(vFr.x*21.0-ac*2.6),cut=smoothstep(0.60,0.68,comb)*step(0.16,ac);
  ${feather ? 'if(cut>0.5&&td<150.0)discard;' : ''}
  vec3 lf=diffuseColor.rgb*(0.74+0.46*vn(vWPos.xz*0.8+vWPos.y));
  lf*=1.0-0.42*cut*(1.0-smoothstep(60.0,240.0,td));
  lf=mix(lf,lf*vec3(1.35,1.18,0.70),smoothstep(0.45,1.0,vFr.x)*0.45);
  lf=mix(lf,lf*1.5+vec3(0.02,0.022,0.006),(1.0-smoothstep(0.03,0.10,ac))*(1.0-smoothstep(60.0,300.0,td))*0.6);
  diffuseColor.rgb=lf;}}`,
  });
  const pm = palmMat(false), mats = [mat, mat, pm, mat], close = TIER > 0 ? palmMat(true) : null;
  const dmat = patchDepth('', D_MAIN), dpalm = patchDepth('', D_MAIN);
  const GREENS = [0x567a38, 0x62843e, 0x4b6e35, 0x6d8c44, 0x5b7e3a, 0x466a33, 0x738f49, 0x627f3e, 0x5a8340, 0x527843].map(h => new THREE.Color(h));
  const PALMS = [0x71893c, 0x647e36, 0x7d9244, 0x597432, 0x6d8a40, 0x879650, 0x5f7b3a].map(h => new THREE.Color(h));
  const FLOWER = [0xc4552f, 0xc9b03a, 0x9b6fb4].map(h => new THREE.Color(h));
  const TS = 420, groups = new Map();
  for (const t of list) { const k = t[4] * 1e6 + Math.floor((t[0] + 40000) / TS) * 1000 + Math.floor((t[1] + 40000) / TS); let a = groups.get(k); if (!a) groups.set(k, a = []); a.push(t); }
  const o = new THREE.Object3D(), c = new THREE.Color();
  for (const [k, arr] of groups) {
    const type = Math.floor(k / 1e6), im = new THREE.InstancedMesh(lo[type], mats[type], arr.length);
    arr.forEach((t, i) => {
      o.position.set(t[0], 0, t[1]); o.rotation.set(0, rnd() * 6.283, 0); o.scale.set(t[2], t[2] * t[3], t[2]); o.updateMatrix(); im.setMatrixAt(i, o.matrix);
      const f = rnd(), pal = type === 2 ? PALMS : GREENS; c.copy(pal[Math.floor(rnd() * pal.length)]); if (f < 0.012 && type < 2) c.lerp(FLOWER[Math.floor(rnd() * 3)], 0.5); c.multiplyScalar(0.82 + rnd() * 0.36); im.setColorAt(i, c);
    });
    im.instanceMatrix.needsUpdate = true; im.instanceColor.needsUpdate = true;
    const set = m => { m.castShadow = true; m.receiveShadow = true; m.customDepthMaterial = type === 2 ? dpalm : dmat; m.matrixAutoUpdate = false; m.computeBoundingSphere(); ctx.scene.add(m); };
    set(im);
    const twin = (g, m) => { const h = new THREE.InstancedMesh(g, m, arr.length); h.instanceMatrix = im.instanceMatrix; h.instanceColor = im.instanceColor; set(h); h.visible = false; return h; };
    const tile = { m: [im, im, im, im], c: im.boundingSphere.center.clone(), lod: 2 };        // nearest .. farthest model
    if (hi) { tile.m[1] = twin(hi[type], mats[type]); tile.m[0] = type === 2 ? twin(near[2], close) : near[type] === hi[type] ? tile.m[1] : twin(near[type], sprigMat); tile.m[3] = far[type] ? twin(far[type], mats[type]) : null; }
    tilesT.push(tile);
  }
  return list.length;
}
/** pick each tile's tree model by its distance from the camera: 0 feathered, 1 detailed, 2 simple, 3 distant stand-in */
const LOD = [[330, 370], [820, 900], [1250, 1350]];      // closer than the first number: step up, farther than the second: step down
export function updateTrees() {
  if (TIER === 0) return;
  const p = ctx.cam.position;
  for (const t of tilesT) {
    const d = Math.hypot(p.x - t.c.x, p.y - t.c.y, p.z - t.c.z); let lod = 0;
    while (lod < 3 && d >= LOD[lod][t.lod <= lod ? 1 : 0]) lod++;
    if (lod !== t.lod) { if (t.m[t.lod]) t.m[t.lod].visible = false; t.lod = lod; if (t.m[lod]) t.m[lod].visible = true; }
  }
}
