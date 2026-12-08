(() => {
"use strict";
const TAU = Math.PI * 2;
const cv = document.getElementById("gl");
const gl = cv.getContext("webgl", { antialias: false, alpha: false, preserveDrawingBuffer: false, powerPreference: "low-power" });
if (!gl) {
  document.getElementById("clueText").textContent = "Este navegador no ha podido abrir el jardín 3D. Prueba con Chrome actualizado.";
  return;
}
const isMobile = matchMedia("(max-width: 700px)").matches || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const quality = isMobile ? 0.24 : 0.48;
let seed = 20261110;
function rand(){ seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
const rnd = (a,b) => a + rand() * (b-a);
const clamp = (x,a=0,b=1) => Math.max(a,Math.min(b,x));
const smooth = (a,b,x) => { x=clamp((x-a)/(b-a)); return x*x*(3-2*x); };
const mix3 = (a,b,t) => [a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t];
const norm = v => { const l=Math.hypot(v[0],v[1],v[2])||1; return [v[0]/l,v[1]/l,v[2]/l]; };
const cross = (a,b) => [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const LIGHT = norm([-.35,.55,.78]);
const C = {
 crimson:[.82,.07,.27], pink:[.95,.33,.52], pale:[1,.86,.91], deep:[.46,.01,.14],
 nectar:[.90,.82,.22], backPink:[.80,.42,.55], backGreen:[.66,.70,.34],
 wiltY:[.88,.76,.26], wiltP:[.74,.40,.50], leafD:[.10,.26,.08], leafL:[.32,.52,.18]
};

// Cada flor tiene su propio conjunto de partículas: así se descubre de una en una.
let active = null;
function newGroup(kind, center) { return {kind,center,pts:[],hair:[],conn:[],alpha:0,unlocked:false,done:false}; }
function put(arr,p,c,v,seedValue,flag) {
  const target = arr === HAIR ? active.hair : arr === CONN ? active.conn : active.pts;
  target.push(p[0],p[1],p[2],c[0],c[1],c[2],v[0],v[1],v[2],seedValue,flag);
}
const PTS=[], HAIR=[], CONN=[];
function frame(center,axis) {
  const Z=norm(axis); let X=cross([0,1,0],Z);
  if(Math.hypot(...X)<1e-3) X=[1,0,0]; X=norm(X); const Y=cross(Z,X);
  return {
    pt:p=>[center[0]+X[0]*p[0]+Y[0]*p[1]+Z[0]*p[2],center[1]+X[1]*p[0]+Y[1]*p[1]+Z[1]*p[2],center[2]+X[2]*p[0]+Y[2]*p[1]+Z[2]*p[2]],
    dir:p=>[X[0]*p[0]+Y[0]*p[1]+Z[0]*p[2],X[1]*p[0]+Y[1]*p[1]+Z[1]*p[2],X[2]*p[0]+Y[2]*p[1]+Z[2]*p[2]]
  };
}

// Geometría original del lirio: se conserva su superficie, ondulación, pliegues y forma.
function petalSurface(o) {
  const N=140,R=new Float32Array(N+1),Zt=new Float32Array(N+1),PH=new Float32Array(N+1);
  let r=.03*o.L,z=0;
  for(let i=0;i<=N;i++){const u=i/N,ph=o.phi0+o.a1*u+o.a2*u*u*u;R[i]=r;Zt[i]=z;PH[i]=ph;r+=Math.sin(ph)*o.L/N;z+=Math.cos(ph)*o.L/N;}
  const ca=Math.cos(o.az),sa=Math.sin(o.az);
  const width=u=>o.W*Math.pow(Math.sin(Math.PI*Math.pow(clamp(u,0,1),.78)),.72);
  function pos(u,v){
    const uc=clamp(u,0,1),f=uc*N,i=Math.min(N-1,f|0),t=f-i;
    const rr=R[i]+(R[i+1]-R[i])*t,zz=Zt[i]+(Zt[i+1]-Zt[i])*t,ph=PH[i]+(PH[i+1]-PH[i])*t,w=width(uc);
    const nr=-Math.cos(ph),nz=Math.sin(ph),tw=o.tw*uc,ct=Math.cos(tw),st=Math.sin(tw);
    const off=w*(-o.k*v*v+o.ruf*Math.sin(uc*o.fr+o.ph+v*1.3)*v*v*smooth(.15,.6,uc)+o.ruf*.5*Math.sin(uc*o.fr*2.3+o.ph*2-v*2)*Math.abs(v)*v*v*uc-.10*Math.exp(-(v*v)/.02));
    const sv=v*w,sideAmt=sv*ct-off*st,nAmt=sv*st+off*ct,rad=rr+nr*nAmt,zloc=zz+nz*nAmt,tang=sideAmt+o.bend*uc*uc*o.L;
    return [ca*rad-sa*tang,sa*rad+ca*tang,zloc];
  }
  function inner(u){const i=Math.round(clamp(u,0,1)*N),ph=PH[i];return[-Math.cos(ph)*ca,-Math.cos(ph)*sa,Math.sin(ph)];}
  return {pos,width,inner};
}
function addPetal(fr,o,mode,nPts,nHair) {
  const S=petalSurface(o),spots=[];
  if(mode==="lily"||mode==="wilt") for(let i=0;i<(mode==="lily"?110:40);i++) spots.push([.07+.62*Math.pow(rand(),1.25),rnd(-.8,.8),rnd(.004,.011)*o.L]);
  for(let i=0;i<nPts;i++){
    const u=Math.pow(rand(),.85),v=rnd(-1,1),av=Math.abs(v),P=S.pos(u,v),e=.004,Pu=S.pos(u+e,v),Pv=S.pos(u,v+e);
    let nl=norm(cross([Pu[0]-P[0],Pu[1]-P[1],Pu[2]-P[2]],[Pv[0]-P[0],Pv[1]-P[1],Pv[2]-P[2]]));
    const ni=S.inner(u);if(nl[0]*ni[0]+nl[1]*ni[1]+nl[2]*ni[2]<0)nl=nl.map(x=>-x);
    let n=fr.dir(nl),W=fr.pt(P),front=n[2]>0;if(!front)n=n.map(x=>-x);
    let c;
    if(mode==="leaf"){c=mix3(C.leafD,C.leafL,.25+.5*rand()*u);if(av<.06)c=mix3(c,C.leafL,.6);}
    else if(mode==="wilt"){c=mix3(C.wiltY,C.wiltP,smooth(.25,.9,av)*.8+.15*Math.sin(u*9+v*3));c=mix3(c,C.pale,smooth(.86,1,av)*.8);}
    else if(mode==="spider"){
      c=mix3([.72,.012,.12],[1,.16,.29],smooth(.15,.82,u));
      c=mix3(c,[1,.57,.65],smooth(.78,1,av)*.48);
      c=mix3(c,[.98,.38,.16],smooth(.02,.24,u)*.26);
    } else if(front){
      c=mix3(C.crimson,C.pink,smooth(.3,.85,av));
      if(av<.12&&u>.25)c=mix3(c,C.deep,.35*(1-av/.12));
      c=mix3(c,C.pale,Math.max(smooth(.8,1,av),smooth(.86,1,u)*.6));
      const nect=(1-smooth(.12,.5,u))*(1-smooth(.08,.3+.2*(1-u),av));c=mix3(c,C.nectar,nect);
    } else {c=mix3(C.backPink,C.backGreen,(1-smooth(0,.35,av))*.75);c=mix3(c,C.pale,smooth(.8,1,av)*.7);}
    if((mode==="lily"||mode==="wilt")&&(front||mode==="wilt")){const w=S.width(u);for(const sp of spots){const du=(u-sp[0])*o.L,dv=(v-sp[1])*w;if(du*du*.5+dv*dv<sp[2]*sp[2]){c=mix3(c,C.deep,mode==="lily"?.9:.5);break;}}}
    const diff=Math.max(0,n[0]*LIGHT[0]+n[1]*LIGHT[1]+n[2]*LIGHT[2]);
    let sh=(.36+.8*diff)*(.55+.45*smooth(0,.3,u))*(.84+.3*rand());if(rand()<.04)sh*=1.5;
    c=[Math.min(1,c[0]*sh),Math.min(1,c[1]*sh),Math.min(1,c[2]*sh)];
    put(PTS,W,c,[0,0,0],rand(),0);
  }
  for(let i=0;i<nHair;i++){
    const u=.06+.94*Math.pow(rand(),.8),v=rand()<.5?-1:1,P=S.pos(u,v),Q=S.pos(Math.min(1.02,u+.03*rnd(-1,2)),v*1.3);
    let d=norm([Q[0]-P[0],Q[1]-P[1],Q[2]-P[2]]);d=norm([d[0]+rnd(-.45,.45),d[1]+rnd(-.45,.45),d[2]+rnd(-.45,.45)]);
    const len=o.L*rnd(.025,.075)*(rand()<.08?2.2:1)*(mode==="leaf"?.6:1),WP=fr.pt(P),V=fr.dir(d).map(x=>x*len);
    const base=mode==="leaf"?[.45,.6,.3]:mode==="wilt"?[.95,.88,.6]:mode==="spider"?[1,.26,.36]:[.97,.8,.86];
    const tip=mode==="leaf"?[.7,.8,.55]:mode==="spider"?[1,.62,.68]:[1,.95,.96],sd=rand();
    put(HAIR,WP,base,V,sd,0);put(HAIR,WP,tip,V,sd,1);
  }
}
function petalOpts(L,az,inner,droop){return{L:L*rnd(.9,1.06),W:L*(inner?rnd(.2,.235):rnd(.15,.18)),az,phi0:droop?rnd(.05,.25):rnd(.7,.9),a1:droop?rnd(.3,.7):rnd(.9,1.25),a2:droop?rnd(.2,1.2):rnd(1.2,2.3),tw:rnd(-1,1),bend:rnd(-.18,.18),k:rnd(.22,.4),ruf:rnd(.16,.3),fr:rnd(16,26),ph:rnd(0,TAU)};}
function addStamens(fr,L){
  const base=rnd(0,TAU);
  for(let i=0;i<7;i++){
    const pist=i===6,a=pist?rnd(0,TAU):base+i*TAU/6+rnd(-.25,.25),len=L*(pist?.78:rnd(.55,.68)),spread=pist?.12:rnd(.28,.42),ca=Math.cos(a),sa=Math.sin(a);
    const at=t=>{const r=spread*len*t*t,z=len*t*(1-.15*t);return[ca*r,sa*r,z];};
    for(let k=0;k<Math.max(90,Math.round(520*quality));k++){const t=rand(),p=at(t),j=.007*L,c=pist?[.72,.8,.42]:mix3([.80,.86,.36],[.97,.80,.2],t),sh=rnd(.7,1.15);put(PTS,fr.pt([p[0]+rnd(-j,j),p[1]+rnd(-j,j),p[2]+rnd(-j,j)]),c.map(x=>Math.min(1,x*sh)),[0,0,0],rand(),0);}
    const tip=at(1),t0=at(.96),ax=norm(tip.map((x,q)=>x-t0[q])),side=norm(cross(ax,[ca,sa,.3]));
    for(let k=0;k<(pist?50:Math.max(70,Math.round(420*quality)));k++){const s=rnd(-1,1),th=rnd(0,TAU),rr=(pist?.022:.02)*L*Math.sqrt(1-s*s),along=pist?ax:side,o2=cross(along,pist?side:ax),hl=(pist?.02:.075)*L,p=[0,1,2].map(q=>tip[q]+along[q]*s*hl+(o2[q]*Math.cos(th)+(pist?side[q]:ax[q])*Math.sin(th))*rr),c=pist?[.45,.5,.22]:mix3([.55,.2,.05],[.9,.5,.15],rand());put(PTS,fr.pt(p),c,[0,0,0],rand(),0);}
  }
}
function addLily(center,axis,L,opts={}){
  const fr=frame(center,axis),base=rnd(0,TAU),droop=!!opts.wilt,n=opts.n||Math.round(15000*quality);
  for(let k=0;k<2;k++)for(let i=0;i<3;i++){const az=base+i*TAU/3+(k?TAU/6:0)+rnd(-.12,.12);addPetal(fr,petalOpts(L,az,k===1,droop),droop?"wilt":"lily",k? n:Math.floor(n*.8),Math.round((droop?400:700)*quality));}
  if(!droop)addStamens(fr,L);
}
function addLeaf(origin,axis,az,L){
  const fr=frame(origin,axis);addPetal(fr,{L,W:L*.13,az,phi0:rnd(.9,1.3),a1:rnd(.2,.6),a2:rnd(0,.5),tw:rnd(-.5,.5),bend:rnd(-.1,.1),k:.5,ruf:.05,fr:9,ph:rnd(0,TAU)},"leaf",Math.round(6500*quality),Math.round(160*quality));
}
function addStem(a,ctrl,b,rad){
  const count=Math.round(4200*quality);
  for(let i=0;i<count;i++){const t=rand(),m=1-t,th=rnd(0,TAU),c=[0,1,2].map(q=>m*m*a[q]+2*m*t*ctrl[q]+t*t*b[q]),n=[Math.cos(th),0,Math.sin(th)],p=[c[0]+n[0]*rad,c[1],c[2]+n[2]*rad],sh=(.25+.75*Math.max(0,n[0]*LIGHT[0]+Math.abs(n[2])*LIGHT[2]))*rnd(.8,1.15);put(PTS,p,[.22*sh,.42*sh,.13*sh],[0,0,0],rand(),0);}
}
function addSpiderStamens(fr,L){
  // Filamentos largos, arqueados hacia fuera, rematados por anteras rojizas.
  const count=7,base=rnd(0,TAU);
  for(let i=0;i<count;i++){
    const a=base+i*TAU/count+rnd(-.13,.13),len=L*rnd(.78,1.02),ca=Math.cos(a),sa=Math.sin(a);
    const path=t=>[ca*(.08*L+.34*L*t*t),sa*(.08*L+.34*L*t*t),L*(.08+.68*t-.20*t*t)];
    const samples=Math.max(100,Math.round(300*quality));
    for(let k=0;k<samples;k++){
      const t=rand(),p=path(t),j=.006*L,shade=rnd(.82,1.18),col=mix3([.88,.10,.20],[1,.46,.36],t);
      put(PTS,fr.pt([p[0]+rnd(-j,j),p[1]+rnd(-j,j),p[2]+rnd(-j,j)]),col.map(x=>Math.min(1,x*shade)),[0,0,0],rand(),0);
    }
    const tip=path(1),axis=norm([ca*.35,sa*.35,.25]),side=norm(cross(axis,[0,1,0]));
    for(let k=0;k<Math.max(45,Math.round(130*quality));k++){
      const th=rnd(0,TAU),r=L*.025*Math.sqrt(rand()),along=rnd(-.07,.07)*L;
      const p=[tip[0]+axis[0]*along+side[0]*Math.cos(th)*r,tip[1]+axis[1]*along+side[1]*Math.cos(th)*r,tip[2]+Math.sin(th)*r];
      put(PTS,fr.pt(p),mix3([.95,.24,.22],[1,.68,.32],rand()),[0,0,0],rand(),0);
    }
  }
}
function addSpiderLily(center,axis,L){
  const fr=frame(center,axis),base=rnd(0,TAU);
  // Seis tépalos muy estrechos, largos y con extremos curvados hacia atrás.
  for(let i=0;i<6;i++){
    const az=base+i*TAU/6+rnd(-.08,.08);
    const o={L:L*rnd(.92,1.08),W:L*rnd(.045,.065),az,phi0:rnd(.48,.68),a1:rnd(1.05,1.35),a2:rnd(1.45,2.0),tw:rnd(-.7,.7),bend:rnd(-.08,.08),k:rnd(.18,.28),ruf:rnd(.12,.22),fr:rnd(20,27),ph:rnd(0,TAU)};
    addPetal(fr,o,"spider",Math.round(4200*quality),Math.round(300*quality));
  }
  addSpiderStamens(fr,L);
}
function addFlowerStem(center,axis,L,kind){
  const root=[center[0]*.22,-2.38,center[2]-.1],back=[center[0]*.55,center[1]-.65,center[2]-.12];
  addStem(center,back,root,.022);
  const leafAxis=[rnd(-.3,.3),.9,rnd(-.1,.2)];
  addLeaf([center[0]*.45,-1.45,center[2]-.13],leafAxis,rnd(0,TAU),L*.72);
}
const flowers=[];
function makeFlower(kind,center,axis,L){
  active=newGroup(kind,center);
  addFlowerStem(center,axis,L,kind);
  if(kind==="lily")addLily(center,axis,L);
  else addSpiderLily(center,axis,L);
  flowers.push(active);active=null;
}
// Bouquet arrangement: twenty separate flowers, revealed in small groups of four.
const positions=[
  [-.95,1.10,-.25],[-.34,1.52,.12],[.34,1.48,-.18],[.96,1.06,.08],
  [-1.22,.38,.18],[-.62,.68,-.34],[.10,.73,.24],[.72,.52,-.30],[1.22,.28,.14],
  [-.96,-.25,-.28],[-.30,-.05,.22],[.42,-.10,-.25],[.98,-.38,.18],
  [-.72,-.86,.12],[-.12,-.68,-.34],[.55,-.83,.18],
  [-.48,-1.38,-.16],[.28,-1.28,.14],[-1.02,.92,.35],[1.02,.82,-.38]
];
for(let i=0;i<positions.length;i++){
  const p=positions[i],isSpider=i%2===1,axis=norm([p[0]*.22+rnd(-.16,.16),.84+rnd(-.12,.12),.34+rnd(-.16,.16)]);
  makeFlower(isSpider?"spider":"lily",p,axis,isSpider?.70:.78);
}
// Upload per-flower buffers once. Each flower is drawn only after discovery.
function makeBuffer(data){const b=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(data),gl.STATIC_DRAW);return{b,n:data.length/11};}
for(const f of flowers){f.buffers={pts:makeBuffer(f.pts),hair:makeBuffer(f.hair)};delete f.pts;delete f.hair;delete f.conn;}

const VS=`
attribute vec3 aPos,aCol,aVec; attribute vec2 aSF;
uniform mat3 uR; uniform float uT,uF,uAsp,uPs,uAlpha,uBias,uHair;
varying vec4 vC;
vec3 flow(vec3 p,float t){return vec3(sin(p.y*1.9+t*.55)+.6*sin(p.z*3.1+p.x*1.3+t*.37),sin(p.x*2.2+t*.47+1.7)+.6*sin(p.z*2.7-t*.41+p.y*.9),sin(p.x*2.9+p.y*1.1+t*.43)+.6*sin(p.y*2.5-t*.52));}
void main(){
 float s=aSF.x,tip=aSF.y;vec3 p=aPos;
 p+=.045*flow(p,uT);p+=.012*flow(p*3.7+4.,uT*1.9);
 p+=.0035*vec3(sin(uT*2.3+s*90.),cos(uT*2.9+s*70.),sin(uT*1.7+s*50.));
 vec3 hv=aVec*uHair*(.7+.5*sin(uT*1.4+s*40.));
 hv+=length(aVec)*.4*vec3(sin(uT*2.1+s*61.),cos(uT*1.7+s*47.),sin(uT*1.3+s*29.));p+=tip*hv;
 vec3 q=uR*p;float w=6.-q.z;
 gl_Position=vec4(q.x*uF/uAsp,(q.y+.22)*uF,(-q.z*.15-uBias)*w,w);
 gl_PointSize=uPs*6./w;vC=vec4(aCol,uAlpha*(1.-.45*tip));
}`;
const FS=`precision mediump float;varying vec4 vC;void main(){gl_FragColor=vC;}`;
function shader(type,src){const s=gl.createShader(type);gl.shaderSource(s,src);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(s));return s;}
const prog=gl.createProgram();gl.attachShader(prog,shader(gl.VERTEX_SHADER,VS));gl.attachShader(prog,shader(gl.FRAGMENT_SHADER,FS));gl.linkProgram(prog);
if(!gl.getProgramParameter(prog,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(prog));
gl.useProgram(prog);
const loc={};for(const n of ["aPos","aCol","aVec","aSF"])loc[n]=gl.getAttribLocation(prog,n);
const U={};for(const n of ["uR","uT","uF","uAsp","uPs","uAlpha","uBias","uHair"])U[n]=gl.getUniformLocation(prog,n);
function bind(o){gl.bindBuffer(gl.ARRAY_BUFFER,o.b);const S=44;gl.enableVertexAttribArray(loc.aPos);gl.vertexAttribPointer(loc.aPos,3,gl.FLOAT,false,S,0);gl.enableVertexAttribArray(loc.aCol);gl.vertexAttribPointer(loc.aCol,3,gl.FLOAT,false,S,12);gl.enableVertexAttribArray(loc.aVec);gl.vertexAttribPointer(loc.aVec,3,gl.FLOAT,false,S,24);gl.enableVertexAttribArray(loc.aSF);gl.vertexAttribPointer(loc.aSF,2,gl.FLOAT,false,S,36);}

let W=innerWidth,H=innerHeight,DPR=1,raf=0,last=performance.now(),t=0,paused=false;
function resize(){
  W=innerWidth;H=innerHeight;
  const maxDpr=isMobile?1.25:1.6;DPR=Math.min(devicePixelRatio||1,maxDpr);
  cv.width=Math.max(1,Math.floor(W*DPR));cv.height=Math.max(1,Math.floor(H*DPR));
  gl.viewport(0,0,cv.width,cv.height);
}
addEventListener("resize",resize,{passive:true});resize();
const pointer={x:0,y:0,tx:0,ty:0};
cv.addEventListener("pointermove",e=>{pointer.tx=e.clientX/W*2-1;pointer.ty=e.clientY/H*2-1;},{passive:true});
cv.addEventListener("pointerdown",e=>{if(document.getElementById("explore").classList.contains("is-hidden"))return;discoverByTouch();},{passive:true});
document.addEventListener("visibilitychange",()=>{last=performance.now();});
function drawBuffer(b,alpha,bias,hair){
  if(!b||!b.n)return;gl.uniform1f(U.uAlpha,alpha);gl.uniform1f(U.uBias,bias);gl.uniform1f(U.uHair,hair?1:0);bind(b);gl.drawArrays(hair?gl.LINES:gl.POINTS,0,b.n);
}
function frameLoop(now){
  raf=requestAnimationFrame(frameLoop);
  const dt=Math.min(.05,(now-last)/1000);last=now;
  if(!paused&&!document.hidden&&!reducedMotion)t+=dt;
  pointer.x+=(pointer.tx-pointer.x)*.045;pointer.y+=(pointer.ty-pointer.y)*.045;
  const ay=Math.sin(t*.23)*.10+pointer.x*.28,ax=Math.sin(t*.17+1)*.04+pointer.y*.16;
  const cy=Math.cos(ay),sy=Math.sin(ay),cx=Math.cos(ax),sx=Math.sin(ax);
  const R=[cy,sx*sy,-cx*sy,0,cx,sx,sy,-sx*cy,cx*cy],asp=cv.width/cv.height;
  gl.clearColor(0,0,0,1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
  gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);gl.uniformMatrix3fv(U.uR,false,R);
  gl.uniform1f(U.uT,t);gl.uniform1f(U.uAsp,asp);
  gl.uniform1f(U.uF,Math.min(3,3*asp/1.8));
  gl.uniform1f(U.uPs,Math.max(1.25,Math.min(cv.height,cv.width*1.2)/900*2.5));
  gl.disable(gl.BLEND);gl.depthMask(true);
  for(const f of flowers){
    if(f.alpha<=0)continue;
    drawBuffer(f.buffers.pts,f.alpha,0,false);
    gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);gl.depthMask(false);
    drawBuffer(f.buffers.hair,f.alpha*.7,.004,true);
    gl.disable(gl.BLEND);gl.depthMask(true);
  }
  for(const f of flowers)if(f.unlocked&&f.alpha<1)f.alpha=Math.min(1,f.alpha+dt*1.45);
}
requestAnimationFrame(frameLoop);

// Discovery and clue flow.
const secrets=[
  "Hay personas que hacen que los días normales se vuelvan un poquito más bonitos.",
  "Tu forma de cuidar a los demás dice muchísimo de la clase de persona que eres.",
  "Ojalá pudieras verte alguna vez con el cariño con el que te vemos quienes te queremos.",
  "No hacen falta grandes gestos: tu manera de ser ya deja huella.",
  "Este jardín crece con una idea sencilla: qué suerte es tenerte cerca."
];
const hotspots=[...document.querySelectorAll(".hotspot")];
const found=new Set();let discovered=0,toastTimer=0;
const clueText=document.getElementById("clueText"),progress=document.getElementById("progress"),bar=document.getElementById("progressBar");
const finish=document.getElementById("finish"),touchNote=document.getElementById("touchNote");
function showToast(message){
  const el=document.getElementById("toast");el.textContent=message;el.classList.add("show");
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove("show"),3600);
}
function revealFlowers(count){
  const locked=flowers.filter(f=>!f.unlocked);
  locked.slice(0,count).forEach((f,i)=>setTimeout(()=>{f.unlocked=true;},i*260));
}
function updateProgress(){
  progress.textContent=found.size+" / 5 SECRETOS";
  bar.style.width=(found.size/5*100)+"%";
  if(found.size===5){clueText.textContent="Has encontrado todos los pequeños secretos. Mira lo que ha crecido para ti.";finish.classList.remove("is-hidden");}
}
function findSecret(index){
  if(found.has(index))return;
  found.add(index);hotspots[index].classList.add("found");
  clueText.style.opacity="0";
  setTimeout(()=>{clueText.textContent=secrets[index];clueText.style.opacity="1";},220);
  revealFlowers(4);updateProgress();showToast(secrets[index]);
}
hotspots.forEach((b,i)=>b.addEventListener("click",()=>findSecret(i)));
function discoverByTouch(){
  const next=hotspots.findIndex((_,i)=>!found.has(i));
  if(next>=0)findSecret(next);
  else showToast("Ya has descubierto todas las flores. Puedes girar el ramo y contemplarlo.");
}
document.getElementById("begin").addEventListener("click",()=>{
  document.getElementById("intro").classList.add("is-hidden");
  document.getElementById("explore").classList.remove("is-hidden");
  document.getElementById("hotspots").classList.remove("is-hidden");
  touchNote.classList.add("visible");
  revealFlowers(1);
  showToast("Busca los pequeños destellos: cada uno guarda una sorpresa.");
});
document.getElementById("finish").addEventListener("click",()=>{
  document.getElementById("explore").classList.add("is-hidden");
  document.getElementById("hotspots").classList.add("is-hidden");
  document.getElementById("final").classList.remove("is-hidden");
  touchNote.textContent="Tu ramo está completo · Puedes moverlo para contemplarlo";
});
document.getElementById("keep").addEventListener("click",()=>{
  document.getElementById("final").classList.add("is-hidden");
  touchNote.classList.add("visible");
  touchNote.textContent="Tu ramo eterno · Mueve el dedo o el ratón para contemplarlo";
  paused=false;
});
document.addEventListener("keydown",e=>{if(e.code==="Space"){paused=!paused;e.preventDefault();}});
})();
