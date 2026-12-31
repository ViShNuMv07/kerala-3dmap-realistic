// The HDR pipeline: the scene is drawn into a floating-point buffer (ultra: two samples per pixel), then
//   ambient occlusion   soft contact shade in corners and street canyons, worked out from the depth picture
//   volumetric light    sunbeams between the towers, marched through the haze against the shadow maps; after dark the
//                       glow of the street lights hanging in the air
//   bloom               light spilling from whatever is brighter than the screen can show
//   tone mapping, colour grading for the time of day, dithering, and edge smoothing (SMAA; on dense screens only
//                       after dark, when glowing roof lines defeat multisampling, which works on the untamed light)
//   resizing            to the canvas, where the picture is drawn smaller to keep up with the screen, or larger where there is power to spare
import { THREE, U, ctx, TIER, clamp, lerp } from './core.js';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { GLSL_HAZE, tod } from './atmo.js';

/** samples per pixel: graphics chips that draw in tiles do two almost for free */
export const SAMPLES = TIER === 3 ? 2 : 0;
const FULL = TIER > 1, LEVELS = 6;
let P = null;
const VS = 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.0,1.0);}';
const pass = (fs, uniforms, defines = {}) => new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: fs, uniforms, defines, depthTest: false, depthWrite: false, toneMapped: false });
const VIEW = `
uniform sampler2D tDepth;uniform mat4 uP;varying vec2 vUv;
// distance along the view axis, and the point itself in camera space
float zAt(vec2 uv){return uP[3][2]/(texture2D(tDepth,uv).r*2.0-1.0+uP[2][2]);}
vec3 vpos(vec2 uv,float z){return vec3((uv*2.0-1.0+uP[2].xy)/vec2(uP[0][0],uP[1][1])*z,-z);}
float ign(vec2 p){return fract(52.9829189*fract(dot(p,vec2(0.06711056,0.00583715))));}
`;
const cu = () => ({ tDepth: { value: null }, uP: { value: new THREE.Matrix4() } });

