// The opening: the Earth from space, a turn toward the Gulf, a dive through haze to Dubai, and the
// city building itself as the camera settles into the home view.
import { THREE, $, STATE, U, ctx, clamp, LON0, LAT0, TIER } from './core.js';
import { GLSL_NOISE } from './atmo.js';
import { HOME, HOME_AT, render } from './engine.js';
import { startBuild, holdBuild, finishBuild } from './anim.js';
import { cancelFly, reduceMotion } from './camera.js';
import { syncOffset, closePops, setPanel, isPhone } from './ui.js';
import { endTour } from './tour.js';
import { cancelPick, closeCard } from './listings.js';
import VIEWS from './data/globe/globe.json';

const INTRO_END = 13.2, BUILD_AT = 6.8, DIVE = 6.2, RAD = Math.PI / 180;
const se = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const ll2v = (lon, lat, out) => { const a = lat * RAD, b = lon * RAD; return (out || new THREE.Vector3()).set(Math.cos(a) * Math.cos(b), Math.sin(a), -Math.cos(a) * Math.sin(b)); };
let E = null, loading = null, t0 = 0, built = false, passed = false;
const tmp = new THREE.Vector3();

function makeEarth() {
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 0.004, 60);
  // three pictures lie on top of each other (tools/build_globe.py): the whole Earth, Arabia, and the coast of the UAE, each sharper than the one before
  const tex = VIEWS.map((v, i) => { const t = new THREE.Texture(); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.minFilter = THREE.LinearMipmapLinearFilter; if (!i) t.wrapS = THREE.RepeatWrapping; return t; });
  const box = VIEWS.map(({ box: b }) => new THREE.Vector4((b[0] + 180) / 360, (90 - b[3]) / 180, 360 / (b[2] - b[0]), 180 / (b[3] - b[1])));
  const sunDir = ll2v(28, 16), show = { value: 0 }, uni = { map: { value: tex[0] }, mapA: { value: tex[1] }, mapB: { value: tex[2] }, uA: { value: box[1] }, uB: { value: box[2] }, uSun: { value: sunDir }, uTime: U.uTime, uNoise: U.uNoise, uShow: show };
  const globe = new THREE.Mesh(new THREE.SphereGeometry(1, 192, 96), new THREE.ShaderMaterial({
    uniforms: uni, transparent: true,
    vertexShader: 'varying vec2 vUv;varying vec3 vN,vP;void main(){vUv=uv;vN=normalize(position);vP=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
    fragmentShader: `uniform sampler2D map,mapA,mapB;uniform vec4 uA,uB;uniform vec3 uSun;uniform float uTime,uShow;varying vec2 vUv;varying vec3 vN,vP;
` + GLSL_NOISE + `
float fb(vec2 p){float s=0.0,a=0.5;for(int i=0;i<5;i++){s+=a*vn(p);p=p*2.02+vec2(13.7,7.3);a*=0.5;}return s;}
// a closer view, fading out toward its edges
vec3 over(vec3 c,sampler2D t,vec2 g,vec4 b){vec2 p=(g-b.xy)*b.zw,e=min(p,1.0-p);return mix(c,texture2D(t,p).rgb,smoothstep(0.0,0.14,min(e.x,e.y)));}
void main(){
 vec3 n=normalize(vN),v=normalize(cameraPosition-vP);
 vec2 g=vec2(vUv.x,1.0-vUv.y);vec3 base=over(over(texture2D(map,g).rgb,mapA,g,uA),mapB,g,uB);
 float sea=smoothstep(0.36,0.52,base.b/(base.r+base.g+base.b+1e-4));
 float nl=dot(n,uSun),day=smoothstep(-0.16,0.30,nl),lit=max(nl,0.0);
 // a little grain so the surface does not go soft when the camera gets close
 float cd=length(cameraPosition-vP),nearK=1.0-smoothstep(0.05,0.45,cd);
 base*=1.0+(fb(vUv*vec2(3600.0,1800.0))-0.5)*0.30*nearK*(1.0-sea*0.7);
 vec3 col=base*(0.035+1.25*lit)*mix(vec3(1.0,0.72,0.55),vec3(1.0),smoothstep(0.0,0.35,nl));
 vec3 h=normalize(uSun+v);col+=vec3(1.0,0.94,0.82)*pow(max(dot(n,h),0.0),130.0)*0.24*sea*day;
 // clouds
 vec2 cu=vUv*vec2(26.0,13.0)+vec2(uTime*0.004,0.0);
 float c=fb(cu+fb(cu*0.6)*1.4);c=smoothstep(0.50,0.80,c)*(0.55+0.45*smoothstep(0.2,0.75,fb(vUv*vec2(7.0,3.5)+3.1)));
 col=mix(col,vec3(1.0)*(0.05+1.10*lit),c*0.78*mix(0.25,1.0,smoothstep(0.15,1.2,cd)));      // thinner toward the end of the dive
 // faint city glow on the night side of the land
 col+=vec3(1.0,0.72,0.42)*(1.0-day)*(1.0-sea)*smoothstep(0.62,0.86,fb(vUv*vec2(420.0,210.0)))*0.16;
 // air: blue toward the limb, warm at the terminator
 float rim=pow(1.0-max(dot(n,v),0.0),2.6);
 col=mix(col,mix(vec3(0.95,0.45,0.22),vec3(0.36,0.60,1.0),smoothstep(-0.05,0.35,nl))*(0.12+0.95*day),rim*0.78);
 float s=dot(n,v);s*=abs(s);                                  // grows evenly from the edge of the disc inward: the outermost pixel is as solid as the part of it that is covered
 gl_FragColor=vec4(col*uShow,clamp(s/max(fwidth(s),1e-6),0.0,1.0));
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`,
  }));
  globe.renderOrder = 2; scene.add(globe);
  const halo = new THREE.Mesh(new THREE.SphereGeometry(1.085, 96, 48), new THREE.ShaderMaterial({
    uniforms: { uSun: uni.uSun, uShow: show }, side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: 'varying vec3 vN,vP;void main(){vN=normalize(position);vP=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
    fragmentShader: `uniform vec3 uSun;uniform float uShow;varying vec3 vN,vP;void main(){vec3 n=normalize(vN),v=normalize(cameraPosition-vP);
 float i=pow(clamp(-dot(n,v)/0.38,0.0,1.0),2.4);float d=smoothstep(-0.35,0.5,dot(n,uSun));
 gl_FragColor=vec4(mix(vec3(0.55,0.30,0.22),vec3(0.30,0.56,1.0),smoothstep(0.0,0.45,d))*i*(0.03+0.95*d)*uShow,1.0);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`,
  }));
  halo.renderOrder = 1; scene.add(halo);
  // stars
  const NS = 1700, sp = new Float32Array(NS * 3), sz = new Float32Array(NS); let seed = 9;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < NS; i++) { const u = rnd() * 2 - 1, a = rnd() * Math.PI * 2, r = Math.sqrt(1 - u * u); sp[i * 3] = r * Math.cos(a) * 40; sp[i * 3 + 1] = u * 40; sp[i * 3 + 2] = r * Math.sin(a) * 40; sz[i] = 0.6 + Math.pow(rnd(), 6) * 2.6; }
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(sp, 3)); sg.setAttribute('aS', new THREE.BufferAttribute(sz, 1));
  const stars = new THREE.Points(sg, new THREE.ShaderMaterial({
    uniforms: { uDpr: { value: 1 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: 'attribute float aS;uniform float uDpr;varying float vA;void main(){vA=min(1.0,aS*0.55);gl_PointSize=max(1.0,aS*uDpr);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
    fragmentShader: 'varying float vA;void main(){float r=clamp(1.0-length(gl_PointCoord-0.5)*2.0,0.0,1.0);gl_FragColor=vec4(vec3(0.86,0.92,1.0)*r*vA,1.0);}',
  }));
  stars.frustumCulled = false; scene.add(stars);
  // the pin on the city: the origin of the street map's own coordinates
  const here = ll2v(LON0, LAT0), q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), here);
  const pin = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 2.4), new THREE.ShaderMaterial({
    uniforms: { uR: { value: new THREE.Vector4() } }, transparent: true, depthTest: false, depthWrite: false,
    vertexShader: 'varying vec2 vP;void main(){vP=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
    // uR: size of the dot and of the ring, opacity of both. The edges are one pixel wide, however large the marker is; a soft shadow sets it off from the sand
    fragmentShader: `uniform vec4 uR;varying vec2 vP;
float disc(float r,float R,float w){return clamp((R-r)/w+0.5,0.0,1.0);}
void main(){float r=length(vP),w=max(fwidth(r),1e-5),a=max(disc(r,uR.x,w)*uR.z,disc(r,uR.y,w)*(1.0-disc(r,uR.y*0.84,w))*uR.w);
 float sh=0.34*max(uR.z*(1.0-smoothstep(uR.x*0.6,uR.x*2.2,r)),uR.w*(1.0-smoothstep(0.02,0.16,abs(r-uR.y*0.92))));
 gl_FragColor=vec4(mix(vec3(0.05,0.07,0.10),vec3(1.0,0.761,0.302),a/max(a+sh*(1.0-a),1e-4)),a+sh*(1.0-a));}`,
  }));
  pin.position.copy(here).multiplyScalar(1.0008); pin.quaternion.copy(q); pin.renderOrder = 5; scene.add(pin);
  return { scene, cam, pin, here, stars, tex, show, ok: false };
}
let pics = null;
/** starts compiling the shaders of the globe and unpacking its pictures; both happen beside everything else that is going on */
export function preloadIntro() {
  if (!E) { E = makeEarth(); ctx.renderer.compile(E.scene, E.cam); }
  return pics || (pics = Promise.all(JSON.parse($('earth').textContent).map(unpack)));
}
async function unpack(b64, i) {
  const s = atob(b64), a = new Uint8Array(s.length); for (let k = 0; k < a.length; k++) a[k] = s.charCodeAt(k);
  try { return await createImageBitmap(new Blob([a], { type: 'image/webp' }), TIER < 2 && !i ? { resizeWidth: 2048, resizeHeight: 1024, resizeQuality: 'high' } : undefined); }      // half the size does for the whole Earth on a phone
  catch (e) { const im = new Image(); im.src = 'data:image/webp;base64,' + b64; await im.decode(); return im; }
}
/** Brings the pictures onto the graphics chip and draws the globe once. On a first visit this happens behind the loading
    screen, so the opening starts without a hitch; when it is asked for later, its clock waits for them. */
