// The opening: the Earth from space, a turn toward Kerala, a dive through haze to Thalassery, and the
// town building itself as the camera settles into the home view.
import { THREE, $, STATE, U, ctx, clamp, LON0, LAT0 } from './core.js';
import { GLSL_NOISE } from './atmo.js';
import { HOME } from './engine.js';
import { startBuild, holdBuild, finishBuild } from './anim.js';
import { cancelFly, reduceMotion } from './camera.js';
import { syncOffset, closePops, setPanel, isPhone } from './ui.js';
import { endTour } from './tour.js';
import { cancelPick, closeCard } from './listings.js';

const INTRO_END = 13.2, BUILD_AT = 6.8, DIVE = 6.2, RAD = Math.PI / 180;
const se = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const ll2v = (lon, lat, out) => { const a = lat * RAD, b = lon * RAD; return (out || new THREE.Vector3()).set(Math.cos(a) * Math.cos(b), Math.sin(a), -Math.cos(a) * Math.sin(b)); };
let E = null, t0 = 0, built = false;

function makeEarth() {
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 0.004, 60);
  const tex = new THREE.TextureLoader().load($('earth').textContent.trim());
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; tex.wrapS = THREE.RepeatWrapping; tex.minFilter = THREE.LinearMipmapLinearFilter;
  const sunDir = ll2v(28, 16), uni = { map: { value: tex }, uSun: { value: sunDir }, uTime: U.uTime };
  const globe = new THREE.Mesh(new THREE.SphereGeometry(1, 128, 64), new THREE.ShaderMaterial({
    uniforms: uni,
    vertexShader: 'varying vec2 vUv;varying vec3 vN,vP;void main(){vUv=uv;vN=normalize(position);vP=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
    fragmentShader: `uniform sampler2D map;uniform vec3 uSun;uniform float uTime;varying vec2 vUv;varying vec3 vN,vP;
` + GLSL_NOISE + `
float fb(vec2 p){float s=0.0,a=0.5;for(int i=0;i<5;i++){s+=a*vn(p);p=p*2.02+vec2(13.7,7.3);a*=0.5;}return s;}
void main(){
 vec3 n=normalize(vN),v=normalize(cameraPosition-vP);
 vec3 base=texture2D(map,vUv).rgb;
 float sea=smoothstep(0.02,0.10,base.b-max(base.r,base.g)*0.92);
 float nl=dot(n,uSun),day=smoothstep(-0.16,0.30,nl),lit=max(nl,0.0);
 // a little grain so the surface does not go soft when the camera gets close
 float cd=length(cameraPosition-vP),nearK=1.0-smoothstep(0.12,0.9,cd);
 base*=1.0+(fb(vUv*vec2(900.0,450.0))-0.5)*0.5*nearK*(1.0-sea*0.6);
 vec3 col=base*(0.035+1.25*lit)*mix(vec3(1.0,0.72,0.55),vec3(1.0),smoothstep(0.0,0.35,nl));
 vec3 h=normalize(uSun+v);col+=vec3(1.0,0.94,0.82)*pow(max(dot(n,h),0.0),70.0)*0.55*sea*day;
 // clouds
 vec2 cu=vUv*vec2(26.0,13.0)+vec2(uTime*0.004,0.0);
 float c=fb(cu+fb(cu*0.6)*1.4);c=smoothstep(0.50,0.80,c)*(0.55+0.45*smoothstep(0.2,0.75,fb(vUv*vec2(7.0,3.5)+3.1)));
 col=mix(col,vec3(1.0)*(0.05+1.10*lit),c*0.78);
 // faint city glow on the night side of the land
 col+=vec3(1.0,0.72,0.42)*(1.0-day)*(1.0-sea)*smoothstep(0.62,0.86,fb(vUv*vec2(420.0,210.0)))*0.16;
 // air: blue toward the limb, warm at the terminator
 float rim=pow(1.0-max(dot(n,v),0.0),2.6);
 col=mix(col,mix(vec3(0.95,0.45,0.22),vec3(0.36,0.60,1.0),smoothstep(-0.05,0.35,nl))*(0.12+0.95*day),rim*0.78);
 gl_FragColor=vec4(col,1.0);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`,
  }));
  scene.add(globe);
  const halo = new THREE.Mesh(new THREE.SphereGeometry(1.085, 96, 48), new THREE.ShaderMaterial({
    uniforms: { uSun: uni.uSun }, side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: 'varying vec3 vN,vP;void main(){vN=normalize(position);vP=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
    fragmentShader: `uniform vec3 uSun;varying vec3 vN,vP;void main(){vec3 n=normalize(vN),v=normalize(cameraPosition-vP);
 float i=pow(clamp(-dot(n,v)/0.38,0.0,1.0),2.4);float d=smoothstep(-0.35,0.5,dot(n,uSun));
 gl_FragColor=vec4(mix(vec3(0.55,0.30,0.22),vec3(0.30,0.56,1.0),smoothstep(0.0,0.45,d))*i*(0.03+0.95*d),1.0);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`,
  }));
  scene.add(halo);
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
  // the pin on the town: the origin of the street map's own coordinates
  const here = ll2v(LON0, LAT0), q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), here);
  const pinMat = () => new THREE.MeshBasicMaterial({ color: 0xffc24d, transparent: true, depthTest: false, depthWrite: false, toneMapped: false });
  const dot = new THREE.Mesh(new THREE.CircleGeometry(0.0045, 24), pinMat()), ring = new THREE.Mesh(new THREE.RingGeometry(0.82, 1, 48), pinMat());
  for (const m of [dot, ring]) { m.position.copy(here).multiplyScalar(1.0008); m.quaternion.copy(q); m.renderOrder = 5; scene.add(m); }
  return { scene, cam, dot, ring, stars };
}

