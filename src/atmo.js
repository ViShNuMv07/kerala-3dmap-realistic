// Sky, sun and moon, time of day, haze. Also the shader patch that gives every material the same
// atmosphere (distance haze that glows toward the sun, drifting cloud shadows) so the whole scene
// stays consistent whether it is drawn straight to the screen or through the bloom pipeline.
import { THREE, U, ctx, clamp, lerp, sst, LAT0, LON0, TIER, emit, L_REFLECT, L_WATER } from './core.js';
import { TEX_PARS } from './textures.js';

export const GLSL_NOISE = `
uniform sampler2D uNoise;
float h21(vec2 p){vec3 p3=fract(vec3(p.xyx)*0.1031);p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z);}
// smooth noise, one value per unit square: the corners come from a small picture and are blended in one read
float vn(vec2 p){vec2 i=floor(p),f=p-i;return texture2D(uNoise,(i+f*f*(3.0-2.0*f)+0.5)/256.0).r;}
float fbm3(vec2 p){float s=0.0,a=0.5;for(int i=0;i<3;i++){s+=a*vn(p);p=p*2.03+vec2(17.1,9.2);a*=0.5;}return s;}
`;
/** the haze lies low over the city: how thick it is on average between two heights (1 at the ground) */
export const GLSL_HAZE = `
float hazeH(float a,float b){a=max(a,0.0)/480.0;b=max(b,0.0)/480.0;float d=b-a;return abs(d)<0.004?exp(-a):(exp(-a)-exp(-b))/d;}
`;
export const ATM_PARS = `
uniform vec3 uSunSky,uSunDir,uSunCol,uSunGlow,uFogCol,uZen,uHor;
uniform float uFogDensity,uCloudShade,uTime,uNight,uLamp,uRMain,uRMinor,uLow;
uniform sampler2D uLampMap;uniform vec4 uLampRect;
vec3 lampLight(vec2 p){return texture2D(uLampMap,(p-uLampRect.xy)/uLampRect.zw).rgb;}
` + GLSL_NOISE + GLSL_HAZE + `
vec3 atmGlow(float sd){return uSunGlow*(pow(sd,6.0)*0.20+pow(sd,40.0)*0.40);}
// away from a low sun the gold of the horizon turns to rose and blue; after dark the lights of the city hang in the haze
vec3 atmAway(vec3 c,vec3 d){if(uLow<0.01)return c;float k=uLow*(0.5-0.5*dot(d.xz,uSunSky.xz)/max(length(d.xz)*length(uSunSky.xz),1e-4));return mix(c,dot(c,vec3(0.3,0.5,0.2))*vec3(0.93,0.88,1.14),k*0.85);}
vec3 atmFog(vec3 dir){return atmAway(uFogCol,dir)+vec3(0.020,0.0135,0.0085)*uNight+atmGlow(max(dot(dir,uSunSky),0.0))*0.6;}
vec3 atmSky(vec3 d){float h=max(d.y,0.0);vec3 c=mix(atmAway(uHor,d),uZen,pow(h,0.36))+vec3(0.022,0.015,0.010)*uNight*exp(-h*6.0);float sd=max(dot(d,uSunSky),0.0);
 return mix(atmFog(d),c+atmGlow(sd),smoothstep(0.0,0.11,d.y));}
float cloudShadow(vec2 p){return smoothstep(0.50,0.74,fbm3(p*0.0007+uTime*vec2(0.004,0.0017)));}
// a trace of noise, as fine as the steps of the picture's number format: without it a clear sky or thick haze would show bands
vec3 atmDither(vec3 c,float k){return c*(1.0+(fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(0.06711056,0.00583715))))-0.5)*k*vec3(0.0156,0.0156,0.0312));}
vec3 atmApply(vec3 c,vec3 wp){vec3 vd=wp-cameraPosition;float dist=length(vd);vd/=max(dist,1e-3);
 if(uCloudShade>0.01)c*=1.0-uCloudShade*cloudShadow(wp.xz);
 float k=1.0-exp(-dist*uFogDensity*hazeH(cameraPosition.y,wp.y));return atmDither(mix(c,atmFog(vd),k),smoothstep(0.35,0.75,k));}
`;
/** what a surface mirrors: the sky, and on the higher levels the city around it from a cube picture (reflect.js) */
const ENV_PARS = `
uniform samplerCube uEnv,uEnvB;uniform vec3 uEnvPos,uEnvPosB;uniform float uEnvOn,uEnvMix;
vec3 envDir(vec3 r,vec3 o){float b=dot(o,r),c=dot(o,o)-1.44e6;return c<0.0?o+r*(sqrt(b*b-c)-b):r;}
vec3 envSky(vec3 r){return atmSky(r)*mix(0.30,1.0,smoothstep(-0.30,0.10,r.y));}
vec3 envSample(vec3 r,float rough,vec3 p){
 ${TIER > 1 ? `if(uEnvOn>0.5){vec3 a=textureLod(uEnv,envDir(r,p-uEnvPos),rough*6.0).rgb;if(uEnvMix<0.999)a=mix(textureLod(uEnvB,envDir(r,p-uEnvPosB),rough*6.0).rgb,a,uEnvMix);return a;}` : ''}
 return envSky(r);}
`;
/** Sun shadows. Near the camera the detailed map (ultra: shadows soften with the distance to what casts them, like real
    sunlight), beyond it a coarser map of the whole city, so towers on the horizon keep their shadows too. Every sample is
    compared with the depth the surface itself has at that spot (shSlope), so flat ground never shades itself in stripes. */
