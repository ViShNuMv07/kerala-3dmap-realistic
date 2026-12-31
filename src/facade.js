// What the walls look like, worked out per pixel: plaster villas, apartment blocks with deep balconies, curtain walls,
// stone and steel towers. On the higher levels windows sit back in the wall and have rooms behind them (traced as little
// boxes), glass panes are never quite flat, and every pane mirrors the city around it.
import { THREE, TIER } from './core.js';
import { LAYER } from './textures.js';

/** looks of a facade (the low four bits of aFac.w) */
export const LOOK = { villa: 0, balcony: 1, glass: 2, fins: 3, ribbon: 4, frame: 5, steel: 6, bare: 7, sheet: 8, arch: 9, louvre: 10, plain: 11 };
export const F_SHOP = 16, F_FLOOD = 32, F_CROWN = 64;
/** roofs (aFac.w on faces that look up) */
export const ROOF = { gravel: 0, membrane: 1, tiles: 2, metal: 3, paved: 4 };
/** coatings of the glass: how much it mirrors, its colour in reflection, its colour looked through */
const GLASS = [[0.09, [0.95, 0.98, 1], [0.70, 0.76, 0.76]], [0.34, [0.60, 0.79, 1], [0.30, 0.42, 0.52]], [0.30, [0.36, 0.58, 0.92], [0.18, 0.28, 0.42]], [0.32, [0.52, 0.86, 0.86], [0.26, 0.44, 0.44]],
  [0.46, [0.92, 0.96, 1], [0.42, 0.46, 0.50]], [0.34, [1, 0.77, 0.54], [0.46, 0.36, 0.27]], [0.20, [0.72, 0.78, 0.86], [0.17, 0.19, 0.22]], [0.42, [1, 0.74, 0.38], [0.50, 0.38, 0.20]]];
export const GLASS_U = { uGR: { value: GLASS.map(g => new THREE.Vector4(...g[1], g[0])) }, uGT: { value: GLASS.map(g => new THREE.Vector3(...g[2])) } };
const RICH = TIER > 1;

export const VERT_PARS = `attribute vec4 aCol;attribute vec4 aFac;attribute vec4 aGeo;attribute vec2 aAnim;
varying vec4 vCol;varying vec4 vFac;varying vec4 vGeo;varying float vHot;varying vec3 vNrm;varying float vY;`;
const GROW = `{float bk=clamp((uBuildT-aAnim.x*0.001)/uBuildDur,0.0,1.0);float be=1.0-pow(1.0-bk,4.0);
transformed.y=(bk<=0.0)?-6.0:transformed.y*be-6.0*(1.0-be);}`;
export const VERT_MAIN = `vCol=aCol;vFac=vec4(aFac.xyz*0.05,aFac.w);vGeo=vec4(aGeo.x*0.05,aGeo.y*0.001,aGeo.z,aGeo.w*0.05);vHot=aAnim.y;vNrm=normal;vY=position.y;
` + GROW;
export const DEPTH_PARS = 'attribute vec2 aAnim;', DEPTH_MAIN = GROW;