function setTitle(a) { const el = $('intro'); el.style.opacity = a.toFixed(3); el.style.visibility = a > 0.004 ? 'visible' : 'hidden'; }
function setWash(a) { const el = $('iwash'); el.style.opacity = a.toFixed(3); el.style.visibility = a > 0.004 ? 'visible' : 'hidden'; }

export function startIntro() {
  if (ctx.introOn) return;
  closePops(); endTour(false); cancelFly(); cancelPick(true); closeCard();
  if (!E) E = makeEarth();
  E.cam.aspect = innerWidth / innerHeight; E.cam.updateProjectionMatrix(); E.stars.material.uniforms.uDpr.value = ctx.renderer.getPixelRatio();
  $('itl').textContent = (STATE.intro && STATE.intro.title) || ('Welcome to ' + (STATE.brand || 'Thalassery'));
  ctx.introOn = true; built = false; t0 = performance.now(); document.body.classList.add('intro');
  ctx.ctl.enabled = false; ctx.ctl.autoRotate = false;
  holdBuild(); syncOffset(); setTitle(0); setWash(0);
}
export function endIntro(skipped) {
  if (!ctx.introOn) return;
  ctx.introOn = false; document.body.classList.remove('intro'); setTitle(0); setWash(0);
  const { cam, ctl } = ctx;
  if (skipped) { finishBuild(); }
  else if (!built) startBuild();
  cam.position.copy(HOME); ctl.target.set(0, 0, 0); cam.lookAt(ctl.target); ctl.enabled = true; ctl.update(); ctx.shadowDirty = true;
  try { sessionStorage.setItem('intro-done', '1'); } catch (e) { /* private mode */ }
  syncOffset();
}
/** returns true while the globe should be drawn instead of the city */
export function introStep() {
  if (!ctx.introOn) return false;
  const t = (performance.now() - t0) / 1000;
  if (t >= INTRO_END) { endIntro(false); return false; }
  setTitle(t < 0.5 ? 0 : t < 1.5 ? t - 0.5 : t < 3.4 ? 1 : Math.max(0, 1 - (t - 3.4)));
  if (t < DIVE) {
    // the turn ends before the zoom does, so the pin stays in the picture on narrow phone screens too
    const e = se(t / 5.2), z = se((t - 2.4) / 3.6), c = E.cam;
    const d0 = Math.max(3.5, 1.18 / (Math.tan(20 * RAD) * Math.min(1, c.aspect))), dist = Math.exp(Math.log(d0) + (Math.log(1.03) - Math.log(d0)) * z);
    ll2v(-50 + (LON0 + 50) * e, 10 + (LAT0 - 10) * e, c.position).multiplyScalar(dist); c.up.set(0, 1, 0); c.lookAt(0, 0, 0);
    const pulse = (t * 0.9) % 1, k = clamp((dist - 1) * 2.4, 0.03, 2.2);
    E.dot.scale.setScalar(k); E.ring.scale.setScalar(0.0045 * k * (1.4 + pulse * 5.5)); E.ring.material.opacity = (1 - pulse) * 0.9;
    const show = se((t - 0.9) / 0.8); E.dot.material.opacity = show; E.ring.visible = show > 0.5;
    setWash(se((t - 5.0) / 1.2));
    return true;
  }
  // through the haze and down to the city
  const u = (t - DIVE) / (INTRO_END - DIVE), e = se(u), { cam, ctl } = ctx;
  cam.position.set(HOME.x * e, Math.exp(Math.log(4200) + (Math.log(HOME.y) - Math.log(4200)) * e), 900 + (HOME.z - 900) * e);
  ctl.target.set(0, 0, 0); cam.lookAt(ctl.target);
  setWash(1 - se((t - DIVE) / 1.8));
  if (!built && t >= BUILD_AT) { built = true; startBuild(); }
  return false;
}
export const earth = () => E;

export function initIntro() {
  $('iskip').onclick = () => endIntro(true);
  $('introbtn').onclick = () => { closePops(); if (isPhone()) setPanel(false); startIntro(); };
  addEventListener('keydown', e => { if (e.key === 'Escape' && ctx.introOn) endIntro(true); });
  addEventListener('resize', () => { if (E) { E.cam.aspect = innerWidth / innerHeight; E.cam.updateProjectionMatrix(); } });
  let seen = false; try { seen = sessionStorage.getItem('intro-done') === '1'; } catch (e) { /* private mode */ }
  const auto = STATE.intro && STATE.intro.on !== false && !seen && !reduceMotion && location.hash !== '#admin' && !/^#listing-\d+$/.test(location.hash);
  if (auto) startIntro();
  return auto;
}