const SHADOW_PARS = TIER < 2 ? 'float gSun=1.0,gVis=1.0;' : `
float gSun=1.0,gVis=1.0,gPen=0.0;uniform vec3 uShR,uFarShR;uniform float uSunDisc,uFarShOn,uPx;uniform mat4 uFarShM;uniform highp sampler2DShadow uFarSh,uNearSh;
vec2 shSlope(){vec3 n=cross(dFdx(vWPos),dFdy(vWPos)),X=normalize(vec3(uSunDir.z,0.0,-uSunDir.x)),Y=cross(uSunDir,X);n/=max(length(n),1e-12);float l=dot(n,uSunDir);return vec2(dot(n,X),dot(n,Y))/(l<0.0?min(l,-0.14):max(l,0.14));}
float farShadow(vec3 p,vec2 sl){if(uFarShOn<0.5)return 1.0;vec3 c=(uFarShM*vec4(p,1.0)).xyz*0.5+0.5;if(any(lessThan(c,vec3(0.0)))||any(greaterThan(c,vec3(1.0))))return 1.0;
 c.z-=2.6/uFarShR.x;sl*=uFarShR.y/uFarShR.x;float s=0.0;for(int i=0;i<4;i++){vec2 o=(vec2(float(i&1),float(i>>1))-0.5)*1.7*uFarShR.z;s+=texture(uFarSh,vec3(c.xy+o,c.z+dot(o,sl)));}return s*0.25;}
`;
const NEAR_SHADOW = TIER < 2 ? '' : `
#if defined(USE_SHADOWMAP)&&NUM_DIR_LIGHT_SHADOWS>0
float sunShadow(sampler2D m,vec4 sc,vec2 sl){
 vec3 c=sc.xyz/sc.w;if(c.x<0.0||c.x>1.0||c.y<0.0||c.y>1.0||c.z>1.0)return 1.0;
 c.z-=(0.07+0.55*uShR.y*uShR.z)/uShR.x;sl*=uShR.y/uShR.x;
 ${TIER < 3 ? '' : 'if(distance(vWPos,cameraPosition)>1000.0)'}{float s=0.0;for(int i=0;i<4;i++){vec2 o=(vec2(float(i&1),float(i>>1))-0.5)*1.7*uShR.z;s+=texture(uNearSh,vec3(c.xy+o,c.z+dot(o,sl)));}return s*0.25;}
 ${TIER < 3 ? '' : `
 float a=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(0.06711056,0.00583715))))*6.2832,k=uSunDisc*uShR.x/uShR.y,zb=0.0,n=0.0,sr=clamp(k*0.20,3.0*uShR.z,30.0*uShR.z);
 // what stands in the way? the spot itself is asked first and the looks around it get sparser outward: spread evenly, they would miss a car and leave its shadow full of holes
 for(int i=0;i<9;i++){float r=float(i)/8.5*sr,t=a+float(i)*2.39996;vec2 o=vec2(cos(t),sin(t))*r;float zc=c.z+dot(o,sl),d=unpackRGBAToDepth(texture2D(m,c.xy+o));if(d<zc){zb+=zc-d;n+=1.0;}}
 float w=n<0.5?sr:clamp(zb/n*k*0.5,1.1*uShR.z,30.0*uShR.z),s=0.0;
 gPen=smoothstep(1.5,5.0,w*uShR.y*uPx/max(distance(vWPos,cameraPosition),1.0));
 if(n<0.5)return 1.0;
 for(int i=0;i<11;i++){float r=sqrt((float(i)+0.5)/11.0)*w,t=a+float(i)*2.39996;vec2 o=vec2(cos(t),sin(t))*r;s+=texture(uNearSh,vec3(c.xy+o,c.z+dot(o,sl)));}
 return s/11.0;`}}
#endif
`;
const LIGHTS = (() => {
  const src = THREE.ShaderChunk.lights_fragment_begin, m = src.match(/directLight\.color \*= \( directLight\.visible && receiveShadow \) \? (getShadow\( directionalShadowMap[^;]*\)) : 1\.0;/);
  if (!m) throw new Error('three.js changed its light loop: see LIGHTS in atmo.js');
  if (TIER < 2) return src.replace(m[0], m[0] + '\ndirectLight.color*=gSun;');
  return src.replace(m[0], `if(receiveShadow){vec2 cq=abs(vDirectionalShadowCoord[ i ].xy/vDirectionalShadowCoord[ i ].w*2.0-1.0),sl=shSlope();float edge=smoothstep(0.86,0.97,max(cq.x,cq.y)),sh=1.0,ok_=gSun*dot(geometryNormal,directLight.direction)>0.0?1.0:0.0;
  if(ok_>0.5){if(edge<1.0)sh=sunShadow(directionalShadowMap[ i ],vDirectionalShadowCoord[ i ],sl);if(edge>0.0)sh=mix(sh,farShadow(vWPos,sl),edge);}
  ${TIER < 3 ? '' : `// wide soft edges: neighbouring pixels share what they found (those turned away from the sun were not asked and do not count)
  {vec2 q2=mod(floor(gl_FragCoord.xy),2.0)-0.5;float a_=sh*ok_,n_=ok_-dFdx(ok_)*q2.x-dFdy(ok_)*q2.y;a_-=dFdx(a_)*q2.x+dFdy(a_)*q2.y;if(n_>0.4)sh=mix(sh,clamp(a_/n_,0.0,1.0),gPen);}`}
  gVis=sh*gSun;directLight.color*=gVis;}`);
})();

