// Sky, sun and moon, time of day, haze. Also the shader patch that gives every material the same
// atmosphere (distance haze that glows toward the sun, drifting cloud shadows) so the whole scene
// stays consistent whether it is drawn straight to the screen or through the bloom pipeline.
import { THREE, U, ctx, clamp, lerp, sst, LAT0, LON0, TIER, emit } from './core.js';

export const GLSL_NOISE = `
float h21(vec2 p){vec3 p3=fract(vec3(p.xyx)*0.1031);p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);
 return mix(mix(h21(i),h21(i+vec2(1.0,0.0)),f.x),mix(h21(i+vec2(0.0,1.0)),h21(i+vec2(1.0,1.0)),f.x),f.y);}
float fbm3(vec2 p){float s=0.0,a=0.5;for(int i=0;i<3;i++){s+=a*vn(p);p=p*2.03+vec2(17.1,9.2);a*=0.5;}return s;}
`;
export const ATM_PARS = `
uniform vec3 uSunSky,uSunDir,uSunCol,uSunGlow,uFogCol,uZen,uHor;
uniform float uFogDensity,uCloudShade,uTime,uNight,uLamp,uRMain,uRMinor;
uniform sampler2D uLampMap;uniform vec4 uLampRect;
vec3 lampLight(vec2 p){return texture2D(uLampMap,(p-uLampRect.xy)/uLampRect.zw).rgb;}
` + GLSL_NOISE + `
vec3 atmGlow(float sd){return uSunGlow*(pow(sd,6.0)*0.20+pow(sd,40.0)*0.40);}
vec3 atmFog(vec3 dir){return uFogCol+atmGlow(max(dot(dir,uSunSky),0.0))*0.6;}
vec3 atmSky(vec3 d){float h=max(d.y,0.0);vec3 c=mix(uHor,uZen,pow(h,0.42));float sd=max(dot(d,uSunSky),0.0);
 return mix(atmFog(d),c+atmGlow(sd),smoothstep(0.0,0.16,d.y));}
float cloudShadow(vec2 p){return smoothstep(0.50,0.74,fbm3(p*0.0007+uTime*vec2(0.004,0.0017)));}
vec3 atmApply(vec3 c,vec3 wp){vec3 vd=wp-cameraPosition;float dist=length(vd);vd/=max(dist,1e-3);
 c*=1.0-uCloudShade*cloudShadow(wp.xz);
 return mix(c,atmFog(vd),1.0-exp(-dist*uFogDensity));}
`;

let patchId = 0;
/** Patch a built-in material: adds vWPos, our haze, and optional custom chunks. */
export function patch(mat, o = {}) {
  const id = 'pm' + (patchId++);
  mat.onBeforeCompile = sh => {
    for (const k in U) sh.uniforms[k] = U[k];
    if (o.uniforms) Object.assign(sh.uniforms, o.uniforms);
    let v = sh.vertexShader, f = sh.fragmentShader;
    v = v.replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nuniform float uTime,uBuildT,uBuildDur,uRMain,uRMinor;\n' + (o.vPars || ''));
    v = v.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + (o.vMain || ''));
    v = v.replace('#include <project_vertex>', '#include <project_vertex>\n{vec4 wp_=vec4(transformed,1.0);\n#ifdef USE_INSTANCING\nwp_=instanceMatrix*wp_;\n#endif\nvWPos=(modelMatrix*wp_).xyz;}\n');
    f = f.replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\n' + ATM_PARS + (o.fPars || ''));
    if (o.reveal) f = f.replace('void main() {', 'void main() {\nif(length(vWPos.xz)>' + o.reveal + ')discard;');
    if (o.fColor) f = f.replace('#include <color_fragment>', '#include <color_fragment>\n' + o.fColor);
    if (o.fRough) f = f.replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n' + o.fRough);
    if (o.fEmis) f = f.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + o.fEmis);
    f = f.replace('#include <opaque_fragment>', (o.fLit || '') + (o.noLamp ? '' : '\nif(uLamp>0.003){outgoingLight+=diffuseColor.rgb*lampLight(vWPos.xz)*(uLamp*1.5*smoothstep(13.0,1.0,vWPos.y));}') + '\n#include <opaque_fragment>\ngl_FragColor.rgb=atmApply(gl_FragColor.rgb,vWPos);\n');
    f = f.replace('#include <fog_fragment>', '');
    sh.vertexShader = v; sh.fragmentShader = f;
  };
  mat.customProgramCacheKey = () => id;
  return mat;
}
/** Same vertex animation for the shadow pass. */
export function patchDepth(vPars, vMain) {
  const id = 'pd' + (patchId++);
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  m.onBeforeCompile = sh => {
    for (const k in U) sh.uniforms[k] = U[k];
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime,uBuildT,uBuildDur,uRMain,uRMinor;\n' + (vPars || ''))
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + (vMain || ''));
  };
  m.customProgramCacheKey = () => id;
  return m;
}

