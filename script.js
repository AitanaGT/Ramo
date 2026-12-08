(() => {
'use strict';

const TAU = Math.PI * 2;
const cv = document.getElementById('gl');
const gl = cv.getContext('webgl', {
  antialias: true, alpha: false, preserveDrawingBuffer: false,
  powerPreference: 'high-performance'
});
if (!gl) {
  document.getElementById('clueText').textContent =
    'Este navegador no permite mostrar el jardín en 3D. Prueba a abrirlo en Chrome o Safari actualizado.';
  document.getElementById('explore').classList.remove('is-hidden');
  document.getElementById('intro').classList.add('is-hidden');
  return;
}

let seed = 20261208;
function rand() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
const rnd = (a,b) => a + rand() * (b-a);
const clamp = (x,a=0,b=1) => Math.max(a,Math.min(b,x));
const smooth = (a,b,x) => { x=clamp((x-a)/(b-a)); return x*x*(3-2*x); };
const mix3 = (a,b,t) => [a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t];
const norm = v => { const l=Math.hypot(...v)||1; return v.map(x=>x/l); };
const cross = (a,b) => [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const LIGHT = norm([-.35,.55,.78]);

// Cada punto conserva posición, color, vector de movimiento, semilla y umbral de aparición.
const PTS = [], HAIR = [], CONN = [];
const C = {
  crimson:[.82,.07,.27], pink:[.95,.33,.52], pale:[1,.86,.91],
  deep:[.46,.01,.14], nectar:[.90,.82,.22], backPink:[.80,.42,.55],
  backGreen:[.66,.70,.34], leafD:[.10,.26,.08], leafL:[.32,.52,.18]
};

function put(arr,p,c,v,threshold,flag) {
  arr.push(p[0],p[1],p[2],c[0],c[1],c[2],v[0],v[1],v[2],threshold,flag);
}

function frame(center,axis) {
  const Z=norm(axis);
  let X=cross([0,1,0],Z);
  if(Math.hypot(...X)<1e-3) X=[1,0,0];
  X=norm(X); const Y=cross(Z,X);
  return {
    pt:p=>[center[0]+X[0]*p[0]+Y[0]*p[1]+Z[0]*p[2],
           center[1]+X[1]*p[0]+Y[1]*p[1]+Z[1]*p[2],
           center[2]+X[2]*p[0]+Y[2]*p[1]+Z[2]*p[2]],
    dir:p=>[X[0]*p[0]+Y[0]*p[1]+Z[0]*p[2],
            X[1]*p[0]+Y[1]*p[1]+Z[1]*p[2],
            X[2]*p[0]+Y[2]*p[1]+Z[2]*p[2]]
  };
}

function petalSurface(o) {
  const N=100, R=new Float32Array(N+1), Zt=new Float32Array(N+1), PH=new Float32Array(N+1);
  let r=.03*o.L,z=0;
  for(let i=0;i<=N;i++){
    const u=i/N, ph=o.phi0+o.a1*u+o.a2*u*u*u;
    R[i]=r; Zt[i]=z; PH[i]=ph;
    r+=Math.sin(ph)*o.L/N; z+=Math.cos(ph)*o.L/N;
  }
  const ca=Math.cos(o.az),sa=Math.sin(o.az);
  const width=u=>o.W*Math.pow(Math.sin(Math.PI*Math.pow(clamp(u),.78)),.72);
  function pos(u,v){
    const uc=clamp(u), f=uc*N, i=Math.min(N-1,f|0), t=f-i;
    const rr=R[i]+(R[i+1]-R[i])*t, zz=Zt[i]+(Zt[i+1]-Zt[i])*t;
    const ph=PH[i]+(PH[i+1]-PH[i])*t, w=width(uc);
    const nr=-Math.cos(ph), nz=Math.sin(ph), tw=o.tw*uc, ct=Math.cos(tw), st=Math.sin(tw);
    const off=w*(-o.k*v*v + o.ruf*Math.sin(uc*o.fr+o.ph+v*1.3)*v*v*smooth(.15,.6,uc)
      +o.ruf*.5*Math.sin(uc*o.fr*2.3+o.ph*2-v*2)*Math.abs(v)*v*v*uc
      -.10*Math.exp(-(v*v)/.02));
    const sv=v*w, sideAmt=sv*ct-off*st, nAmt=sv*st+off*ct;
    const rad=rr+nr*nAmt, zloc=zz+nz*nAmt, tang=sideAmt+o.bend*uc*uc*o.L;
    return [ca*rad-sa*tang,sa*rad+ca*tang,zloc];
  }
  function inner(u){const ph=PH[Math.round(clamp(u)*N)];return[-Math.cos(ph)*ca,-Math.cos(ph)*sa,Math.sin(ph)];}
  return {pos,width,inner};
}

function petalOpts(L,az,inner,droop){
  return {
    L:L*rnd(.9,1.06), W:L*(inner?rnd(.2,.235):rnd(.15,.18)), az,
    phi0:droop?rnd(.05,.25):rnd(.7,.9),
    a1:droop?rnd(.3,.7):rnd(.9,1.25),
    a2:droop?rnd(.2,1.2):rnd(1.2,2.3),
    tw:rnd(-1,1),bend:rnd(-.18,.18),k:rnd(.22,.4),
    ruf:rnd(.16,.3),fr:rnd(16,26),ph:rnd(0,TAU)
  };
}

function addPetal(fr,o,mode,nPts,nHair,stage) {
  const S=petalSurface(o), spots=[];
  if(mode!=='leaf') for(let i=0;i<(mode==='lily'?80:30);i++)
    spots.push([.07+.62*Math.pow(rand(),1.25),rnd(-.8,.8),rnd(.004,.011)*o.L]);

  for(let i=0;i<nPts;i++){
    const u=Math.pow(rand(),.85),v=rnd(-1,1),av=Math.abs(v),P=S.pos(u,v),e=.004;
    const Pu=S.pos(u+e,v),Pv=S.pos(u,v+e);
    let nl=norm(cross([Pu[0]-P[0],Pu[1]-P[1],Pu[2]-P[2]],[Pv[0]-P[0],Pv[1]-P[1],Pv[2]-P[2]]));
    const ni=S.inner(u); if(nl[0]*ni[0]+nl[1]*ni[1]+nl[2]*ni[2]<0) nl=nl.map(x=>-x);
    let n=fr.dir(nl); const W=fr.pt(P),front=n[2]>0; if(!front)n=n.map(x=>-x);
    let c;

    if(mode==='leaf'){
      c=mix3(C.leafD,C.leafL,.25+.5*rand()*u);
      if(av<.06)c=mix3(c,C.leafL,.6);
    } else if(front) {
      c=mix3(C.crimson,C.pink,smooth(.3,.85,av));
      if(av<.12&&u>.25)c=mix3(c,C.deep,.35*(1-av/.12));
      c=mix3(c,C.pale,Math.max(smooth(.8,1,av),smooth(.86,1,u)*.6));
      const nect=(1-smooth(.12,.5,u))*(1-smooth(.08,.3+.2*(1-u),av));
      c=mix3(c,C.nectar,nect);
      for(const sp of spots){
        const du=(u-sp[0])*o.L,dv=(v-sp[1])*S.width(u);
        if(du*du*.5+dv*dv<sp[2]*sp[2]){c=mix3(c,C.deep,mode==='lily'?.9:.5);break;}
      }
    } else {
      c=mix3(C.backPink,C.backGreen,(1-smooth(0,.35,av))*.75);
      c=mix3(c,C.pale,smooth(.8,1,av)*.7);
    }

    const diff=Math.max(0,n[0]*LIGHT[0]+n[1]*LIGHT[1]+n[2]*LIGHT[2]);
    const sh=(.36+.8*diff)*(.55+.45*smooth(0,.3,u))*(.84+.3*rand());
    c=c.map(x=>Math.min(1,x*sh));
    put(PTS,W,c,[0,0,0],stage,0);
  }

  for(let i=0;i<nHair;i++){
    const u=.06+.94*Math.pow(rand(),.8),v=rand()<.5?-1:1;
    const P=S.pos(u,v),Q=S.pos(Math.min(1.02,u+.03*rnd(-1,2)),v*1.3);
    let d=norm([Q[0]-P[0],Q[1]-P[1],Q[2]-P[2]]);
    d=norm([d[0]+rnd(-.45,.45),d[1]+rnd(-.45,.45),d[2]+rnd(-.45,.45)]);
    const len=o.L*rnd(.025,.075)*(rand()<.08?2.2:1)*(mode==='leaf'?.6:1);
    const W=fr.pt(P),V=fr.dir(d).map(x=>x*len);
    const base=mode==='leaf'?[.45,.6,.3]:[.97,.8,.86],tip=mode==='leaf'?[.7,.8,.55]:[1,.95,.96];
    const s=stage;
    put(HAIR,W,base,V,s,0);put(HAIR,W,tip,V,s,1);
  }
}

function addStamens(fr,L,stage,spider=false){
  const base=rnd(0,TAU),count=spider?9:7;
  for(let i=0;i<count;i++){
    const a=base+i*TAU/count+rnd(-.2,.2),len=L*rnd(.55,.78),spread=spider?rnd(.3,.55):rnd(.28,.42);
    const ca=Math.cos(a),sa=Math.sin(a);
    const at=t=>[ca*spread*len*t*t,sa*spread*len*t*t,len*t*(1-.15*t)];

    for(let k=0;k<260;k++){
      const t=rand(),p=at(t),j=.007*L;
      const col=mix3([.8,.86,.36],[.97,.8,.2],t);
      put(PTS,fr.pt(p.map(x=>x+rnd(-j,j))),col,[0,0,0],stage,0);
    }

    const tip=at(1);
    for(let k=0;k<150;k++){
      const p=[tip[0]+rnd(-.025,.025)*L,tip[1]+rnd(-.025,.025)*L,tip[2]+rnd(-.035,.035)*L];
      put(PTS,fr.pt(p),mix3([.55,.2,.05],[.9,.5,.15],rand()),[0,0,0],stage,0);
    }
  }
}

function addLily(center,axis,L,stage){
  const fr=frame(center,axis),base=rnd(0,TAU);
  for(let k=0;k<2;k++) for(let i=0;i<3;i++){
    const az=base+i*TAU/3+(k?TAU/6:0)+rnd(-.12,.12);
    addPetal(fr,petalOpts(L,az,k===1,false),'lily',k?2100:1700,180,stage);
  }
  addStamens(fr,L,stage);
}

function addSpiderLily(center,axis,L,stage){
  const fr=frame(center,axis),base=rnd(0,TAU);
  for(let i=0;i<6;i++){
    const o=petalOpts(L,base+i*TAU/6,false,false);
    o.W=L*rnd(.055,.085); o.phi0=rnd(.1,.3); o.a1=rnd(.6,1);
    o.a2=rnd(3,4.5); o.tw=rnd(-1.3,1.3); o.bend=rnd(-.4,.4);
    o.k=rnd(.1,.2); o.ruf=rnd(.12,.22);
    addPetal(fr,o,'spider',2100,180,stage);
  }
  addStamens(fr,L*.8,stage,true);
}

function addLeaf(origin,axis,az,L,stage){
  const fr=frame(origin,axis);
  addPetal(fr,{L,W:L*.13,az,phi0:rnd(.9,1.3),a1:rnd(.2,.6),a2:rnd(0,.5),
    tw:rnd(-.5,.5),bend:rnd(-.1,.1),k:.5,ruf:.05,fr:9,ph:rnd(0,TAU)},
    'leaf',1700,65,stage);
}

function addStem(a,ctrl,b,rad,stage){
  for(let i=0;i<1500;i++){
    const t=rand(),m=1-t,th=rnd(0,TAU);
    const c=[0,1,2].map(q=>m*m*a[q]+2*m*t*ctrl[q]+t*t*b[q]);
    const n=[Math.cos(th),0,Math.sin(th)],p=[c[0]+n[0]*rad,c[1],c[2]+n[2]*rad];
    const sh=(.25+.75*Math.max(0,n[0]*LIGHT[0]+Math.abs(n[2])*LIGHT[2]))*rnd(.8,1.15);
    put(PTS,p,[.22*sh,.42*sh,.13*sh],[0,0,0],stage,0);
  }
}

function buildScene(){
  // Ramo amplio: los centros se abren hacia arriba y los tallos convergen en la base.
  const flowers=[
    {c:[-1.55,1.35,0],a:[-.65,.35,.72],L:1.02,t:0,s:.12},
    {c:[-.55,1.85,.1],a:[-.25,.8,.55],L:1.05,t:1,s:.18},
    {c:[.55,1.9,.05],a:[.25,.85,.45],L:1.08,t:0,s:.24},
    {c:[1.55,1.35,0],a:[.65,.35,.72],L:1.02,t:1,s:.30},
    {c:[-2.0,.45,.05],a:[-.85,.1,.55],L:.95,t:1,s:.36},
    {c:[-1.05,.55,.2],a:[-.45,.45,.75],L:1.0,t:0,s:.42},
    {c:[0,.75,.2],a:[0,.45,.9],L:1.12,t:1,s:.48},
    {c:[1.05,.55,.2],a:[.45,.45,.75],L:1.0,t:0,s:.54},
    {c:[2.0,.4,.05],a:[.85,.1,.55],L:.95,t:0,s:.60},
    {c:[-1.65,-.55,.1],a:[-.7,-.25,.65],L:.92,t:0,s:.66},
    {c:[-.65,-.45,.25],a:[-.3,-.15,.9],L:1.0,t:1,s:.72},
    {c:[.55,-.45,.25],a:[.3,-.15,.9],L:1.0,t:0,s:.78},
    {c:[1.65,-.6,.1],a:[.7,-.25,.65],L:.92,t:1,s:.84},
    {c:[-1.0,-1.45,.15],a:[-.45,-.65,.6],L:.88,t:0,s:.90},
    {c:[0,-1.25,.3],a:[0,-.55,.8],L:.92,t:1,s:.94},
    {c:[1.0,-1.45,.15],a:[.45,-.65,.6],L:.88,t:0,s:.98}
  ];

  const root=[0,-3.0,-.35];
  flowers.forEach(f=>{
    const ax=norm(f.a),back=[f.c[0]-ax[0]*.7,f.c[1]-ax[1]*.7-.3,f.c[2]-ax[2]*.7];
    addStem(f.c,back,root,.027,f.s);
    if(f.t===0)addLily(f.c,f.a,f.L,f.s);
    else addSpiderLily(f.c,f.a,f.L,f.s);
  });

  for(let i=0;i<18;i++){
    const x=rnd(-1.5,1.5), y=rnd(-2.7,-.5);
    addLeaf([x,y,-.28],[rnd(-.5,.5),rnd(.4,1),.3],rnd(0,TAU),rnd(.65,1.05),rnd(.05,.98));
  }

  // Polvo botánico flotante alrededor del ramo.
  for(let i=0;i<1800;i++){
    const p=[rnd(-3,3),rnd(-2.8,2.8),rnd(-.7,.8)];
    const c=mix3([.22,.08,.14],[.8,.38,.52],rand());
    put(PTS,p,c,[0,0,0],rnd(0,1),0);
  }
}

buildScene();

const VS=`
attribute vec3 aPos,aCol,aVec;
attribute vec2 aSF;
uniform mat3 uR;
uniform float uT,uF,uAsp,uPs,uAlpha,uBias,uHair,uReveal;
varying vec4 vC;

vec3 flow(vec3 p,float t){
 return vec3(
  sin(p.y*1.9+t*.55)+.6*sin(p.z*3.1+p.x*1.3+t*.37),
  sin(p.x*2.2+t*.47+1.7)+.6*sin(p.z*2.7-t*.41+p.y*.9),
  sin(p.x*2.9+p.y*1.1+t*.43)+.6*sin(p.y*2.5-t*.52));
}

void main(){
 float s=aSF.x,tip=aSF.y;
 if(s>uReveal){gl_Position=vec4(3.0,3.0,3.0,1.0);gl_PointSize=0.0;vC=vec4(0.0);return;}
 vec3 p=aPos;
 p+=.045*flow(p,uT);
 p+=.012*flow(p*3.7+4.0,uT*1.9);
 p+=.0035*vec3(sin(uT*2.3+s*90.0),cos(uT*2.9+s*70.0),sin(uT*1.7+s*50.0));
 vec3 hv=aVec*uHair*(.7+.5*sin(uT*1.4+s*40.0));
 hv+=length(aVec)*.4*vec3(sin(uT*2.1+s*61.0),cos(uT*1.7+s*47.0),sin(uT*1.3+s*29.0));
 p+=tip*hv;
 vec3 q=uR*p;
 float w=6.0-q.z;
 gl_Position=vec4(q.x*uF/uAsp,(q.y+.22)*uF,(-q.z*.15-uBias)*w,w);
 gl_PointSize=uPs*6.0/w;
 vC=vec4(aCol,uAlpha*(1.0-.45*tip));
}`;

const FS=`precision mediump float; varying vec4 vC; void main(){gl_FragColor=vC;}`;

function shader(type,src){
 const s=gl.createShader(type);gl.shaderSource(s,src);gl.compileShader(s);
 if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(s));
 return s;
}

const prog=gl.createProgram();
gl.attachShader(prog,shader(gl.VERTEX_SHADER,VS));
gl.attachShader(prog,shader(gl.FRAGMENT_SHADER,FS));
gl.linkProgram(prog);
if(!gl.getProgramParameter(prog,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(prog));
gl.useProgram(prog);

const loc={};
['aPos','aCol','aVec','aSF'].forEach(n=>loc[n]=gl.getAttribLocation(prog,n));

const U={};
['uR','uT','uF','uAsp','uPs','uAlpha','uBias','uHair','uReveal'].forEach(n=>U[n]=gl.getUniformLocation(prog,n));

function buf(arr){
 const b=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,b);
 gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(arr),gl.STATIC_DRAW);
 return {b,n:arr.length/11};
}

const B={pts:buf(PTS),hair:buf(HAIR),conn:buf(CONN)};

function bind(o){
 gl.bindBuffer(gl.ARRAY_BUFFER,o.b);const S=44;
 gl.enableVertexAttribArray(loc.aPos);gl.vertexAttribPointer(loc.aPos,3,gl.FLOAT,false,S,0);
 gl.enableVertexAttribArray(loc.aCol);gl.vertexAttribPointer(loc.aCol,3,gl.FLOAT,false,S,12);
 gl.enableVertexAttribArray(loc.aVec);gl.vertexAttribPointer(loc.aVec,3,gl.FLOAT,false,S,24);
 gl.enableVertexAttribArray(loc.aSF);gl.vertexAttribPointer(loc.aSF,2,gl.FLOAT,false,S,36);
}

let W=0,H=0,DPR=1;

function resize(){
 DPR=Math.min(window.devicePixelRatio||1,1.7);
 W=innerWidth;H=innerHeight;
 cv.width=Math.max(1,Math.floor(W*DPR));
 cv.height=Math.max(1,Math.floor(H*DPR));
 gl.viewport(0,0,cv.width,cv.height);
}

addEventListener('resize',resize,{passive:true});
resize();

const pointer={x:0,y:0,tx:0,ty:0};

function movePointer(e){
 const p=e.touches?e.touches[0]:e;
 pointer.tx=p.clientX/W*2-1;
 pointer.ty=p.clientY/H*2-1;
}

addEventListener('pointermove',movePointer,{passive:true});

let reveal=0, targetReveal=0, t=0,last=performance.now(),paused=false;

addEventListener('keydown',e=>{
 if(e.code==='Space'){
   paused=!paused;
   e.preventDefault();
 }
});

function frameLoop(now){
 const dt=Math.min(.05,(now-last)/1000);
 last=now;
 if(!paused)t+=dt;

 pointer.x+=(pointer.tx-pointer.x)*.05;
 pointer.y+=(pointer.ty-pointer.y)*.05;

 reveal+=(targetReveal-reveal)*Math.min(1,dt*1.6);

 const ay=Math.sin(t*.23)*.10+pointer.x*.28;
 const ax=Math.sin(t*.17+1)*.04+pointer.y*.16;
 const cy=Math.cos(ay),sy=Math.sin(ay),cx=Math.cos(ax),sx=Math.sin(ax);
 const R=[cy,sx*sy,-cx*sy,0,cx,sx,sy,-sx*cy,cx*cy];
 const asp=cv.width/cv.height;

 gl.depthMask(true);
 gl.clearColor(0,0,0,1);
 gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
 gl.enable(gl.DEPTH_TEST);
 gl.depthFunc(gl.LEQUAL);

 gl.uniformMatrix3fv(U.uR,false,R);
 gl.uniform1f(U.uT,t);
 gl.uniform1f(U.uAsp,asp);

 // Ajuste de encuadre para pantallas estrechas.
 const mobile=asp<.78;
 gl.uniform1f(U.uF,mobile?Math.min(2.25,2.8*asp):Math.min(3.0,3.0*asp/1.8));
 gl.uniform1f(U.uPs,Math.max(1.25,Math.min(cv.height,cv.width*1.2)/900*2.5));
 gl.uniform1f(U.uHair,1+.45*Math.sin(t*.55));
 gl.uniform1f(U.uReveal,reveal);

 gl.disable(gl.BLEND);
 gl.depthMask(true);
 gl.uniform1f(U.uAlpha,1);
 gl.uniform1f(U.uBias,0);
 bind(B.pts);
 gl.drawArrays(gl.POINTS,0,B.pts.n);

 gl.enable(gl.BLEND);
 gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
 gl.depthMask(false);

 gl.uniform1f(U.uAlpha,.2);
 bind(B.conn);
 gl.drawArrays(gl.LINES,0,B.conn.n);

 gl.uniform1f(U.uAlpha,.7);
 gl.uniform1f(U.uBias,.004);
 bind(B.hair);
 gl.drawArrays(gl.LINES,0,B.hair.n);

 requestAnimationFrame(frameLoop);
}

requestAnimationFrame(frameLoop);

// Secuencia de exploración: las partículas se van revelando por etapas.
const intro=document.getElementById('intro');
const explore=document.getElementById('explore');
const finalScreen=document.getElementById('final');
const clueText=document.getElementById('clueText');
const progress=document.getElementById('progress');
const stepLabel=document.getElementById('stepLabel');
const touchNote=document.getElementById('touchNote');

const clues=[
 'A veces, las cosas más bonitas no aparecen a primera vista.',
 'Hay personas que hacen que el mundo sea un poquito más bonito sin darse cuenta.',
 'Unas flores hablan de elegancia; otras, de fuerza y de transformación.',
 'Este jardín está hecho de pequeños detalles, igual que las personas que lo inspiran.',
 'Y ahora, todo lo que estaba escondido puede reunirse.'
];

let step=0;

document.getElementById('begin').addEventListener('click',()=>{
 intro.classList.add('is-hidden');
 explore.classList.remove('is-hidden');
 targetReveal=.16;
 touchNote.classList.add('visible');
});

document.getElementById('next').addEventListener('click',()=>{
 step++;

 if(step<clues.length){
   clueText.style.opacity='0';
   targetReveal=Math.min(.99,.16+step*.205);
   progress.textContent=String(step+1).padStart(2,'0')+' / 05';
   stepLabel.textContent=['UNA PISTA','OTRA PISTA','PEQUEÑOS DETALLES','CASI AL FINAL','EL DESCUBRIMIENTO'][step];

   setTimeout(()=>{
     clueText.textContent=clues[step];
     clueText.style.opacity='1';
   },320);

 } else {
   targetReveal=1;
   explore.classList.add('is-hidden');

   setTimeout(()=>{
     finalScreen.classList.remove('is-hidden');
   },900);

   touchNote.textContent='Tu ramo permanece aquí. Puedes girarlo y contemplarlo.';
 }
});

document.getElementById('keep').addEventListener('click',()=>{
 finalScreen.classList.add('is-hidden');
 touchNote.classList.add('visible');
});

})();