let patchId = 0;
/** a surface material: physically based on the higher levels, simple diffuse shading on the lower ones */
export const surf = (o = {}) => (TIER > 1 ? new THREE.MeshStandardMaterial(Object.assign({ roughness: 0.92, metalness: 0 }, o)) : new THREE.MeshLambertMaterial((({ roughness, metalness, ...r }) => r)(o)));
/** Patch a built-in material: adds vWPos, shadows, reflections, our haze, and optional custom chunks.
    reveal: the radius (uRMain, uRMinor) beyond which the build animation keeps this sunk under the desert. (Cutting it off in the pixel
    shader would keep the graphics chip from skipping what lies hidden, the desert under a park under a road.)
    fNorm may change gN, the direction of the surface in world space; gSun dims the sunlight (small shadows a shader works out itself); gVis is how much sunlight arrived in the end. */
export function patch(mat, o = {}) {
  const id = 'pm' + (patchId++);
  mat.onBeforeCompile = sh => {
    for (const k in U) sh.uniforms[k] = U[k];
    if (o.uniforms) Object.assign(sh.uniforms, o.uniforms);
    let v = sh.vertexShader, f = sh.fragmentShader;
    v = v.replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nuniform float uTime,uBuildT,uBuildDur,uRMain,uRMinor;\n' + (o.vPars || ''));
    v = v.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + (o.vMain || ''));
    v = v.replace('#include <project_vertex>', '#include <project_vertex>\n{vec4 wp_=vec4(transformed,1.0);\n#ifdef USE_INSTANCING\nwp_=instanceMatrix*wp_;\n#endif\nvWPos=(modelMatrix*wp_).xyz;}\n' + (o.reveal ? 'if(length(vWPos.xz)>' + o.reveal + '){vWPos.y-=90.0;mvPosition.xyz-=viewMatrix[1].xyz*90.0;gl_Position=projectionMatrix*mvPosition;}\n' : ''));
    f = f.replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\n' + ATM_PARS + ENV_PARS + (o.tex === false ? '' : TEX_PARS) + SHADOW_PARS + (o.fPars || ''));
    f = f.replace('#include <shadowmap_pars_fragment>', '#include <shadowmap_pars_fragment>\n' + NEAR_SHADOW);
    f = f.replace('#include <lights_fragment_begin>', LIGHTS);
    if (o.fColor) f = f.replace('#include <color_fragment>', '#include <color_fragment>\n' + o.fColor);
    if (o.fRough) f = f.replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n#ifdef STANDARD\n' + o.fRough + '\n#endif\n');
    if (o.fNorm) f = f.replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n{vec3 gN=inverseTransformDirection(normal,viewMatrix);\n' + o.fNorm + '\nnormal=normalize((viewMatrix*vec4(gN,0.0)).xyz);}');
    if (o.fEmis) f = f.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + o.fEmis);
    const mirror = o.noEnv || TIER < 2 ? '' : `
#ifdef STANDARD
if(uEnvOn>0.5&&material.roughness<0.88){vec3 ew=inverseTransformDirection(normal,viewMatrix),ev=normalize(vWPos-cameraPosition),er=reflect(ev,ew);
outgoingLight+=envSample(er,material.roughness,vWPos)*EnvironmentBRDF(normal,geometryViewDir,material.specularColor,material.specularF90,material.roughness)*smoothstep(-0.5,0.2,er.y+0.3);}
#endif
`;
    f = f.replace('#include <opaque_fragment>', mirror + (o.fLit || '') + (o.noLamp ? '' : '\nif(uLamp>0.003){outgoingLight+=diffuseColor.rgb*lampLight(vWPos.xz)*(uLamp*1.5*smoothstep(13.0,1.0,vWPos.y));}') + '\n#include <opaque_fragment>\ngl_FragColor.rgb=atmApply(gl_FragColor.rgb,vWPos);\n');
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
const GST = 4;                               // Gulf Standard Time, all year round
const now = new Date(Date.now() + GST * 3600000);
export const tod = { hour: 16, target: 16, month: now.getUTCMonth(), day: now.getUTCDate(), year: now.getUTCFullYear(), live: false, playing: false, elev: 30 };
const msAt = h => Date.UTC(tod.year, tod.month, tod.day) + (h - GST) * 3600000;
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
/** a flattering hour of the morning: the light falls on the sides of the towers seen from the home view, with long but readable shadows */
export function niceHour() {
  const t = sunTimes(); let h = t.noon;
  while (h > t.rise && sunPos(msAt(h)).el > 28) h -= 1 / 12;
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
  if (v) { const n = new Date(Date.now() + GST * 3600000); tod.month = n.getUTCMonth(); tod.day = n.getUTCDate(); tod.year = n.getUTCFullYear(); }
  emit('tod');
}

