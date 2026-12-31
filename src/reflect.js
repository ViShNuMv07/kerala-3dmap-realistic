// What the glass, the metal and the water mirror, and the shadows on the horizon:
//  - a cube picture of the surroundings, taken where the visitor is looking and renewed a face at a time when the light
//    or the place changes, the new one fading in over the old; its smaller copies serve the duller surfaces
//  - the city upside down for the water, drawn every frame while any water is in view
//  - one shadow map of the whole city, renewed when the sun moves
import { THREE, U, ctx, TIER, EXT, L_REFLECT, L_FAR, L_WATER, clamp, sst, on } from './core.js';
import { buildingAt } from './buildings.js';
import { wetAt, waterMesh } from './ground.js';

const v = new THREE.Vector3(), w = new THREE.Vector3(), SIZE = TIER === 3 ? 256 : 128, MIR0 = 330, MIR1 = 520;
let cubes = null, rig = null, cur = 0, face = -1, lastSun = new THREE.Vector3(), lastLamp = -1, lastAt = new THREE.Vector3(1e9, 0, 0), lastH = 0, mixAt = -1e9, stale = true;
let mir = null, mcam = null, mask = null, hold = 0, far = null, fcam = null, fmat = null, farStale = true;
const farSun = new THREE.Vector3(9, 9, 9);

export function initReflect() {
  if (TIER < 2) return;
  const opt = { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter };
  cubes = [0, 1].map(() => { const t = new THREE.WebGLCubeRenderTarget(SIZE, opt); t.texture.generateMipmaps = true; return t; });
  rig = new THREE.CubeCamera(3, 30000, cubes[0]); rig.coordinateSystem = ctx.renderer.coordinateSystem; rig.updateCoordinateSystem(); for (const c of rig.children) c.layers.set(L_REFLECT);
  mcam = new THREE.PerspectiveCamera(); mcam.layers.set(L_WATER); mcam.matrixAutoUpdate = false;
  const S = 4096, dt = new THREE.DepthTexture(S, S, THREE.UnsignedIntType); dt.compareFunction = THREE.LessEqualCompare; dt.minFilter = dt.magFilter = THREE.LinearFilter;
  far = new THREE.WebGLRenderTarget(S, S, { format: THREE.RedFormat, type: THREE.UnsignedByteType, depthTexture: dt }); U.uFarSh.value = dt;
  fcam = new THREE.OrthographicCamera(); fcam.layers.set(L_FAR); fmat = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide, colorWrite: false });
  on('build', s => { if (s === 'done') { farStale = true; stale = true; } else U.uFarShOn.value = 0; });
}
/** The shadow maps are read by nearly every material, so they have to exist on the graphics chip before the first frame,
    empty as they are; after a lost context they are set up again and everything that was drawn into them is renewed. */
