// Photo-scanned surface materials (tools/build_textures.py): sand, asphalt, paving, concrete, plaster, grass, stone and
// roof gravel, as two stacks of pictures: colour, and surface direction + roughness. The shaders divide the average colour
// out and keep their own tint, so a scan adds structure without changing the palette of the city.
import { THREE, $, U, ctx, TIER } from './core.js';
import INFO from './data/tex/tex.json';

export const LAYER = {}; INFO.layers.forEach((l, i) => { LAYER[l.name] = i; });
const N = INFO.layers.length;
U.uTexM = { value: INFO.layers.map(l => new THREE.Vector4(...l.mean, l.rough)) };
/** GLSL for sampling the stacks. Without them (fast level) every function returns "no structure". */
export const TEX_PARS = TIER > 0 ? `
uniform sampler2DArray uTexC,uTexN;
uniform vec4 uTexM[${N}];      // average colour and roughness of each scan
// colour relative to the average of the scan
vec3 texC(int l,vec2 uv){return texture(uTexC,vec3(uv,float(l))).rgb/uTexM[l].rgb;}
// xy: slope of the surface along u and v, z: roughness relative to the average
vec3 texN(int l,vec2 uv){vec3 t=texture(uTexN,vec3(uv,float(l))).rgb;return vec3(t.xy*2.0-1.0,t.z/uTexM[l].a);}
// the same without visible repetition: two turned and differently sized copies, mixed in patches
vec3 texC2(int l,vec2 uv,float k){return mix(texC(l,uv),texC(l,vec2(uv.x*0.342-uv.y*0.235,uv.x*0.235+uv.y*0.342)+0.37),k);}
vec3 texN2(int l,vec2 uv,float k){vec3 a=texN(l,uv),b=texN(l,vec2(uv.x*0.342-uv.y*0.235,uv.x*0.235+uv.y*0.342)+0.37);return mix(a,b,k);}
` : `
vec3 texC(int l,vec2 uv){return vec3(1.0);}vec3 texN(int l,vec2 uv){return vec3(0.0,0.0,1.0);}
vec3 texC2(int l,vec2 uv,float k){return vec3(1.0);}vec3 texN2(int l,vec2 uv,float k){return vec3(0.0,0.0,1.0);}
`;

function stack(bytes, S, srgb) {
  const t = new THREE.DataArrayTexture(bytes, S, S, N);
  t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = Math.min(TIER === 3 ? 16 : 8, ctx.renderer.capabilities.getMaxAnisotropy()); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t;
}
/** unpack the pictures carried inside the page */
export async function initTextures() {
  if (TIER === 0) return;
  const S = TIER === 1 ? 512 : INFO.size, src = JSON.parse($('surfaces').textContent), col = new Uint8Array(S * S * 4 * N), dir = new Uint8Array(S * S * 4 * N);
  await Promise.all(src.flatMap((p, i) => [[p[0], col], [p[1], dir]].map(async ([b64, out]) => {
    const im = new Image(); im.src = 'data:image/webp;base64,' + b64; await im.decode();
    const cv = document.createElement('canvas'); cv.width = cv.height = S; const c = cv.getContext('2d', { willReadFrequently: true }); c.imageSmoothingQuality = 'high'; c.drawImage(im, 0, 0, S, S);
    out.set(c.getImageData(0, 0, S, S).data, i * S * S * 4);
  })));
  U.uTexC.value = stack(col, S, true); U.uTexN.value = stack(dir, S, false);
}