export const FRAG_PARS = `varying vec4 vCol;varying vec4 vFac;varying vec4 vGeo;varying float vHot;varying vec3 vNrm;varying float vY;
uniform vec3 uHotCol;uniform float uLite;
float bRough=0.9,bMetal=0.0,bRefl=0.0;vec3 bF0=vec3(0.04),bEmis=vec3(0.0),bN=vec3(0.0,1.0,0.0),bGl=vec3(0.0,1.0,0.0);
uniform vec4 uGR[8];uniform vec3 uGT[8];      // the coatings: colour and strength of the reflection, colour looked through
float box2(vec2 p,vec2 lo,vec2 hi,vec2 aa){vec2 a=smoothstep(lo-aa,lo+aa,p)*(1.0-smoothstep(hi-aa,hi+aa,p));return a.x*a.y;}
float band(float x,float a,float b,float w){return smoothstep(a-w,a+w,x)*(1.0-smoothstep(b-w,b+w,x));}
// share of a repeating line of width w (period 1) under a pixel of size fw: sharp near by, an even tone far away
float rep(float x,float w,float fw){float k=clamp(fw*1.6-0.35,0.0,1.0),q=abs(fract(x+0.5)-0.5);return mix(1.0-smoothstep(w*0.5-fw*0.6,w*0.5+fw*0.6,q),w,k);}
vec3 signCol(float r){return r<0.2?vec3(0.50,0.03,0.03):r<0.4?vec3(0.02,0.10,0.36):r<0.55?vec3(0.70,0.45,0.05):r<0.7?vec3(0.02,0.26,0.16):r<0.85?vec3(0.8,0.8,0.76):vec3(0.03,0.03,0.035);}
vec3 lampCol(float r){return r<0.40?vec3(1.0,0.62,0.32):r<0.74?vec3(1.0,0.80,0.56):vec3(0.80,0.90,1.0);}
${RICH ? `
/** the room behind a pane: p on the pane, d the view ray (z into the building), s the size of the room. rgb and distance */
vec4 room(vec2 p,vec3 d,vec3 s,float id,float office){
 d+=vec3(1e-4);vec3 t=(vec3(d.x>0.0?s.x:0.0,d.y>0.0?s.y:0.0,s.z)-vec3(p,0.0))/d;float m=min(t.x,min(t.y,t.z));vec3 h=vec3(p,0.0)+d*m;
 float r1=fract(id*7.31),r2=fract(id*13.77),r3=fract(id*29.11);vec3 wall=mix(vec3(0.62,0.58,0.52),r1<0.5?vec3(0.70,0.69,0.66):vec3(0.44,0.40,0.36),r2),c;
 if(m==t.y){if(d.y>0.0){c=vec3(0.78);vec2 g=fract(h.xz/vec2(1.5,1.5));c+=office*3.0*box2(g,vec2(0.25,0.38),vec2(0.75,0.62),vec2(0.03));}
  else c=mix(mix(vec3(0.30,0.19,0.11),vec3(0.42,0.40,0.38),r3)*(0.85+0.15*step(0.5,fract(h.x*3.0))),vec3(0.22,0.23,0.26),office);}
 else if(m==t.z){c=wall*0.92;c=mix(c,vec3(0.16,0.12,0.09),band(h.x,s.x*0.12,s.x*0.12+0.9,0.02)*step(h.y,2.1));
  vec2 q=(h.xy-vec2(s.x*(0.45+0.2*r1),1.35))/vec2(0.7,0.45);c=mix(c,mix(vec3(0.10,0.18,0.24),vec3(0.55,0.30,0.14),r3),box2(q,vec2(-1.0),vec2(1.0),vec2(0.03)));}
 else c=wall;
 // a row of furniture half way in
 float zf=s.z*(0.35+0.3*r2);if(zf/d.z<m){vec2 q=p+d.xy*(zf/d.z);float top=0.75+0.35*step(0.5,fract(q.x*0.9+r1));if(q.y<top&&fract(q.x/2.3+r3)<0.72){c=mix(vec3(0.17,0.14,0.12),vec3(0.36,0.33,0.30),fract(r3*5.0+floor(q.x/2.3)*0.37));m=zf/d.z;h=vec3(q,zf);}}
 return vec4(c*(0.55+0.45*smoothstep(0.0,0.5,min(h.y,s.y-h.y))),h.z);}
/** a shop: shelves of goods along the walls, and a display just behind the pane, dummies in new clothes or things on pedestals. fw: size of a pixel there */
vec4 store(vec2 p,vec3 d,vec3 s,float id,float fw){
 d+=vec3(1e-4);vec3 t=(vec3(d.x>0.0?s.x:0.0,d.y>0.0?s.y:0.0,s.z)-vec3(p,0.0))/d;float m=min(t.x,min(t.y,t.z));vec3 h=vec3(p,0.0)+d*m,c;
 float r1=fract(id*7.31),r2=fract(id*13.77),r3=fract(id*29.11),near=1.0-smoothstep(0.05,0.22,fw);vec3 tint=mix(vec3(0.60,0.47,0.33),r1<0.5?vec3(0.68,0.67,0.64):vec3(0.34,0.36,0.38),r2);
 if(m==t.y)c=d.y>0.0?vec3(0.62)+near*1.5*box2(fract(h.xz/vec2(1.2,1.6)),vec2(0.40),vec2(0.60),vec2(0.05)):mix(vec3(0.46,0.42,0.37),vec3(0.30,0.24,0.18),r3)*(0.9+0.1*step(0.5,fract(h.x*1.25)));
 else{
  vec2 g=vec2(m==t.z?h.x:h.z,h.y)/vec2(mix(0.18,0.50,r3),0.44);float row=floor(g.y);g.x+=h21(vec2(row,id*17.0))*5.0;float k=h21(vec2(floor(g.x),row+id*31.0));vec2 f=fract(g);
  vec3 goods=mix(tint,r3<0.5?vec3(0.40,0.17,0.11):vec3(0.15,0.25,0.33),0.6*step(0.62,k))*(0.45+0.65*fract(k*13.0));
  c=mix(tint*0.30,goods,box2(f,vec2(0.05,0.08),vec2(0.95,0.42+0.45*fract(k*5.0)),vec2(0.05)));c=mix(c,tint,step(f.y,0.07));
  c=mix(tint*0.85,mix(tint*0.52,c,near),step(h.y,2.3));
 }
 vec2 q=p+d.xy*(0.9/d.z);if(0.9/d.z<m){
  float n=floor(q.x/0.95),k=h21(vec2(n,id*53.0)),x=abs(fract(q.x/0.95)-0.5)*0.95,y=q.y-0.24,w=0.0;vec3 o=mix(vec3(0.62,0.60,0.56),vec3(0.20,0.17,0.15),r2);
  if(y<0.0)w=1.0;
  else if(r1<0.55){if(k<0.62){w=y<0.85?0.13:y<1.42?0.20-0.06*abs(y-1.2):y<1.50?0.045:y<1.72?0.09:0.0;vec3 cl=k<0.2?vec3(0.55,0.10,0.09):k<0.4?vec3(0.10,0.17,0.32):vec3(0.62,0.58,0.50);o=y>1.42?vec3(0.70,0.66,0.60):y>0.70?cl:cl*0.35;}}
  else if(k<0.7){float hh=0.55+0.35*fract(k*9.0);w=y<hh?0.24:y<hh+0.30?0.15:0.0;if(y>hh)o=mix(tint,vec3(0.50,0.33,0.10),fract(k*23.0));}
  if(x<w){c=mix(c,o,max(near,0.35));m=0.9/d.z;h=vec3(q,0.9);}
 }
 return vec4(c,h.z);}` : ''}`;