export function readyMaps() {
  if (!far) return; const r = ctx.renderer; r.initRenderTarget(far); r.initRenderTarget(ctx.sun.shadow.map);
  mir = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType }); U.uMirror.value = mir.texture;
  U.uFarShOn.value = 0; U.uEnvOn.value = 0; farStale = true; stale = true; face = -1; mixAt = -1e9;
}
/** a spot near the point of interest with open sky around it */
const poi = () => (ctx.touring || ctx.flying || ctx.introOn ? ctx.cam.position : ctx.ctl.target);
// from the street the glass shows the houses opposite, from high above mostly the horizon and the sky
const height = () => clamp(ctx.cam.position.y * 0.4, 46, 300);
function place(out, h) {
  const t = poi();
  const x0 = clamp(t.x, EXT[0], EXT[2]), z0 = clamp(t.z, EXT[1], EXT[3]), free = (x, z) => [0, 1, 2, 3, 4, 5].every(k => buildingAt(x + Math.cos(k * 1.047) * 22, z + Math.sin(k * 1.047) * 22) < 0) && buildingAt(x, z) < 0;
  for (let i = 0; i < 40; i++) { const r = 34 * Math.sqrt(i), a = i * 2.39996, x = x0 + Math.cos(a) * r, z = z0 + Math.sin(a) * r; if (free(x, z)) return out.set(x, h, z); }
  return out.set(x0, 340, z0);
}
function drawFace(i) {
  const r = ctx.renderer, rt = cubes[1 - cur], last = i === 5; rt.texture.generateMipmaps = last;
  U.uLite.value = 1; r.setRenderTarget(rt, i); r.clear(); r.render(ctx.scene, rig.children[i]); r.setRenderTarget(null); U.uLite.value = 0; rt.texture.generateMipmaps = true;
}
function flip() {
  if (U.uEnvOn.value) { U.uEnvB.value = cubes[cur].texture; U.uEnvPosB.value.copy(U.uEnvPos.value); mixAt = performance.now(); }
  cur = 1 - cur; U.uEnv.value = cubes[cur].texture; U.uEnvPos.value.copy(rig.position); U.uEnvOn.value = 1; face = -1;
}
function begin() {
  lastH = height(); place(rig.position, lastH); rig.updateMatrixWorld(true); lastAt.copy(poi()); lastSun.copy(U.uSunSky.value); lastLamp = U.uLamp.value; stale = false; face = 0;
  U.uEnvB.value = cubes[cur].texture;                  // the old picture is about to be drawn over: nothing may read it any more
}
/** keep the surroundings up to date: at most one or two faces per frame */
export function envStep(all) {
  if (!cubes) return;
  if (all) { begin(); for (let i = 0; i < 6; i++) drawFace(i); flip(); mixAt = -1e9; return; }
  const mix = U.uEnvMix.value = clamp((performance.now() - mixAt) / 380, 0, 1);
  if (ctx.state === 'idle') return;
  if (face < 0) {
    const t = poi(), q = height() / lastH;
    if (mix < 1 || !(stale || q > 1.7 || q < 0.58 || lastSun.dot(U.uSunSky.value) < 0.99996 || Math.abs(lastLamp - U.uLamp.value) > 0.03 || Math.hypot(t.x - lastAt.x, t.z - lastAt.z) > 420)) return;
    begin();
  }
  drawFace(face++); if (face === 6) flip();
}