// ---------------------------------------------------------------- colour keys by sun elevation (degrees)
const C = h => new THREE.Color(h);
const K = {
  zen: [[-18, C(0x03050c)], [-8, C(0x0a1330)], [-3, C(0x1d2d60)], [0, C(0x33508c)], [5, C(0x416fb0)], [15, C(0x2a80cc)], [40, C(0x1f74c8)], [90, C(0x1a6abf)]],
  hor: [[-18, C(0x0b1020)], [-8, C(0x232544)], [-3, C(0xb0604a)], [0, C(0xec9a68)], [5, C(0xefc498)], [15, C(0xdfe5e2)], [40, C(0xcfe4ee)], [90, C(0xc6deed)]],
  fog: [[-18, C(0x0c1020)], [-8, C(0x1b1d36)], [-3, C(0x684f58)], [0, C(0xae8874)], [5, C(0xcab29c)], [15, C(0xd0d4d4)], [40, C(0xc2d3df)], [90, C(0xb9cfe0)]],
  glow: [[-18, C(0x000000)], [-8, C(0x2a1208)], [-3, C(0xff6a2a).multiplyScalar(0.7)], [0, C(0xff7a33).multiplyScalar(1.1)], [5, C(0xffab66).multiplyScalar(0.9)], [15, C(0xffe2b8).multiplyScalar(0.5)], [40, C(0xfff3dd).multiplyScalar(0.35)], [90, C(0xfff3dd).multiplyScalar(0.3)]],
  sun: [[0, C(0xff8a4a)], [3, C(0xffa566)], [8, C(0xffc48e)], [20, C(0xffe6c8)], [45, C(0xfff5e6)]],
  sunI: [[-2, 0], [0, 0.6], [3, 1.9], [8, 3.2], [20, 4.3], [45, 4.7]],
  hsky: [[-18, C(0x24345f)], [-3, C(0x5a5f8a)], [0, C(0x8e8aa6)], [5, C(0xa9b7d6)], [15, C(0xb9cdea)], [90, C(0xc3d6f0)]],
  hgnd: [[-18, C(0x0e121c)], [0, C(0x5a4636)], [5, C(0x947a60)], [20, C(0xb8a68c)], [90, C(0xc4b49a)]],
  hI: [[-18, 0.26], [-6, 0.36], [0, 0.62], [5, 0.92], [20, 1.25], [90, 1.35]],
  exp: [[-18, 1.9], [-6, 1.75], [-2, 1.95], [2, 2.1], [6, 1.95], [12, 1.72], [25, 1.6], [90, 1.45]],      // the eye opens up at golden hour
  fogD: [[-18, 0.00010], [0, 0.00015], [12, 0.00010], [90, 0.00006]],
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
  uCover: { value: 0.30 }, uSunDisc: { value: new THREE.Color() }, uStars: { value: 0 },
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
 gl_FragColor=vec4(atmDither(col,1.0),1.0);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), m);
  // drawn after the solid geometry and depth-tested at the far plane, so only the visible part of the sky is shaded
  mesh.frustumCulled = false; mesh.renderOrder = 1000; mesh.matrixAutoUpdate = false;
  return mesh;
}