const AO_FS = VIEW + `uniform vec2 uTx;uniform float uAsp;
#define PI 3.14159265
// This pass has half the size of the picture, so the middle of its pixels falls exactly between four of the full-size ones.
// Every look at the depth is moved onto the middle of one of them: left to rounding, it would jump from row to row (stripes).
vec2 px(vec2 u){return (floor(u/uTx)+0.5)*uTx;}
void main(){
 vec2 uv=(floor(vUv/uTx-0.25)+0.5)*uTx;float z=zAt(uv);if(z>7000.0){gl_FragColor=vec4(1.0,z,0.0,1.0);return;}
 vec3 p=vpos(uv,z);
 vec2 ex=vec2(uTx.x,0.0),ey=vec2(0.0,uTx.y);
 vec3 r=vpos(uv+ex,zAt(uv+ex))-p,l=p-vpos(uv-ex,zAt(uv-ex)),t=vpos(uv+ey,zAt(uv+ey))-p,b=p-vpos(uv-ey,zAt(uv-ey));
 vec3 n=normalize(cross(abs(r.z)<abs(l.z)?r:l,abs(t.z)<abs(b.z)?t:b)),v=normalize(-p);
 float R=clamp(z*0.055,1.6,95.0),pr=R/z*uP[1][1]*0.5,n1=ign(gl_FragCoord.xy),n2=fract(n1*7.31+gl_FragCoord.x*0.618+gl_FragCoord.y*0.367),ao=0.0;
 for(int s=0;s<SL;s++){
  float ph=(float(s)+n1)/float(SL)*PI;vec2 o=vec2(cos(ph),sin(ph));vec3 dir=vec3(o,0.0),ort=dir-dot(dir,v)*v,ax=normalize(cross(ort,v));
  vec3 pn=n-ax*dot(n,ax);float pl=length(pn)+1e-5,cn=clamp(dot(pn,v)/pl,0.0,1.0),nn=sign(dot(ort,pn))*acos(cn);
  float c0=cos(nn+PI*0.5),c1=cos(nn-PI*0.5),h0=c0,h1=c1;
  for(int j=0;j<ST;j++){
   float k=(float(j)+fract(n2+float(s*ST+j)*0.618034))/float(ST);vec2 of=o*vec2(uAsp,1.0)*(pr*k*k)+o*uTx*1.5;
   vec2 ua=px(uv+of),ub=px(uv-of);vec3 a=vpos(ua,zAt(ua))-p,c=vpos(ub,zAt(ub))-p;float da=length(a)+1e-4,db=length(c)+1e-4;
   h0=max(h0,mix(c0,dot(a,v)/da,clamp((R-da)/(R*0.62),0.0,1.0)));h1=max(h1,mix(c1,dot(c,v)/db,clamp((R-db)/(R*0.62),0.0,1.0)));
  }
  float a0=-acos(clamp(h1,-1.0,1.0)),a1=acos(clamp(h0,-1.0,1.0)),sn=sin(nn);
  ao+=pl*((cn+2.0*a0*sn-cos(2.0*a0-nn))+(cn+2.0*a1*sn-cos(2.0*a1-nn)))*0.25;
 }
 ao=clamp(ao/float(SL),0.03,1.0);
 gl_FragColor=vec4(mix(ao,1.0,smoothstep(3500.0,7000.0,z)),z,0.0,1.0);
}`;
const VOL_FS = VIEW + `
uniform mat4 uCW,uShM,uFarShM;uniform highp sampler2DShadow uFarSh,uNearSh;uniform sampler2D uLampMap;uniform vec4 uLampRect;
uniform vec3 uSunDir,uSunCol,uFogCol;uniform float uFogDensity,uLamp,uFarShOn;
` + GLSL_HAZE + `
void main(){
 float z=min(zAt(vUv),2.0e4);vec3 e=(uCW*vec4(vpos(vUv,z),1.0)).xyz,c=uCW[3].xyz,d=e-c;float L=length(d);d/=L;
 // start where the ray enters the haze and the town
 float t0=c.y>700.0&&d.y<0.0?min((700.0-c.y)/d.y,L):0.0,t1=min(L,t0+4600.0);if(d.y>0.02)t1=min(t1,t0+(900.0-min(c.y,850.0))/d.y);
 float j=ign(gl_FragCoord.xy),lit=0.0,dark=0.0,od=uFogDensity*t0*hazeH(c.y,c.y+d.y*t0),pt=t0;vec3 lamp=vec3(0.0);
 for(int i=0;i<NS;i++){
  float k=(float(i)+j)/float(NS),t=t0+(t1-t0)*k*(0.35+0.65*k),dt=t-pt;pt=t;vec3 p=c+d*t;
  float den=uFogDensity*exp(-max(p.y,0.0)/480.0);od+=den*dt;float T=exp(-od),a=T*den*dt;
  vec4 s=uShM*vec4(p,1.0);float vis=1.0;
  if(s.x>0.01&&s.x<0.99&&s.y>0.01&&s.y<0.99&&s.z<1.0)vis=texture(uNearSh,vec3(s.xy,s.z-0.0004));
  else if(uFarShOn>0.5){vec3 q=(uFarShM*vec4(p,1.0)).xyz*0.5+0.5;if(all(greaterThan(q,vec3(0.0)))&&all(lessThan(q,vec3(1.0))))vis=texture(uFarSh,vec3(q.xy,q.z-0.0004));}
  lit+=a*vis;dark+=a*(1.0-vis);
  if(uLamp>0.01)lamp+=texture2D(uLampMap,(p.xz-uLampRect.xy)/uLampRect.zw).rgb*(exp(-max(p.y,0.0)/11.0)*min(dt,60.0)*exp(-od));
 }
 float m=dot(d,uSunDir),g=0.74,hg=(1.0-g*g)/pow(1.0+g*g-2.0*g*m,1.5)*0.0796;
 vec3 o=uSunCol*lit*(hg*1.15+0.012)-uFogCol*dark*0.40+lamp*uLamp*0.0062;
 gl_FragColor=vec4(o,min(z,6.0e4));
}`;
/** smooths the grain of the two passes above without crossing the edges of things */
const BLUR_FS = `uniform sampler2D tIn;uniform vec2 uTx;varying vec2 vUv;
void main(){vec4 c=texture2D(tIn,vUv);float zc=c.DEP,ws=0.0;vec4 s=vec4(0.0);
 for(int y=-2;y<=2;y++)for(int x=-2;x<=2;x++){vec4 q=texture2D(tIn,vUv+vec2(float(x),float(y))*uTx);float w=exp(-abs(q.DEP-zc)/(zc*0.012+0.05))*(1.0-0.09*float(x*x+y*y));s+=q*w;ws+=w;}
 s/=ws;s.DEP=zc;gl_FragColor=s;}`;