/** is there water in the picture? asked with a coarse grid of view rays */
function waterInView(cam) {
  if (cam.position.y > 3200) return false;
  for (let j = 0; j < 7; j++) for (let i = 0; i < 9; i++) {
    v.set(i / 4 - 1, j / 3 - 1, 0.5).unproject(cam).sub(cam.position); if (v.y > -1e-4) continue;
    const k = -cam.position.y / v.y, x = cam.position.x + v.x * k, z = cam.position.z + v.z * k, a = wetAt(x, z); if (a === 1 || a === 2) return true;
  }
  return false;
}
const rot = new THREE.Matrix4(), at = new THREE.Vector3(), up = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
/** once: draw it whatever is in view (while the page is loading) */
export function mirrorStep(W, H, once = false) {
  if (!mir) return;
  const cam = ctx.cam; cam.updateMatrixWorld();
  // from high up the towers in the water are a few faint pixels, but the city has to be drawn twice for them: it fades out
  const k = 1 - sst(MIR0, MIR1, cam.position.y); if (k > 0 && waterInView(cam)) hold = 24; else if (hold > 0) hold = k > 0 ? hold - 1 : 0;
  U.uMirrorOn.value = hold > 0 ? k : 0; if (!hold && !once) return;
  const f = TIER === 3 ? 0.6 : 0.42, mw = Math.max(8, Math.round(W * f)), mh = Math.max(8, Math.round(H * f)); if (mir.width !== mw || mir.height !== mh) mir.setSize(mw, mh);
  // the camera reflected in the plane of the water; its picture comes out mirrored left to right (undone in the water shader)
  rot.extractRotation(cam.matrixWorld);
  mcam.position.copy(cam.position); mcam.position.y = 0.1 - cam.position.y;
  at.set(0, 0, -1).applyMatrix4(rot).add(cam.position); at.y = 0.1 - at.y;
  up.set(0, 1, 0).applyMatrix4(rot).reflect(UP); mcam.up.copy(up); mcam.lookAt(at);
  mcam.near = cam.near; mcam.far = cam.far; mcam.updateMatrix(); mcam.updateMatrixWorld(); mcam.matrixWorldInverse.copy(mcam.matrixWorld).invert();
  // (Nothing is built below the water line, so no plane has to cut the scene off there. A near plane tilted onto the water
  // would be the textbook way, but it passes through the foot of every wall, and clipping them all costs more than the picture.)
  const P = mcam.projectionMatrix.copy(cam.projectionMatrix); P.elements[8] *= -1; mcam.projectionMatrixInverse.copy(P).invert();
  // Only the water needs this picture. The depth is first filled with "nothing gets through here", then opened up in the
  // shape of the water (a little wider, as ripples look past its edge): everything else is thrown away before it is shaded.
  if (!mask) mask = makeMask();
  const r = ctx.renderer, db = r.state.buffers.depth, ac = r.autoClear; U.uLite.value = 1; r.setRenderTarget(mir); r.autoClear = false;
  db.setMask(true); db.setClear(0); r.clear(true, true, false); db.setClear(1); r.render(mask, mcam); r.render(ctx.scene, mcam);
  r.setRenderTarget(null); r.autoClear = ac; U.uLite.value = 0;
}
function makeMask() {
  const s = new THREE.Scene(); s.matrixWorldAutoUpdate = false;
  for (const [x, y] of [[0, 0], [0.018, 0], [-0.018, 0], [0, 0.03], [0, -0.03]]) {
    const m = new THREE.Mesh(waterMesh.geometry, new THREE.ShaderMaterial({ side: THREE.DoubleSide, colorWrite: false, depthFunc: THREE.AlwaysDepth, uniforms: { uO: { value: new THREE.Vector2(x, y) } }, vertexShader: 'uniform vec2 uO;void main(){vec4 p=projectionMatrix*viewMatrix*vec4(position,1.0);p.xy+=uO*p.w;p.z=0.0;gl_Position=p;}', fragmentShader: 'void main(){gl_FragColor=vec4(0.0);gl_FragDepth=1.0;}' }));      // exactly 1: the sky is drawn at that depth too
    m.frustumCulled = false; m.layers.set(L_WATER); s.add(m);
  }
  return s;
}

/** shadows for everything outside the detailed map */
export function farShadowStep() {
  if (!far || ctx.state !== 'done') return;
  const d = U.uSunDir.value; if (!farStale && farSun.dot(d) > 0.999997) return;
  farStale = false; farSun.copy(d);
  const cx = (EXT[0] + EXT[2]) / 2, cz = (EXT[1] + EXT[3]) / 2, R = Math.hypot(EXT[2] - EXT[0], EXT[3] - EXT[1]) / 2 + 250;
  fcam.left = -R; fcam.right = R; fcam.top = R; fcam.bottom = -R; fcam.near = 200; fcam.far = 2 * R + 9000; fcam.position.set(cx, 0, cz).addScaledVector(d, R + 4200); fcam.up.set(0, 1, 0); fcam.lookAt(cx, 0, cz); fcam.updateProjectionMatrix(); fcam.updateMatrixWorld();
  const r = ctx.renderer, s = ctx.scene; s.overrideMaterial = fmat; r.setRenderTarget(far); r.clear(); r.render(s, fcam); r.setRenderTarget(null); s.overrideMaterial = null;
  U.uFarShM.value.multiplyMatrices(fcam.projectionMatrix, fcam.matrixWorldInverse); U.uFarShR.value.set(fcam.far - fcam.near, 2 * R, 1 / 4096); U.uFarShOn.value = 1;
}