let sky, sun, hemi, moonDir = new THREE.Vector3(), lastTick = '';
export function initAtmo(scene) {
  sky = makeSky(); scene.add(sky);
  sun = new THREE.DirectionalLight(0xffffff, 3); sun.castShadow = true;
  const ms = [1024, 2048, 4096, 4096][TIER];
  sun.shadow.mapSize.set(ms, ms); sun.shadow.bias = -0.00012; sun.shadow.normalBias = 0.5;
  if (TIER > 1) {               // the depth picture of this map is read with the graphics chip's own shadow test (see SHADOW_PARS)
    const dt = new THREE.DepthTexture(ms, ms, THREE.UnsignedIntType); dt.compareFunction = THREE.LessEqualCompare; dt.minFilter = dt.magFilter = THREE.LinearFilter;
    sun.shadow.map = new THREE.WebGLRenderTarget(ms, ms, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthTexture: dt }); U.uNearSh.value = dt; U.uShR.value.z = 1 / ms; sun.shadow.bias = 0; sun.shadow.normalBias = 0.08;
  }
  scene.add(sun); scene.add(sun.target);
  hemi = new THREE.HemisphereLight(0xffffff, 0x888888, 1); scene.add(hemi);
  for (const o of [sky, sun, hemi]) { o.layers.enable(L_REFLECT); o.layers.enable(L_WATER); }
  ctx.sun = sun; ctx.hemi = hemi; ctx.sky = sky;
  const az = 142 * RAD, el = 50 * RAD;
  moonDir.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
  skyU.uMoonDir.value.copy(moonDir);
  tod.hour = tod.target = niceHour();
  updateAtmo(0);
}
export function updateAtmo(dt) {
  if (tod.live) { const n = new Date(Date.now() + GST * 3600000); tod.target = n.getUTCHours() + n.getUTCMinutes() / 60 + n.getUTCSeconds() / 3600; }
  if (tod.playing) { tod.target = (tod.target + dt * 1.0) % 24; tod.hour = tod.target; }
  else if (tod.hour !== tod.target) {
    const d = ((tod.target - tod.hour + 36) % 24) - 12, st = Math.min(Math.abs(d), Math.abs(d) * 2.6 * dt + 0.7 * dt);
    tod.hour = Math.abs(d) < 0.004 ? tod.target : (tod.hour + Math.sign(d) * st + 24) % 24;
  }
  const sp = sunPos(msAt(tod.hour)), e = sp.el; tod.elev = e;
  const ce = Math.cos(e * RAD);
  U.uSunSky.value.set(Math.sin(sp.az) * ce, Math.sin(e * RAD), -Math.cos(sp.az) * ce);
  ramp(K.zen, e, U.uZen.value); ramp(K.hor, e, U.uHor.value); ramp(K.fog, e, U.uFogCol.value); ramp(K.glow, e, U.uSunGlow.value);
  U.uFogDensity.value = ramp(K.fogD, e); U.uLow.value = sst(17, 5, e) * sst(-9, -3, e);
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
  U.uCloudShade.value = TIER > 0 ? 0.13 * clamp(sI / 3, 0, 1) : 0;
  hemi.color.copy(ramp(K.hsky, e)); hemi.groundColor.copy(ramp(K.hgnd, e)); hemi.intensity = ramp(K.hI, e);
  if (ctx.renderer) ctx.renderer.toneMappingExposure = ramp(K.exp, e);
  if (ctx.cam) { sky.matrix.makeScale(ctx.cam.far * 0.9, ctx.cam.far * 0.9, ctx.cam.far * 0.9).setPosition(ctx.cam.position); sky.matrixWorldNeedsUpdate = true; }
  // tell the interface once the light has actually changed (so it never reads a stale sun height)
  const tk = tod.hour + ':' + tod.month + ':' + tod.day;
  if (tk !== lastTick) { lastTick = tk; emit('todtick'); }
}