const DOWN_FS = `uniform sampler2D tIn,tVol;uniform vec2 uTx;uniform float uThr,uFirst,uVol;varying vec2 vUv;
vec3 S(vec2 o){vec3 c=texture2D(tIn,vUv+o*uTx).rgb;
 if(uFirst>0.5){if(uVol>0.5)c=max(c+texture2D(tVol,vUv+o*uTx).rgb,0.0);c=min(c,vec3(60.0));float b=max(c.r,max(c.g,c.b)),k=clamp(b-uThr+0.35,0.0,0.7);k=k*k/1.4;c*=max(k,b-uThr)/max(b,1e-4);c/=1.0+0.18*max(c.r,max(c.g,c.b));}
 return c;}
void main(){vec3 a=S(vec2(-2.0,2.0))+S(vec2(2.0,2.0))+S(vec2(-2.0,-2.0))+S(vec2(2.0,-2.0)),b=S(vec2(0.0,2.0))+S(vec2(-2.0,0.0))+S(vec2(2.0,0.0))+S(vec2(0.0,-2.0)),m=S(vec2(-1.0,1.0))+S(vec2(1.0,1.0))+S(vec2(-1.0,-1.0))+S(vec2(1.0,-1.0));
 gl_FragColor=vec4(S(vec2(0.0))*0.125+a*0.03125+b*0.0625+m*0.125,1.0);}`;
const UP_FS = `uniform sampler2D tIn;uniform vec2 uTx;uniform float uK;varying vec2 vUv;
void main(){vec3 s=texture2D(tIn,vUv).rgb*4.0;
 for(int i=0;i<4;i++){vec2 o=i==0?vec2(1.0,0.0):i==1?vec2(-1.0,0.0):i==2?vec2(0.0,1.0):vec2(0.0,-1.0);s+=texture2D(tIn,vUv+o*uTx*1.3).rgb*2.0;vec2 q=i==0?vec2(1.0,1.0):i==1?vec2(-1.0,1.0):i==2?vec2(1.0,-1.0):vec2(-1.0,-1.0);s+=texture2D(tIn,vUv+q*uTx*1.3).rgb;}
 gl_FragColor=vec4(s/16.0*uK,1.0);}`;
const OUT_FS = `
#include <tonemapping_pars_fragment>
uniform sampler2D tIn,tBloom,tAo,tVol;uniform vec2 uHs,uVs;uniform vec3 uTint,uLift;uniform float uBloom,uSat,uCon,uVig,uAoK;
` + VIEW + `
// the smaller pictures are read back along the edges of the full-size one
vec4 pick(sampler2D t,vec2 hs,float z,int dep){vec2 q=vUv*hs-0.5,f=fract(q);ivec2 b=ivec2(floor(q));ivec2 m=ivec2(hs)-1;vec4 s=vec4(0.0);float ws=0.0;
 for(int i=0;i<4;i++){ivec2 o=ivec2(i&1,i>>1);vec4 c=texelFetch(t,clamp(b+o,ivec2(0),m),0);float w=(o.x==1?f.x:1.0-f.x)*(o.y==1?f.y:1.0-f.y);w=(w+0.02)/(0.02+abs((dep==1?c.g:c.a)-z)/z);s+=c*w;ws+=w;}return s/ws;}
void main(){
 vec3 c=texture2D(tIn,vUv).rgb;
 #ifdef FULL
 float z=min(zAt(vUv),2.0e4),ao=pick(tAo,uHs,z,1).r;
 float lum=dot(c,vec3(0.2126,0.7152,0.0722));ao=mix(1.0,ao,uAoK*(1.0-0.45*smoothstep(0.4,1.6,lum)));
 c*=pow(vec3(ao),vec3(1.0,1.06,1.14));                         // shade between sunlit walls is warm, not grey
 c=max(c+pick(tVol,uVs,z,0).rgb,0.0);
 #endif
 c+=texture2D(tBloom,vUv).rgb*uBloom;
 vec2 e=(vUv-0.5)*vec2(1.0,0.9);c*=1.0-uVig*smoothstep(0.18,0.75,dot(e,e)*2.0);
 c=NeutralToneMapping(c*uTint);
 // grading: gentle S-curve, colour strength that spares what is colourful already, tinted shadows
 c=mix(c,c*c*(3.0-2.0*c),uCon);
 float y=dot(c,vec3(0.2126,0.7152,0.0722)),mx=max(c.r,max(c.g,c.b)),mn=min(c.r,min(c.g,c.b));
 c=mix(vec3(y),c,1.0+(uSat-1.0)*(1.0-0.6*(mx-mn)));
 c+=uLift*(1.0-y)*(1.0-y)*smoothstep(0.0,0.12,y);
 c=clamp(c,0.0,1.0);c=mix(c*12.92,1.055*pow(c,vec3(1.0/2.4))-0.055,step(vec3(0.0031308),c));
 gl_FragColor=vec4(c+(ign(gl_FragCoord.xy)-0.5)/200.0,1.0);
}`;