// ---------------------------------------------------------------- sun position (NOAA low-precision)
const RAD = Math.PI / 180;
export function sunPos(ms) {
  const d = ms / 86400000 + 2440587.5 - 2451545.0;
  const g = (357.529 + 0.98560028 * d) * RAD, q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * RAD, e = (23.439 - 0.00000036 * d) * RAD;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)), de = Math.asin(Math.sin(e) * Math.sin(L));
  const gmst = (18.697374558 + 24.06570982441908 * d) % 24, ha = (gmst * 15 + LON0) * RAD - ra, la = LAT0 * RAD;
  const el = Math.asin(Math.sin(la) * Math.sin(de) + Math.cos(la) * Math.cos(de) * Math.cos(ha));
  const az = Math.atan2(-Math.sin(ha), Math.tan(de) * Math.cos(la) - Math.sin(la) * Math.cos(ha));   // from north, clockwise
  return { el: el / RAD, az };
}
const IST = 5.5;
const now = new Date(Date.now() + IST * 3600000);
export const tod = { hour: 16.5, target: 16.5, month: now.getUTCMonth(), day: now.getUTCDate(), year: now.getUTCFullYear(), live: false, playing: false, elev: 30 };
const msAt = h => Date.UTC(tod.year, tod.month, tod.day) + (h - IST) * 3600000;
export function sunTimes() {
  let rise = null, set = null, noon = 12, best = -99, prev = sunPos(msAt(0)).el;
  for (let h = 1 / 30; h <= 24; h += 1 / 30) {
    const el = sunPos(msAt(h)).el;
    if (prev < -0.833 && el >= -0.833) rise = h;
    if (prev >= -0.833 && el < -0.833) set = h;
    if (el > best) { best = el; noon = h; }
    prev = el;
  }
  return { rise: rise == null ? 6 : rise, set: set == null ? 18 : set, noon, max: best };
}
/** a flattering afternoon hour: warm light, long but readable shadows */
export function niceHour() {
  const t = sunTimes(); let h = t.noon;
  while (h < t.set && sunPos(msAt(h)).el > 26) h += 1 / 12;
  return Math.round(h * 4) / 4;
}
export function fmtHour(h) {
  h = ((h % 24) + 24) % 24; let m = Math.round(h * 60); if (m >= 1440) m = 0;
  const hh = Math.floor(m / 60), mm = m % 60;
  return ((hh + 11) % 12 + 1) + ':' + String(mm).padStart(2, '0') + (hh < 12 ? ' AM' : ' PM');
}
export function setHour(h, animate = true) {
  tod.live = false; tod.target = ((h % 24) + 24) % 24;
  if (!animate) tod.hour = tod.target;
  emit('tod');
}
export function setMonth(m) { tod.month = m; tod.day = 15; tod.live = false; emit('tod'); }
export function setLive(v) {
  tod.live = v;
  if (v) { const n = new Date(Date.now() + IST * 3600000); tod.month = n.getUTCMonth(); tod.day = n.getUTCDate(); tod.year = n.getUTCFullYear(); }
  emit('tod');
}

