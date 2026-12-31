// Things too small to be seen from afar (lamp posts, boulders, the machinery on the roofs) are cut into square tiles, and
// a tile is only drawn while the camera is close enough for them to matter.
import { THREE, ctx } from './core.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

/** A model made of loose triangles has each corner worked out again for every triangle that touches it: join those that are
    the same. With thousands of copies of a model in view this is what counts. */
export const weld = g => mergeVertices(g, 1e-4);

const tiles = [];
/** draw this mesh only while the camera is within dist metres of it */
export function nearOnly(m, dist) {
  m.computeBoundingSphere(); m.visible = false; tiles.push({ m, c: m.boundingSphere.center, r: m.boundingSphere.radius, d: dist });
}
/** split a large InstancedMesh into tiles and add those to the scene in its place */
export function scatter(im, size, dist) {
  const M = im.instanceMatrix.array, C = im.instanceColor && im.instanceColor.array, T = new Map();
  for (let i = 0; i < im.count; i++) { const k = Math.floor((M[i * 16 + 12] + 40000) / size) * 1000 + Math.floor((M[i * 16 + 14] + 40000) / size); let a = T.get(k); if (!a) T.set(k, a = []); a.push(i); }
  for (const a of T.values()) {
    const m = new THREE.InstancedMesh(im.geometry, im.material, a.length), c = C && new Float32Array(a.length * 3);
    a.forEach((i, q) => { m.instanceMatrix.array.set(M.subarray(i * 16, i * 16 + 16), q * 16); if (c) c.set(C.subarray(i * 3, i * 3 + 3), q * 3); }); if (c) m.instanceColor = new THREE.InstancedBufferAttribute(c, 3);
    m.castShadow = im.castShadow; m.receiveShadow = im.receiveShadow; m.layers.mask = im.layers.mask; m.matrixAutoUpdate = false; ctx.scene.add(m); nearOnly(m, dist);
  }
}
export function updateTiles() {
  const p = ctx.cam.position;
  for (const t of tiles) { const v = Math.hypot(p.x - t.c.x, p.y - t.c.y, p.z - t.c.z) - t.r < t.d; if (t.m.visible !== v) { t.m.visible = v; if (t.m.castShadow) ctx.shadowDirty = true; } }
}