/** Enlarges the picture to the size of the canvas and gives back the crispness that is lost in it: held back at hard edges
    (the idea of AMD's CAS), and off where neighbours differ so little that only grain would come out. (A kernel that follows
    the edges makes long roof lines cleaner, but turns the thousands of small houses on the horizon into squiggles.) */
const ZOOM_FS = `uniform sampler2D tIn;uniform vec2 uN;uniform float uK;varying vec2 vUv;
#define T(x,y) texture2D(tIn,vUv+vec2(x,y)/uN).rgb
void main(){vec3 e=T(0.0,0.0),a=T(0.0,-1.0),b=T(0.0,1.0),c=T(-1.0,0.0),d=T(1.0,0.0),lo=min(e,min(min(a,b),min(c,d))),hi=max(e,max(max(a,b),max(c,d))),s=hi-lo;
 vec3 w=-uK*smoothstep(0.012,0.06,max(s.r,max(s.g,s.b)))*sqrt(clamp(min(lo,1.0-hi)/max(hi,1e-3),0.0,1.0));
 gl_FragColor=vec4(clamp((e+(a+b+c+d)*w)/(1.0+4.0*w),0.0,1.0),1.0);}`;

const half = v => Math.max(4, Math.ceil(v / 2)), third = v => Math.max(4, Math.ceil(v / 3));
/** Four bytes a pixel instead of eight for the big picture, where the graphics chip can draw into that format: multisampling
    costs a third as much then. The steps between two colours are coarser, so atmo.js dithers what it draws. */