// ---------------------------------------------------------------- colour keys by sun elevation (degrees)
const C = h => new THREE.Color(h);
const K = {
  zen: [[-18, C(0x03050c)], [-8, C(0x0a1330)], [-3, C(0x1c2c5e)], [0, C(0x2f4c8a)], [5, C(0x3f6fb5)], [15, C(0x3f78c8)], [40, C(0x3572c9)], [90, C(0x2f6cc6)]],
  hor: [[-18, C(0x090e1e)], [-8, C(0x1d2342)], [-3, C(0xa9604d)], [0, C(0xeb9458)], [5, C(0xf2c391)], [15, C(0xd9dfdc)], [40, C(0xc4d7e8)], [90, C(0xbdd3e8)]],
  fog: [[-18, C(0x080c19)], [-8, C(0x161b35)], [-3, C(0x5d4b5c)], [0, C(0xa97b63)], [5, C(0xc2a585)], [15, C(0xbccbd4)], [40, C(0xaec3d6)], [90, C(0xa9bfd4)]],
  glow: [[-18, C(0x000000)], [-8, C(0x2a1208)], [-3, C(0xff6a2a).multiplyScalar(0.7)], [0, C(0xff7a33).multiplyScalar(1.1)], [5, C(0xffab66).multiplyScalar(0.9)], [15, C(0xffe2b8).multiplyScalar(0.5)], [40, C(0xfff3dd).multiplyScalar(0.35)], [90, C(0xfff3dd).multiplyScalar(0.3)]],
  sun: [[0, C(0xff8a4a)], [3, C(0xffa566)], [8, C(0xffc48e)], [20, C(0xffe6c8)], [45, C(0xfff5e6)]],
  sunI: [[-2, 0], [0, 0.6], [3, 1.9], [8, 3.2], [20, 4.3], [45, 4.7]],
  hsky: [[-18, C(0x24345f)], [-3, C(0x5a5f8a)], [0, C(0x8e8aa6)], [5, C(0xa9b7d6)], [15, C(0xb9cdea)], [90, C(0xc3d6f0)]],
  hgnd: [[-18, C(0x0e121c)], [0, C(0x5a4636)], [5, C(0x8a735c)], [20, C(0x9a8f80)], [90, C(0xa39a8c)]],
  hI: [[-18, 0.26], [-6, 0.36], [0, 0.55], [5, 0.66], [20, 0.74], [90, 0.78]],
  exp: [[-18, 1.3], [-6, 1.2], [-2, 1.45], [2, 1.8], [6, 1.55], [12, 1.12], [25, 0.92], [90, 0.88]],      // the eye opens up at golden hour
  fogD: [[-18, 0.00006], [0, 0.00009], [10, 0.000085], [90, 0.00007]],
  cLit: [[-18, C(0x1a2340)], [-4, C(0x5a4c66)], [0, C(0xffb07a)], [6, C(0xffe0bd)], [20, C(0xffffff)], [90, C(0xffffff)]],
  cDark: [[-18, C(0x090d1a)], [-4, C(0x2a2740)], [0, C(0x6a5a78)], [6, C(0x8f93a8)], [20, C(0x9eabbd)], [90, C(0xa3b0c2)]],
};
const tmpC = new THREE.Color();
function ramp(keys, x, out) {
  let i = 0; while (i < keys.length - 2 && x > keys[i + 1][0]) i++;
  const a = keys[i], b = keys[i + 1], t = clamp((x - a[0]) / (b[0] - a[0]), 0, 1);
  if (typeof a[1] === 'number') return lerp(a[1], b[1], t);
  return (out || tmpC).copy(a[1]).lerp(b[1], t);
}