export const FRAG_COLOR = `
float seed=vCol.a,code=floor(vFac.w+0.5);vec3 base=pow(vCol.rgb,vec3(2.2)),col=base;
vec3 toP=vWPos-cameraPosition;float cdist=length(toP);vec3 vd=toP/cdist;bN=normalize(vNrm);bGl=bN;
if(vNrm.y<-0.5){col*=0.7;}
else if(vNrm.y>0.5||(vNrm.y>0.2&&code==${ROOF.tiles}.0)){
 vec2 p=vWPos.xz;float nk=1.0-smoothstep(120.0,650.0,cdist);
 col*=0.90+0.17*vn(p*0.13+seed*91.0);col*=1.0-0.13*smoothstep(0.45,0.9,vn(p*0.31+seed*7.0)*0.6+vn(p*0.09+seed*3.0)*0.4);
 if(code!=${ROOF.tiles}.0){                // sheets laid in lanes along the building, darker at the joints where dust collects
  float an=vFac.x*0.1;vec2 ax=vec2(cos(an),sin(an)),rp=vec2(dot(p,ax),dot(p,vec2(-ax.y,ax.x)));float fw=max(fwidth(p.x),fwidth(p.y));
  float jt=max(rep(rp.x/12.0,0.014,fw/12.0),rep(rp.y/4.0,0.03,fw/4.0));col*=1.0-0.30*jt*(1.0-smoothstep(1.2,3.5,fw));col*=0.965+0.07*h21(floor(rp/vec2(12.0,4.0))+seed*17.0);}
 if(code==${ROOF.tiles}.0){                // clay tiles in courses down the slope
  vec2 dn=length(vNrm.xz)>0.1?normalize(vNrm.xz):vec2(0.92,0.39),tc=vec2(dot(p,vec2(-dn.y,dn.x))/0.24,dot(p,dn)/0.32);float nt=1.0-smoothstep(16.0,130.0,cdist);
  col*=mix(1.0,(0.72+0.34*smoothstep(0.0,0.4,fract(tc.y)))*(0.86+0.18*cos(tc.x*6.2832)),nt);col*=1.0+(h21(floor(tc)+seed*31.0)-0.5)*0.3*nt;bRough=0.8;
 }else if(code==${ROOF.metal}.0){float rib=0.5+0.5*sin(dot(p,vec2(0.92,0.39))*12.566);col*=0.9+0.14*rib*(1.0-smoothstep(25.0,160.0,cdist));bRough=0.42;bMetal=0.5;bRefl=1.0;}
 else if(nk>0.0){int l=code==${ROOF.gravel}.0?${LAYER.gravel}:code==${ROOF.paved}.0?${LAYER.paving}:${LAYER.concrete};
  vec2 tuv=p/(code==${ROOF.gravel}.0?2.6:3.4);col*=mix(vec3(1.0),texC(l,tuv),0.75*nk);vec3 tn=texN(l,tuv);bN=normalize(bN+vec3(tn.x,0.0,tn.y)*0.9*nk);bRough=clamp(0.92*tn.z,0.4,1.0);}
}else{
 float look=mod(code,16.0),shop=step(16.0,mod(code,32.0)),flood=step(32.0,mod(code,64.0)),crown=step(64.0,mod(code,128.0));
 float u=vFac.x,L=vFac.y,H=vFac.z,y=vY,y0=vGeo.x,fh=max(vGeo.y,2.0),par=vGeo.w;int gt=int(vGeo.z+0.5);
 float pl=y0<0.5?0.45:0.0,top=H-par,h1=fract(seed*7.13+0.31),h2=fract(seed*13.71+0.73),h3=fract(seed*29.37+0.17);
 float aaU=fwidth(u),aaY=fwidth(y),px=max(aaU,aaY);
 vec3 T=vec3(-vNrm.z,0.0,vNrm.x);vec3 d=vec3(dot(vd,T),vd.y,-dot(vd,vNrm));bool front=d.z>0.02;
 if(dot(uSunDir,vNrm)*d.z<0.0)gSun=0.0;      // a wall that faces away from the sun gets none of it, nor do the sides of its windows
 // ---- the bare wall: scanned plaster, stone or concrete, a little desert dust
 float nearT=1.0-smoothstep(60.0,260.0,cdist);
 int wl=look<1.5?${LAYER.plaster}:look==7.0?${LAYER.concrete}:look==5.0||look==9.0?${LAYER.stone}:${LAYER.concrete};
 float isMetal=look==8.0||look==10.0?1.0:0.0;bRough=0.88;
 if(nearT>0.0&&isMetal<0.5&&look!=2.0&&look!=6.0){vec2 tuv=vec2(u+seed*17.0,y)/(look==5.0||look==9.0?4.0:2.7);col*=mix(vec3(1.0),texC(wl,tuv),0.7*nearT);vec3 tn=texN(wl,tuv);bN=normalize(bN+(T*tn.x+vec3(0.0,1.0,0.0)*tn.y)*0.8*nearT);bRough=clamp(0.88*tn.z,0.3,1.0);}
 col*=0.93+0.10*vn(vec2(u*0.35+seed*53.0,y*0.35));
 col*=1.0-0.09*vn(vec2(u*2.4+seed*17.0,y*0.10))*smoothstep(0.42,0.75,vn(vec2(u*0.31+seed*5.0,3.7)));
 col=mix(col,vec3(0.40,0.33,0.24)*dot(col,vec3(0.5)),(1.0-smoothstep(0.0,2.2,y))*0.35);
 float inFl=step(y0+pl,y)*step(y,top);
 float bw=look<0.5?mix(3.2,4.2,h1):look<1.5?mix(3.6,4.6,h1):look<2.5?1.5:look<3.5?mix(1.7,3.2,h1):look<4.5?1.8:look<5.5?mix(3.4,5.0,h1):look<6.5?1.35:look<7.5?6.5:4.5;
 float nb=max(floor(L/bw+0.5),look>1.5&&look<6.5?1.0:0.0);
 if(look==8.0||look==10.0){float r=look==8.0?0.5+0.5*sin(u*20.9):step(0.35,fract(y/0.45));float k=1.0-smoothstep(0.12,0.4,look==8.0?aaU:aaY);col*=1.0-0.30*k*(1.0-r)-0.10*(1.0-k);bRough=0.45;bMetal=0.55;bRefl=0.8;}
 else if(look==9.0){                       // stone wall with tall pointed windows
  float c4=L/max(floor(L/4.4+0.5),1.0),x=(fract(u/c4)-0.5)*c4,yy=(y-1.6)/max(top-3.4,2.0);float w=0.62*sqrt(clamp(1.0-pow(max(yy-0.62,0.0)/0.38,1.6),0.0,1.0));
  float win=step(0.0,yy)*step(yy,1.0)*(1.0-smoothstep(w-aaU,w+aaU,abs(x)))*step(3.0,L);float lat=max(rep(x/0.28+y/0.28,0.22,px/0.28),rep(x/0.28-y/0.28,0.22,px/0.28));
  col=mix(col,mix(vec3(0.03,0.04,0.05),base*0.8,lat),win);bEmis+=vec3(1.0,0.74,0.42)*win*(1.0-lat)*uLamp*1.3;
 }
 else if(nb>0.5&&inFl>0.5&&look<7.5&&(L>2.3||look>1.5)){
  float cell=L/nb,bi=min(floor(u/cell),nb-1.0),fi=floor((y-y0-pl)/fh),gnd=(y0<0.5&&fi<0.5)?1.0:0.0;
  vec2 q=vec2(u-bi*cell,y-y0-pl-fi*fh),aa=vec2(aaU,aaY)*0.7+0.004;
  float det=1.0-smoothstep(0.35,1.1,px/min(cell,fh)*1.9);                   // 1 single windows can be told apart .. 0 only their average
  if(det<=0.0&&look!=6.0){                   // from far away only the average of wall, glass and lamplight can be seen: the sum of all that follows, without working out the windows
   float cover=1.0,span=0.0,office=0.0,rail=0.0,isShop=gnd>0.5&&shop>0.5&&look!=7.0?1.0:0.0,A=1.0/(cell*fh);
   if(isShop>0.5)cover=(cell-0.36)/cell*0.76;
   else if(look<0.5)cover=3.16*A;
   else if(look<1.5){cover=0.58*(cell-0.32)*(fh-0.32)*A+1.29*A;rail=0.174;}
   else if(look<2.5){cover=1.0-0.08/cell;span=0.95;office=1.0;}
   else if(look<3.5){cover=1.0-2.0*mix(0.16,0.42,h2)/cell;span=0.75;office=step(0.4,h2);}
   else if(look<4.5){cover=1.0-1.55/fh;office=1.0;}
   else if(look<5.5)cover=(cell-0.84)*(fh-0.63)*A;
   else cover=(cell-0.70)*(fh-0.35)*A;
   float r2=h21(vec2(bi+seed*11.0+L*1.9,fi+seed*37.0+19.7)),spd=span>0.0&&isShop<0.5?mix(1.0-smoothstep(span-aa.y,span+aa.y,q.y),span/fh,smoothstep(0.30,0.70,aaY/fh)):0.0,wk=clamp(cover,0.0,1.0)*(front?1.0:0.0),bare=look==7.0?1.0:0.0;
   float lit=(isShop>0.5?0.9:office>0.5?(h21(vec2(fi+3.0,seed*91.0))<0.22?0.85:0.24):bare>0.5?0.05:0.44)*(1.0-0.3*span/fh)*uLamp;
   vec3 lc=isShop>0.5?vec3(0.95,0.92,0.86):lampCol(r2),inner=vec3(0.34,0.31,0.28)*(isShop>0.5?vec3(0.85):uGT[gt])*((uHor+uSunCol*0.03)*0.143*(1.0-uNight)+lc*lit*(isShop>0.5?1.6:1.15))*(1.0-spd);
   col=mix(col,mix(vec3(0.02,0.026,0.032),uGT[gt]*0.16,spd),wk);bEmis+=inner*wk;
   bRefl=wk*(1.0-bare);bF0=uGR[gt].rgb*(isShop>0.5||look==5.0&&gt==0?0.07:uGR[gt].a);bRough=mix(bRough,0.09,bRefl);
   if(rail>0.0&&isShop<0.5){if(h2<0.62){col=mix(col,col*uGT[1]*1.4+0.02,rail*0.55);bF0=mix(bF0,vec3(0.10,0.12,0.13),rail);bEmis*=1.0-rail*0.35;}else{col=mix(col,base*0.95,rail);bRefl*=1.0-rail;bEmis*=1.0-rail;}}
  }else{
  float r1=h21(vec2(bi+seed*61.0+L*3.7,fi+seed*17.0)),r2=h21(vec2(bi+seed*11.0+L*1.9,fi+seed*37.0+19.7)),rc=h21(vec2(bi+L*1.3,seed*31.0)),rf=h21(vec2(fi+3.0,seed*91.0));
  // ---- the opening in this bay: corners, depth of the recess, height of the balustrade
  vec2 lo=vec2(cell*0.5-0.75,0.95),hi=vec2(cell*0.5+0.75,2.35);float dp=0.20,rail=0.0,isShop=0.0,door=0.0,span=0.0;vec3 mull=base*0.55;float office=0.0;
  if(look<0.5){if(rc<0.3){lo.x=cell*0.5-1.25;hi.x=cell*0.5+1.25;lo.y=0.25;hi.y=2.5;}if(gnd>0.5&&rc>0.8){door=1.0;lo.x=cell*0.5-0.6;hi.x=cell*0.5+0.6;lo.y=0.0;}}
  else if(look<1.5){if(rc<0.58){lo=vec2(0.16,0.0);hi=vec2(cell-0.16,fh-0.32);dp=1.45;rail=1.05;}else{lo=vec2(cell*0.5-0.85,0.75);hi=vec2(cell*0.5+0.85,2.55);}}
  else if(look<2.5){lo=vec2(0.04,0.0);hi=vec2(cell-0.04,fh);dp=0.05;span=0.95;office=1.0;mull=vec3(0.30,0.31,0.33);}
  else if(look<3.5){float w=mix(0.16,0.42,h2);lo=vec2(w,0.0);hi=vec2(cell-w,fh);dp=mix(0.35,0.8,h3);span=0.75;office=step(0.4,h2);}
  else if(look<4.5){lo=vec2(0.0,1.0);hi=vec2(cell,fh-0.55);dp=0.22;office=1.0;mull=vec3(0.24,0.25,0.27);}
  else if(look<5.5){lo=vec2(0.42,0.38);hi=vec2(cell-0.42,fh-0.25);dp=0.55;office=0.0;}
  else if(look<6.5){lo=vec2(0.13,0.0);hi=vec2(cell-0.13,fh);dp=0.24;span=1.05;office=0.0;}
  else{lo=vec2(0.35,0.0);hi=vec2(cell-0.35,fh-0.35);dp=6.0;}
  if(gnd>0.5&&shop>0.5&&look!=7.0){isShop=1.0;door=0.0;rail=0.0;span=0.0;lo=vec2(0.18,0.0);hi=vec2(cell-0.18,fh*0.76);dp=0.35;}
  hi=min(hi,vec2(cell,fh));
  vec2 inA=vec2(0.0);float win=box2(q,lo,hi,aa);float cover=(hi.x-lo.x)*(hi.y-lo.y)/(cell*fh);
  // ---- follow the line of sight into the recess
  vec2 g=q;float reveal=0.0;vec3 h=vec3(q,0.0);
${RICH ? `  float deep=(1.0-smoothstep(260.0,520.0,cdist))*(front?1.0:0.0)*(1.0-uLite);
  if(win>0.0&&deep>0.0){
   float D=dp*deep;vec2 k=d.xy/max(d.z,0.08);g=q+k*D;vec2 tl=(mix(lo,hi,step(vec2(0.0),k))-q)/(k+vec2(1e-5));tl=max(tl,vec2(0.0));float tm=min(tl.x,tl.y);
   if(tm<D){reveal=1.0;h=vec3(q+k*tm,tm);bN=tl.x<tl.y?T*(-sign(k.x)):vec3(0.0,-sign(k.y),0.0);}else h=vec3(g,D);
   vec3 sl=vec3(dot(uSunDir,T),uSunDir.y,dot(uSunDir,vNrm));if(sl.z>0.01){vec2 e=h.xy+sl.xy/sl.z*h.z;float s=0.012+h.z*0.02;gSun*=mix(1.0,box2(e,lo,hi,vec2(s)),win*step(0.0,h.z));}
  }` : ''}
  g=clamp(g,lo,hi);
  // ---- glass, or what else fills the opening
  vec3 gl=vec3(0.02,0.026,0.032);float glassK=1.0,lit=0.0;vec3 lc=lampCol(r2),inner=vec3(0.0);
  float rw=look>1.5&&look<4.5||look==6.0?3.0:1.0,ri=floor(bi/rw),rid=h21(vec2(ri+seed*41.0+L*2.3,fi+seed*71.0));
  float spd=span>0.0?1.0-smoothstep(span-aa.y,span+aa.y,g.y):0.0;if(isShop>0.5)spd=0.0;
  float frac_=isShop>0.5?0.9:office>0.5?(rf<0.22?0.85:0.24):look==7.0?0.05:0.44;
  lit=mix(frac_,step(rid,frac_),det)*uLamp*(1.0-door)*(1.0-spd*det)*(1.0-0.3*span/fh*(1.0-det));
  if(look==7.0){glassK=0.0;}
  vec3 through=uGT[gt];
  if(isShop>0.5){through=vec3(0.85);lc=r2<0.6?vec3(1.0,0.90,0.76):vec3(0.88,0.95,1.0);}
  float dayIn=0.0;vec3 roomC=vec3(0.34,0.31,0.28);float rz=2.0;
${RICH ? `  if(win>0.0&&reveal<0.5&&front&&det>0.05&&cdist<420.0&&door<0.5&&uLite<0.5){
   float wr=cell*rw;vec3 s=vec3(wr,fh-0.25,look==7.0?9.0:isShop>0.5?7.0:4.2+2.6*fract(rid*17.0));
   vec2 at=vec2(g.x+(bi-ri*rw)*cell,min(g.y,fh-0.26));vec4 rm=isShop>0.5?store(at,d,s,rid,px):room(at,d,s,look==7.0?0.4:rid,office);roomC=rm.rgb;rz=rm.a;if(look==7.0)roomC=vec3(0.30,0.29,0.27);
  }` : ''}
  float fall=1.0/(1.0+0.10*rz*rz);
  inner=roomC*through*((uHor+uSunCol*0.03)*0.20*fall*(1.0-uNight)+lc*lit*(isShop>0.5?1.6:1.15));
  // curtains and blinds just behind the pane
  if(isShop<0.5&&door<0.5&&look!=7.0){float cur=r2<0.42?step(g.x,lo.x+(hi.x-lo.x)*(0.18+0.5*r1))*step(office,0.5):0.0;cur=max(cur,step(0.62,r2)*step(hi.y-(hi.y-max(lo.y,span))*(r1*0.9),g.y)*0.9);cur*=det;
   vec3 cc=mix(vec3(0.62,0.58,0.50),vec3(0.50,0.52,0.54),step(0.5,r1));gl=mix(gl,cc*through*0.55,cur*0.9);inner=mix(inner,cc*through*lc*lit*0.75,cur);}
  if(door>0.5){gl=mix(vec3(0.16,0.09,0.05),vec3(0.05,0.07,0.09),step(0.5,r1))*(0.8+0.2*step(0.5,fract(g.x*1.7)));glassK=0.0;}
  // window frames and mullions
  if(look!=7.0){float bar=0.0;vec2 gs=g-lo,sz=hi-lo;float e=min(min(gs.x,sz.x-gs.x),min(gs.y,sz.y-gs.y));
   if(look<1.5||look==5.0||isShop>0.5){bar=1.0-smoothstep(0.05-aa.x,0.05+aa.x,min(e,min(abs(fract(gs.x/sz.x*(sz.x>2.4?3.0:2.0))-0.0)*sz.x*0.4,9.0)));}
   else bar=max(1.0-smoothstep(0.035-aa.x,0.035+aa.x,min(gs.x,sz.x-gs.x)),1.0-smoothstep(0.03-aa.y,0.03+aa.y,abs(g.y-span)));
   bar*=det;gl=mix(gl,mull,bar);glassK*=1.0-bar;inner*=1.0-bar;}
  // opaque glass in front of the floor slabs
  vec3 spc=look==6.0?vec3(0.34,0.36,0.39):uGT[gt]*0.16;gl=mix(gl,spc,spd*(look==6.0?0.85:1.0));inner*=1.0-spd;
  float wk=mix(cover,win,det)*(front?1.0:0.0)*(1.0-reveal);
  vec3 wallc=col;col=mix(col,gl,wk);
  if(reveal>0.5)col=mix(wallc*mix(1.0,0.82,smoothstep(0.0,1.5,h.z)),wallc,1.0-win);
  bEmis+=inner*wk;
  bRefl=wk*glassK;bF0=uGR[gt].rgb*(isShop>0.5||look==5.0&&gt==0?0.07:uGR[gt].a);bRough=mix(bRough,0.09,bRefl);
  if(reveal>0.5)bEmis+=wallc*lc*lit*0.10*win*(rail>0.5?1.0:0.3);
  // panes are never quite flat: each leans a little and bulges a little
  float wob=bRefl*det*(1.0-smoothstep(300.0,1600.0,cdist));if(wob>0.0){vec2 pn=vec2(r1,r2)-0.5,bu=(g-0.5*(lo+hi))/max(hi-lo,vec2(0.1));bN=normalize(mix(bN,vNrm,bRefl));bGl=normalize(vNrm+(T*(pn.x*0.022+bu.x*0.010+(vn(g*1.3+r1*50.0)-0.5)*0.012)+vec3(0.0,1.0,0.0)*(pn.y*0.016+bu.y*0.008))*wob);}else bGl=normalize(vNrm);
  // ---- in front of the opening
  if(rail>0.0){float rk=box2(q,vec2(lo.x,0.0),vec2(hi.x,rail),aa)*det+(1.0-det)*0.30*step(0.5,cover);
   if(h2<0.62){col=mix(col,col*uGT[1]*1.4+0.02,rk*0.55);bRefl=max(bRefl,rk*0.8);bF0=mix(bF0,vec3(0.10,0.12,0.13),rk);bGl=normalize(mix(bGl,vNrm,rk));bEmis*=1.0-rk*0.35;float hr=box2(q,vec2(lo.x,rail-0.05),vec2(hi.x,rail+0.02),aa)*det;col=mix(col,vec3(0.45),hr);}
   else{col=mix(col,base*0.95,rk);bRefl*=1.0-rk;bEmis*=1.0-rk;bN=normalize(mix(bN,vNrm,rk));gSun=mix(gSun,1.0,rk);}
   col*=1.0-0.12*band(q.y,-0.01,0.10,aa.y)*det;}
  if(look<0.5&&door<0.5){float fr=box2(q,lo-0.12,hi+0.12,aa)-box2(q,lo,hi,aa);col=mix(col,min(base*1.25,vec3(0.85)),clamp(fr,0.0,1.0)*det*0.8);}
  if(look==7.0){float r=step(0.985,h21(floor(vec2(u*1.2,y*0.6))+seed*9.0));bRefl=0.0;col=mix(col,vec3(0.32,0.12,0.02),r*(1.0-win)*0.6);}
  if(look==3.0||look==6.0){              // the edges of fins and piers catch the light
   float e=look==6.0?0.13:lo.x,fin=(1.0-smoothstep(0.0,aaU+0.02,min(abs(q.x-e),abs(cell-q.x-e))))*det*(1.0-win);col*=1.0-0.25*fin;}
  if(look==6.0){                          // the Burj Khalifa: polished steel fins, dark bands where the machines are
   float st=1.0-win;st=mix(0.30,st,det);bMetal=max(0.0,0.9*st);bRough=mix(bRough,0.30,st);bRefl=max(bRefl,st);bF0=mix(bF0,vec3(0.60,0.62,0.65),st);col=mix(col,vec3(0.50,0.52,0.55),st);
   float mb=0.0;for(int i=0;i<8;i++){float m=float(i)<6.5?72.0+84.0*float(i):636.0;mb=max(mb,band(y,m,m+7.0,0.3+aaY));}col*=1.0-0.62*mb;bF0*=1.0-0.62*mb;bEmis*=1.0-mb;
   // after dark: soft white light from below on every setback, sparkling lamps, and a slow wave of colour running up
   float sp=step(0.988,h21(vec2(bi+L*7.0,fi)+floor(uTime*2.5+h21(vec2(fi,bi))*7.0)*vec2(3.1,7.7)))*det,wv=pow(max(0.0,sin(y*0.012-uTime*0.35)),8.0);
   float dy=max(y-y0,0.0),up=0.055+0.85*exp(-dy/7.0)+0.34*exp(-dy/34.0);
   bEmis+=uLamp*(vec3(1.0,0.93,0.80)*up*(0.45+0.55*st)+vec3(0.35,0.62,1.0)*wv*0.20*(0.4+0.6*st)+vec3(1.0,0.97,0.9)*sp*3.0);
  }
  // signboard over a shopfront
  if(isShop>0.5){vec2 c=vec2(q.x/cell,q.y/fh);float sb=box2(c,vec2(0.05,0.79),vec2(0.95,0.97),aa/vec2(cell,fh))*det,sr=h21(vec2(floor(bi*0.5)+seed*71.0,L));vec3 sc=signCol(sr);
   float tx=step(0.46,vn(vec2(q.x*3.4+bi*3.0,0.5)))*box2(c,vec2(0.14,0.84),vec2(0.86,0.92),aa/vec2(cell,fh));vec3 ink=sr>0.7&&sr<0.85?vec3(0.05,0.05,0.06):vec3(0.95,0.92,0.85);
   sc=mix(sc,ink,tx);col=mix(col,sc,sb);bEmis=mix(bEmis,sc*uLamp*(tx*2.2+0.35),sb);bRefl*=1.0-sb;}
  }
 }
 // ---- the top edge: capping stone, and on some towers a line of light
 float cap=band(y,H-0.28,H,aaY+0.01);col=mix(col,base*1.05,cap*0.6);
 if(crown>0.5){float k=band(y,top-1.6,H-0.4,aaY+0.05);vec3 cl=h1<0.45?vec3(1.0,0.82,0.58):h1<0.75?vec3(0.75,0.88,1.0):h1<0.88?vec3(0.25,0.55,1.0):vec3(1.0,0.45,0.75);bEmis+=cl*k*uLamp*2.6;}
 if(flood>0.5)bEmis+=col*vec3(1.0,0.80,0.54)*uLamp*0.55*smoothstep(46.0,2.0,vWPos.y);
}
float hot=clamp(vHot,0.0,2.0);
if(hot>0.01){float pk=0.5+0.5*sin(uTime*2.6),hk=min(hot,1.0);col=mix(col,uHotCol,hk*0.45+step(1.5,hot)*0.2);bRefl*=1.0-0.6*hk;bEmis=bEmis*(1.0-0.4*hk)+uHotCol*hk*(0.05+0.05*uLamp+step(1.5,hot)*(0.05+0.05*uLamp)*pk);}
diffuseColor.rgb=col;`;
export const FRAG_ROUGH = 'roughnessFactor=bRough;metalnessFactor=0.0;diffuseColor.rgb*=1.0-0.7*bMetal;';
export const FRAG_NORM = 'gN=bN*(vNrm.y<0.5&&dot(vNrm,vWPos-cameraPosition)>0.0?-1.0:1.0);';
export const FRAG_EMIS = 'totalEmissiveRadiance+=bEmis;';
// (seen from above, a pane would mirror the ground: it is shown the sky low over the horizon instead, as the eye expects of glass)
export const FRAG_LIT = `if(bRefl>0.004){vec3 nn=bGl*(dot(vNrm,vd)>0.0?-1.0:1.0),rv=reflect(vd,nn);rv.y=rv.y<0.0?-rv.y*0.4:rv.y;float fc=pow(1.0-max(dot(-vd,nn),0.0),5.0);
 vec3 F=bF0+(max(vec3(1.0-bRough),bF0)-bF0)*fc;outgoingLight=outgoingLight*(1.0-bRefl*F)+envSample(rv,bRough,vWPos)*F*bRefl;
 // a low sun flashes in the few glass fronts that face just the right way; no pane hangs exactly like its neighbour, which widens the flash
 float sg=pow(max(dot(rv,uSunDir),0.0),mix(130.0,60.0,smoothstep(0.05,0.45,bRough)));outgoingLight+=uSunCol*F*sg*bRefl*gSun*mix(4.0,1.2,smoothstep(0.05,0.45,bRough))*(1.0-uNight);}`;