export function prepareIntro() {
  return loading || (loading = preloadIntro().then(ims => ims.forEach((im, i) => { const t = E.tex[i]; t.image = im; t.needsUpdate = true; ctx.renderer.initTexture(t); })).catch(e => console.warn('globe', e)).then(() => {
    E.ok = true; if (!ctx.ready) { place(0); E.pin.visible = true; render(E.scene, E.cam); } else if (!ctx.introOn) dropEarth();
  }));
}
/** the memory of the pictures is handed back once the camera is through the clouds; a replay unpacks them again */
function dropEarth() {
  if (!E || !E.ok) return; E.ok = false; loading = pics = null;
  for (const t of E.tex) { t.dispose(); if (t.image && t.image.close) t.image.close(); t.image = null; t.version = 0; }
}

function setTitle(a) { const el = $('intro'); el.style.opacity = a.toFixed(3); el.style.visibility = a > 0.004 ? 'visible' : 'hidden'; }
function setWash(a) { const el = $('iwash'); el.style.opacity = a.toFixed(3); el.style.visibility = a > 0.004 ? 'visible' : 'hidden'; }

export function startIntro() {
  if (ctx.introOn) return;
  closePops(); endTour(false); cancelFly(); cancelPick(true); closeCard();
  prepareIntro();
  E.cam.aspect = innerWidth / innerHeight; E.cam.updateProjectionMatrix(); E.stars.material.uniforms.uDpr.value = ctx.renderer.getPixelRatio();
  $('itl').textContent = (STATE.intro && STATE.intro.title) || ('Welcome to ' + (STATE.brand || 'Dubai'));
  ctx.introOn = true; built = passed = false; t0 = performance.now(); document.body.classList.add('intro');
  ctx.ctl.enabled = false; ctx.ctl.autoRotate = false;
  holdBuild(); syncOffset(); setTitle(0); setWash(0);
}
export function endIntro(skipped) {
  if (!ctx.introOn) return;
  ctx.introOn = false; document.body.classList.remove('intro'); setTitle(0); setWash(0); dropEarth();
  const { cam, ctl } = ctx;
  if (skipped) { finishBuild(); }
  else if (!built) startBuild();
  cam.position.copy(HOME); ctl.target.copy(HOME_AT); ctx.aim = HOME_AT; cam.lookAt(ctl.target); ctl.enabled = true; ctl.update(); ctx.shadowDirty = true;
  try { sessionStorage.setItem('intro-done', '1'); } catch (e) { /* private mode */ }
  syncOffset();
}
/** the globe, its marker and the camera, t seconds after the start */
function place(t) {
  // the turn ends before the zoom does, so the pin stays in the picture on narrow phone screens too
  const e = se(t / 5.2), z = se((t - 2.4) / 3.6), c = E.cam;
  const d0 = Math.max(3.5, 1.18 / (Math.tan(20 * RAD) * Math.min(1, c.aspect))), dist = Math.exp(Math.log(d0) + (Math.log(1.03) - Math.log(d0)) * z);
  ll2v(-50 + (LON0 + 50) * e, 10 + (LAT0 - 10) * e, c.position).multiplyScalar(dist); c.up.set(0, 1, 0); c.lookAt(0, 0, 0);
  E.show.value = se(t / 0.7);
  const pulse = (t * 0.9) % 1, k = clamp((dist - 1) * 2.4, 0.03, 2.2), d = tmp.copy(c.position).sub(E.here), side = se(d.dot(E.here) / d.length() / 0.25), show = se((t - 0.9) / 0.8) * side;      // side: 0 while the city is still beyond the horizon
  E.pin.scale.setScalar(0.0045 * k * 6.9); E.pin.visible = show > 0; E.pin.material.uniforms.uR.value.set(1 / 6.9, (1.4 + pulse * 5.5) / 6.9, show, show * (1 - pulse) * 0.9);
}
/** returns true while the globe should be drawn instead of the city */
export function introStep() {
  if (!ctx.introOn) return false;
  if (!E.ok && !passed) t0 = performance.now();                          // still unpacking
  const t = (performance.now() - t0) / 1000;
  if (t >= INTRO_END) { endIntro(false); return false; }
  setTitle(t < 0.5 ? 0 : t < 1.5 ? t - 0.5 : t < 3.4 ? 1 : Math.max(0, 1 - (t - 3.4)));
  if (t < DIVE) { place(t); setWash(se((t - 5.0) / 1.2)); return true; }
  if (!passed) { passed = true; dropEarth(); }
  // through the haze and down to the city
  const u = (t - DIVE) / (INTRO_END - DIVE), e = se(u), { cam, ctl } = ctx;
  cam.position.set(HOME.x * e, Math.exp(Math.log(4200) + (Math.log(HOME.y) - Math.log(4200)) * e), 900 + (HOME.z - 900) * e);
  ctl.target.copy(HOME_AT); cam.lookAt(ctl.target);
  setWash(1 - se((t - DIVE) / 1.8));
  if (!built && t >= BUILD_AT) { built = true; startBuild(); }
  return false;
}
export const earth = () => E;

/** does this visit start with the opening? */
export function introDue() {
  let seen = false; try { seen = sessionStorage.getItem('intro-done') === '1'; } catch (e) { /* private mode */ }
  return !!(STATE.intro && STATE.intro.on !== false && !seen && !reduceMotion && location.hash !== '#admin' && !/^#listing-\d+$/.test(location.hash));
}
export function initIntro() {
  $('iskip').onclick = () => endIntro(true);
  $('introbtn').onclick = () => { closePops(); if (isPhone()) setPanel(false); startIntro(); };
  addEventListener('keydown', e => { if (e.key === 'Escape' && ctx.introOn) endIntro(true); });
  addEventListener('resize', () => { if (E) { E.cam.aspect = innerWidth / innerHeight; E.cam.updateProjectionMatrix(); } });
  const auto = introDue(); if (auto) startIntro();
  return auto;
}