// ---------------------------------------------------------------- sky dome
const skyU = {
  uMoonDir: { value: new THREE.Vector3() }, uCloudLit: { value: new THREE.Color() }, uCloudDark: { value: new THREE.Color() },
  uCover: { value: 0.42 }, uSunDisc: { value: new THREE.Color() }, uStars: { value: 0 },
};
function makeSky() {
  const m = new THREE.ShaderMaterial({
    uniforms: Object.assign({}, U, skyU), side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: `varying vec3 vDir;void main(){vDir=position;vec4 p=modelViewMatrix*vec4(position,1.0);gl_Position=projectionMatrix*p;gl_Position.z=gl_Position.w;}`,
    fragmentShader: `varying vec3 vDir;uniform vec3 uMoonDir,uCloudLit,uCloudDark,uSunDisc;uniform float uCover,uStars;
` + ATM_PARS + `
float fbm5(vec2 p){float s=0.0,a=0.5;for(int i=0;i<${TIER > 0 ? 4 : 3};i++){s+=a*vn(p);p=p*2.03+vec2(17.1,9.2);a*=0.5;}return s;}
void main(){
 vec3 d=normalize(vDir);
 vec3 col=atmSky(d);
 float sd=max(dot(d,uSunSky),0.0);
 float up=smoothstep(-0.02,0.12,d.y);
 // stars and moon
 if(uStars>0.01){
  vec3 q=d*190.0;vec3 iq=floor(q),fq=fract(q)-0.5;
  float r=fract(sin(dot(iq,vec3(12.9898,78.233,37.719)))*43758.5453);
  float st=step(0.9972,r)*smoothstep(0.42,0.0,length(fq))*(0.55+0.45*sin(uTime*2.3+r*90.0));
  col+=vec3(0.9,0.95,1.0)*st*uStars*up*1.6;
  float md=max(dot(d,uMoonDir),0.0);
  col+=vec3(0.75,0.82,1.0)*(smoothstep(0.99962,0.99975,md)*2.2+pow(md,900.0)*0.35+pow(md,40.0)*0.05)*uStars;
 }
 float ca=0.0;
 if(d.y>0.005){
  vec2 uv=d.xz/(d.y+0.30);
  vec2 q=uv*1.15+uTime*vec2(0.0045,0.0019);
  float dn=fbm5(q);
  ca=smoothstep(1.0-uCover,1.0-uCover+0.3,dn)*smoothstep(0.02,0.26,d.y);
  float lit=fbm5(q+uSunSky.xz*0.09+0.031);
  float sh=clamp(0.45+(dn-lit)*3.0,0.0,1.0);
  vec3 cc=mix(uCloudLit,uCloudDark,sh)+atmGlow(sd)*0.7;
  cc=mix(atmFog(d),cc,smoothstep(0.0,0.25,d.y));
  col=mix(col,cc,ca*0.92);
 }
 col+=uSunDisc*smoothstep(0.99962,0.99982,sd)*(1.0-ca*0.9)*step(0.0,d.y+0.01);
 gl_FragColor=vec4(col,1.0);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), m);
  // drawn after the solid geometry and depth-tested at the far plane, so only the visible part of the sky is shaded
  mesh.frustumCulled = false; mesh.renderOrder = 1000; mesh.matrixAutoUpdate = false;
  return mesh;
}

let sky, sun, hemi, moonDir = new THREE.Vector3(), lastKey = '', lastTick = '';
export function initAtmo(scene) {
  sky = makeSky(); scene.add(sky);
  sun = new THREE.DirectionalLight(0xffffff, 3); sun.castShadow = true;
  const ms = TIER === 2 ? 4096 : TIER === 1 ? 2048 : 1024;
  sun.shadow.mapSize.set(ms, ms); sun.shadow.bias = -0.0002; sun.shadow.normalBias = 0.6;
  scene.add(sun); scene.add(sun.target);
  hemi = new THREE.HemisphereLight(0xffffff, 0x888888, 1); scene.add(hemi);
  ctx.sun = sun; ctx.hemi = hemi; ctx.sky = sky;
  const az = 142 * RAD, el = 50 * RAD;
  moonDir.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
  skyU.uMoonDir.value.copy(moonDir);
  tod.hour = tod.target = niceHour();
  updateAtmo(0);
}
export function updateAtmo(dt) {
  if (tod.live) { const n = new Date(Date.now() + IST * 3600000); tod.target = n.getUTCHours() + n.getUTCMinutes() / 60 + n.getUTCSeconds() / 3600; }
  if (tod.playing) { tod.target = (tod.target + dt * 1.0) % 24; tod.hour = tod.target; }
  else if (tod.hour !== tod.target) {
    const d = ((tod.target - tod.hour + 36) % 24) - 12, st = Math.min(Math.abs(d), Math.abs(d) * 2.6 * dt + 0.7 * dt);
    tod.hour = Math.abs(d) < 0.004 ? tod.target : (tod.hour + Math.sign(d) * st + 24) % 24;
  }
  const sp = sunPos(msAt(tod.hour)), e = sp.el; tod.elev = e;
  const ce = Math.cos(e * RAD);
  U.uSunSky.value.set(Math.sin(sp.az) * ce, Math.sin(e * RAD), -Math.cos(sp.az) * ce);
  ramp(K.zen, e, U.uZen.value); ramp(K.hor, e, U.uHor.value); ramp(K.fog, e, U.uFogCol.value); ramp(K.glow, e, U.uSunGlow.value);
  U.uFogDensity.value = ramp(K.fogD, e);
  const night = sst(1, -9, e), lamp = sst(4.5, -3.5, e), moonAmt = sst(-4, -11, e);
  U.uNight.value = night; U.uLamp.value = lamp; skyU.uStars.value = sst(-3, -11, e);
  ramp(K.cLit, e, skyU.uCloudLit.value); ramp(K.cDark, e, skyU.uCloudDark.value);
  const sI = ramp(K.sunI, e);
  skyU.uSunDisc.value.copy(ramp(K.sun, Math.max(e, 0))).multiplyScalar(e > -1.5 ? 14 : 0);
  // key light: the sun by day, the moon once it is dark
  const dir = U.uSunDir.value;
  if (e > -4) {
    const le = Math.max(e, 5) * RAD, c2 = Math.cos(le);
    dir.set(Math.sin(sp.az) * c2, Math.sin(le), -Math.cos(sp.az) * c2);
    sun.color.copy(ramp(K.sun, Math.max(e, 0))); sun.intensity = sI;
  } else {
    dir.copy(moonDir); sun.color.setHex(0x9fb6ff); sun.intensity = 0.30 * moonAmt;
  }
  U.uSunCol.value.copy(sun.color).multiplyScalar(sun.intensity);
  U.uCloudShade.value = TIER > 0 ? 0.34 * clamp(sI / 3, 0, 1) : 0;
  hemi.color.copy(ramp(K.hsky, e)); hemi.groundColor.copy(ramp(K.hgnd, e)); hemi.intensity = ramp(K.hI, e);
  if (ctx.renderer) ctx.renderer.toneMappingExposure = ramp(K.exp, e);
  const key = dir.x.toFixed(4) + dir.y.toFixed(4) + dir.z.toFixed(4);
  if (key !== lastKey) { lastKey = key; ctx.shadowDirty = true; }
  if (ctx.cam) { sky.matrix.makeScale(ctx.cam.far * 0.9, ctx.cam.far * 0.9, ctx.cam.far * 0.9).setPosition(ctx.cam.position); sky.matrixWorldNeedsUpdate = true; }
  // tell the interface once the light has actually changed (so it never reads a stale sun height)
  const tk = tod.hour + ':' + tod.month + ':' + tod.day;
  if (tk !== lastTick) { lastTick = tk; emit('todtick'); }
}