function compact(r) {
  if (!r.extensions.has('EXT_color_buffer_float')) return false;
  const gl = r.getContext(), n = gl.getInternalformatParameter(gl.RENDERBUFFER, gl.R11F_G11F_B10F, gl.SAMPLES); return !SAMPLES || !!n && n[0] >= SAMPLES;
}
export function makePipe() {
  const r = ctx.renderer, W = U.uRes.value.x, H = U.uRes.value.y, hf = { type: THREE.HalfFloatType, depthBuffer: false };
  const hdr = new THREE.WebGLRenderTarget(W, H, Object.assign({ type: THREE.HalfFloatType, samples: SAMPLES }, compact(r) ? { format: THREE.RGBFormat, internalFormat: 'R11F_G11F_B10F' } : {}));
  if (FULL) { hdr.depthTexture = new THREE.DepthTexture(W, H, THREE.UnsignedIntType); hdr.depthTexture.minFilter = hdr.depthTexture.magFilter = THREE.NearestFilter; }
  P = { hdr, ldr: new THREE.WebGLRenderTarget(W, H, { depthBuffer: false }), aa: new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false }), quad: new FullScreenQuad(), smaa: new SMAAPass(W, H), mips: [] };
  P.smaa.clear = true; for (const t of [P.smaa.edgesRT, P.smaa.weightsRT]) t.texture.type = THREE.UnsignedByteType;      // a byte is all these need, and half the traffic
  for (let i = 0; i < LEVELS; i++) P.mips.push(new THREE.WebGLRenderTarget(4, 4, hf));
  P.down = pass(DOWN_FS, { tIn: { value: null }, tVol: { value: null }, uTx: { value: new THREE.Vector2() }, uThr: { value: 1 }, uFirst: { value: 0 }, uVol: { value: 0 } });
  P.up = pass(UP_FS, { tIn: { value: null }, uTx: { value: new THREE.Vector2() }, uK: { value: 1 } }); P.up.blending = THREE.CustomBlending; P.up.blendSrc = THREE.OneFactor; P.up.blendDst = THREE.OneFactor; P.up.blendEquation = THREE.AddEquation; P.up.transparent = true;
  if (FULL) {
    P.ao = [0, 1].map(() => new THREE.WebGLRenderTarget(4, 4, Object.assign({ minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }, hf))); P.vol = [0, 1].map(() => new THREE.WebGLRenderTarget(4, 4, Object.assign({}, hf)));
    P.aoM = pass(AO_FS, Object.assign(cu(), { uTx: { value: new THREE.Vector2() }, uAsp: { value: 1 } }), { SL: TIER === 3 ? 3 : 2, ST: TIER === 3 ? 5 : 4 });
    const share = {}; for (const k of ['uLampMap', 'uLampRect', 'uSunDir', 'uSunCol', 'uFogCol', 'uFogDensity', 'uLamp', 'uFarSh', 'uNearSh', 'uFarShM', 'uFarShOn']) share[k] = U[k];
    P.volM = pass(VOL_FS, Object.assign(cu(), share, { uCW: { value: new THREE.Matrix4() }, uShM: { value: new THREE.Matrix4() } }), { NS: TIER === 3 ? 30 : 18 });
    P.blurA = pass(BLUR_FS, { tIn: { value: null }, uTx: { value: new THREE.Vector2() } }, { DEP: 'g' }); P.blurV = pass(BLUR_FS, { tIn: { value: null }, uTx: { value: new THREE.Vector2() } }, { DEP: 'a' });
  }
  P.out = pass(OUT_FS, Object.assign(cu(), { tIn: { value: hdr.texture }, tBloom: { value: P.mips[0].texture }, tAo: { value: null }, tVol: { value: null }, uHs: { value: new THREE.Vector2() }, uVs: { value: new THREE.Vector2() }, uTint: { value: new THREE.Vector3(1, 1, 1) }, uLift: { value: new THREE.Vector3() }, uBloom: { value: 1 }, uSat: { value: 1 }, uCon: { value: 0 }, uVig: { value: 0.2 }, uAoK: { value: 1 } }), FULL ? { FULL: 1 } : {});
  P.out.uniforms.toneMappingExposure = { value: 1 };
  P.zoom = pass(ZOOM_FS, { tIn: { value: null }, uN: { value: U.uRes.value }, uK: { value: 0 } });
  sizePipe(); return P;
}
export const pipe = () => P;
/** after a lost graphics context: forget the old buffers (they are gone already), new ones are made for the next frame */
export const dropPipe = () => { P = null; };
export function sizePipe() {
  if (!P) return; const W = U.uRes.value.x, H = U.uRes.value.y;
  P.hdr.setSize(W, H); P.ldr.setSize(W, H); P.smaa.setSize(W, H);
  let w = W, h = H; for (const m of P.mips) { w = half(w); h = half(h); m.setSize(w, h); }
  if (FULL) { for (const t of P.ao) t.setSize(half(W), half(H)); for (const t of P.vol) t.setSize(third(W), third(H)); }
}
// grading by the height of the sun: [elevation, tint, shadow tint, saturation, contrast]
const G = [[-12, [0.97, 0.99, 1.06], [0.004, 0.008, 0.022], 1.14, 0.20], [-3, [1.02, 0.98, 1.03], [0.010, 0.004, 0.018], 1.16, 0.20], [4, [1.06, 1.0, 0.94], [0.012, 0.004, 0.014], 1.14, 0.14], [14, [1.03, 1.0, 0.97], [0.0, 0.002, 0.008], 1.18, 0.34], [40, [1.01, 1.0, 0.99], [0.0, 0.002, 0.007], 1.20, 0.32]];
function grade(u) {
  const e = tod.elev; let i = 0; while (i < G.length - 2 && e > G[i + 1][0]) i++; const a = G[i], b = G[i + 1], t = clamp((e - a[0]) / (b[0] - a[0]), 0, 1);
  u.uTint.value.set(...a[1].map((v, k) => lerp(v, b[1][k], t))); u.uLift.value.set(...a[2].map((v, k) => lerp(v, b[2][k], t))); u.uSat.value = lerp(a[3], b[3], t); u.uCon.value = lerp(a[4], b[4], t);
}
const draw = (r, m, to) => { P.quad.material = m; r.setRenderTarget(to); P.quad.render(r); };
export function renderPipe(lamp) {
  const r = ctx.renderer, cam = ctx.cam, d = P.hdr.depthTexture, W = P.hdr.width, H = P.hdr.height, ac = r.autoClear;
  r.setRenderTarget(P.hdr); r.render(ctx.scene, cam); r.autoClear = false;
  if (FULL) {
    const hw = P.ao[0].width, hh = P.ao[0].height;
    for (const m of [P.aoM, P.volM, P.out]) { m.uniforms.tDepth.value = d; m.uniforms.uP.value.copy(cam.projectionMatrix); }
    P.aoM.uniforms.uTx.value.set(1 / W, 1 / H); P.aoM.uniforms.uAsp.value = H / W; if (!ctx.off.ao) draw(r, P.aoM, P.ao[0]);
    P.blurA.uniforms.tIn.value = P.ao[0].texture; P.blurA.uniforms.uTx.value.set(1 / hw, 1 / hh); if (!ctx.off.ao) draw(r, P.blurA, P.ao[1]);
    const v = P.volM.uniforms, sh = ctx.sun.shadow; v.uCW.value.copy(cam.matrixWorld); v.uShM.value.copy(sh.matrix); if (!ctx.off.vol) draw(r, P.volM, P.vol[0]);
    P.blurV.uniforms.tIn.value = P.vol[0].texture; P.blurV.uniforms.uTx.value.set(1 / P.vol[0].width, 1 / P.vol[0].height); if (!ctx.off.vol) draw(r, P.blurV, P.vol[1]);
    P.out.uniforms.tAo.value = P.ao[1].texture; P.out.uniforms.tVol.value = P.vol[1].texture; P.out.uniforms.uHs.value.set(hw, hh); P.out.uniforms.uVs.value.set(P.vol[0].width, P.vol[0].height);
  }
  const D = P.down.uniforms, Q = P.up.uniforms; let src = P.hdr.texture, w = W, h = H;
  D.uThr.value = lerp(1.35, 0.85, lamp); D.uFirst.value = 1; D.uVol.value = FULL ? 1 : 0; if (FULL) D.tVol.value = P.vol[1].texture;
  for (const m of P.mips) { D.tIn.value = src; D.uTx.value.set(1 / w, 1 / h); draw(r, P.down, m); D.uFirst.value = 0; D.uVol.value = 0; src = m.texture; w = m.width; h = m.height; }
  Q.uK.value = lerp(0.72, 0.86, lamp);
  for (let i = P.mips.length - 1; i > 0; i--) { Q.tIn.value = P.mips[i].texture; Q.uTx.value.set(1 / P.mips[i].width, 1 / P.mips[i].height); draw(r, P.up, P.mips[i - 1]); }
  const o = P.out.uniforms; o.uBloom.value = lerp(0.10, 0.26, lamp); o.toneMappingExposure.value = r.toneMappingExposure; o.uAoK.value = lerp(0.85, 0.7, lamp); o.uVig.value = lerp(0.16, 0.24, lamp); grade(o);
  // the last steps go straight to the canvas when the picture has its size
  const full = W === r.domElement.width && H === r.domElement.height, smooth = SAMPLES > 1 && W >= innerWidth * 1.15 && lamp < 0.3; let last = P.ldr;
  draw(r, P.out, full && smooth ? null : P.ldr);
  if (!smooth) { P.smaa.renderToScreen = full; if (!full) { P.aa.setSize(W, H); last = P.aa; } P.smaa.render(r, last, P.ldr); }
  if (!full) { P.zoom.uniforms.tIn.value = last.texture; P.zoom.uniforms.uK.value = 0.145 * clamp((r.domElement.width / W - 0.9) / 0.5, 0, 1); draw(r, P.zoom, null); }
  r.setRenderTarget(null); r.autoClear = ac;
}
