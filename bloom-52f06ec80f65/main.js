'use strict';
const $=sel=>document.querySelector(sel);
const reduced=matchMedia('(prefers-reduced-motion:reduce)').matches;
const stage=$('#stage'), scene=$('#scene'), sky=$('#sky'), pen=sky.getContext('2d');
const gate=$('#gate'), dialog=$('#modal'), grid=$('#grid'), viewer=$('#viewer');
const rad=Math.PI/180, cos=Math.cos, sin=Math.sin;
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const sources=[], inner=[],outer=[];
const order=[4,3,1,2,12,5,6,7,8,9,10,11];
const focus=['','50% 33%','50% 28%','50% 44%','50% 36%','50% 44%','50% 16%','43% 50%','50% 62%','50% 41%','50% 31%','50% 37%','50% 27%'];
const localAlbum=null;
let started=false, busy=false;
const hashKey=()=>location.hash.slice(1).split(/[?&]/)[0];
function message(txt,form=false,retry=false){
  $('#gate p').textContent=txt;
  $('#gate form').hidden=!form;
  $('#retry').hidden=!retry;
}
async function loadPhotos(key){
  if(busy||started)return;
  if(!localAlbum&&!/^[A-Za-z0-9_-]{43}$/.test(key)){
    message('需要完整的分享链接才能打开相册。',true);return;
  }
  if(!localAlbum&&!window.crypto?.subtle){
    message('请复制完整链接，用手机自带的浏览器打开。');return;
  }
  busy=true;
  message('正在打开相册…');
  let step='network';
  try{
    let data;
    if(localAlbum){
      data=Uint8Array.from(atob(localAlbum),c=>c.charCodeAt(0));
    }else{
      const response=await fetch('./petals.bin',{credentials:'omit',referrerPolicy:'no-referrer'});
      if(!response.ok)throw Error();
      const bytes=new Uint8Array(await response.arrayBuffer());
      if(bytes.length!==2351610)throw Error();
      step='decrypt';
      const keyBytes=Uint8Array.from(atob(key.replace(/-/g,'+').replace(/_/g,'/')+'='),c=>c.charCodeAt(0));
      const aes=await crypto.subtle.importKey('raw',keyBytes,'AES-GCM',false,['decrypt']);
      data=new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.subarray(0,12)},aes,bytes.subarray(12)));
    }
    step='image';
    const view=new DataView(data.buffer);
    let offset=0;
    for(let i=1;i<=12;i++){
      const size=view.getUint32(offset);offset+=4;
      sources[i]=URL.createObjectURL(new Blob([data.subarray(offset,offset+size)],{type:'image/jpeg'}));
      offset+=size;
    }
    await Promise.all(sources.slice(1).map(src=>new Promise((resolve,reject)=>{
      const pic=new Image();pic.onload=resolve;pic.onerror=reject;pic.src=src;
    })));
    init();
    started=true;
    gate.hidden=true;
    document.body.classList.add('ready');
  }catch(e){
    if(step==='decrypt')message('没能解锁，请重新粘贴完整链接。',true);
    else message('相册暂时没有加载好，请检查网络再试一次。',false,true);
  }finally{busy=false}
}
$('#gate form').onsubmit=e=>{
  e.preventDefault();const k=$('#gate input').value.trim().split('#').pop().split(/[?&]/)[0];
  if(/^[A-Za-z0-9_-]{43}$/.test(k))location.hash=k;
  loadPhotos(k);
};
$('#retry').onclick=()=>location.reload();
window.addEventListener('hashchange',()=>{if(!started)loadPhotos(hashKey());else location.reload()});

let age=0,yaw=-26,pitch=-12,spin=0,tilt=0,paused=reduced,drag=null,auto=true;
let progress=0,opened=false,width,height,side,wide,span,depth,modalMode='',active=0,returnFocus;
let last=0,lastMove=0,fromGrid=false;
function face(id,parent){
  const button=document.createElement('button');
  const img=document.createElement('img');
  img.draggable=false;img.alt='照片 '+(order.indexOf(id)+1);img.src=sources[id];
  button.style.setProperty('--f',focus[id]);
  button.append(img);button.dataset.photo=id;
  button.className='photo';
  button.onclick=()=>{if(performance.now()-lastMove>240)openImage(id,false)};
  $(parent).append(button);
  return button;
}
function init(){
  [4,12,3,9,1,8].forEach(id=>inner.push(face(id,'#inner')));
  [7,2,6,11,5,10].forEach(id=>outer.push(face(id,'#outer')));
  for(const id of order){
    const btn=face(id,'#grid');btn.className='thumb';
    btn.onclick=()=>openImage(id,true);
  }
  resize();setPause(paused);
  if(reduced){setOpen(true);progress=1}
  requestAnimationFrame(draw);
}
function resize(){
  width=stage.clientWidth;height=stage.clientHeight;
  wide=width/height>=1.13;
  span=Math.min(width*.965,height*1.95,1530);
  side=wide?Math.min(span*.33,height*.49,406):Math.min(width*.50,height*.42,386);
  depth=side*5.5;
  scene.style.setProperty('--p',depth+'px');
  scene.style.setProperty('--a',side+'px');
  resizeSky();
  if(started)renderCube();
}
window.addEventListener('resize',resize);
function setOpen(on){
  opened=on;
  $('#spread').setAttribute('aria-expanded',String(on));
  $('#spread span').textContent=on?'收起照片':'展开照片';
  $('#layout').setAttribute('d',on?'M2 8h6V2m8 0v6h6M2 16h6v6m8 0v-6h6':'M3 9V4h5m8 0h5v5M3 15v5h5m8 0h5v-5');
}
function setPause(on){
  paused=on;
  $('#pause').setAttribute('aria-label',on?'开始旋转':'暂停旋转');
  $('#transport').setAttribute('d',on?'M7 4 19 12 7 20Z':'M8 5v14M16 5v14');
}
$('#spread').onclick=()=>{auto=false;setOpen(!opened)};
$('#pause').onclick=()=>{auto=false;spin=0;setPause(!paused)};
$('#album').onclick=()=>showGrid();
const planes=[[0,0],[0,90],[0,180],[0,-90],[90,0],[-90,0]];
function renderCube(){
  const p=progress**2*(3-2*progress);
  const size=side*(1-p*(wide?.11:.30));
  const lift=sin(age*1.32)*Math.min(side*.018,5);
  const xRot=pitch+tilt;
  const root='translateY('+lift+'px) rotateX('+xRot+'deg) rotateY('+yaw+'deg)';
  $('#inner').style.transform=root+' scale3d('+[size/side,size/side,size/side]+')';
  for(let i=0;i<6;i++){
    const [rx,ry]=planes[i];
    const normal=cos((yaw+ry)*rad)*cos(xRot*rad)*cos(rx*rad)-sin(rx*rad)*sin(xRot*rad);
    inner[i].style.transform='rotateX('+rx+'deg) rotateY('+ry+'deg) translateZ('+(side/2-.18)+'px)';
    inner[i].style.setProperty('--shade',clamp((1-normal)*.28,0,.4).toFixed(3));
    inner[i].tabIndex=normal>.23?0:-1;
    const row=Math.floor(i/2)-1,dir=i%2?1:-1;
    const t=age*.57+i*1.74;
    const unit=wide?Math.min(span*.172,height*.272):Math.min(width*.26,height*.222);
    const finalSize=unit*(row===0?(wide?1.09:.81):1);
    let x=wide?span*(row===0?.396:.282):width*(row===0?.373:.207);
    let y=wide?height*.308:Math.min(height*.326,width*.50);
    x=dir*(x+cos(t)*unit*.026);
    y=row*y+sin(t)*unit*.046;
    const z=(row===0?.02:-.05)*side;
    const angle=dir*(row===0?-4:row*8)+sin(t)*2.1;
    const faceScale=(1-p)*1.21+p*finalSize/side;
    const a=((yaw+ry+180)%360+360)%360-180;
    const u=1-p;
    const tr='translate3d('+(p*x)+'px,'+(p*y+lift*u)+'px,'+(p*z)+'px) rotateX('+(u*xRot)+'deg) rotateY('+(u*a-p*dir*10)+'deg) rotateX('+(rx*u)+'deg) rotateZ('+(p*angle)+'deg) translateZ('+(u*side*.61)+'px) scale('+faceScale+')';
    outer[i].style.transform=tr;
    outer[i].style.opacity=String((.115+.045*Math.abs(normal))*u+.99*p);
    outer[i].style.pointerEvents=p>.74?'auto':'none';
    outer[i].tabIndex=p>.74?0:-1;
  }
}
function draw(now){
  const dt=last?clamp((now-last)/1000,0,.05):0;last=now;
  if(!document.hidden&&!modalMode){
    if(!paused&&!drag){
      age+=dt;
      yaw-=dt*17;
      pitch=-12+sin(age*.68)*5;
      if(auto&&age>2.45){setOpen(true);auto=false}
    }
    if(!drag&&Math.abs(spin)>.01){yaw+=spin*dt;spin*=Math.exp(-5*dt)}
    if(progress!==Number(opened))progress=reduced?Number(opened):clamp(progress+(opened?1:-1)*dt/1.18,0,1);
    if(!drag&&!paused)tilt*=Math.exp(-1.4*dt);
    renderCube();
  }
  requestAnimationFrame(draw);
}
function rotateStart(e){
  if(e.isPrimary===false||e.button>0)return;
  drag={x:e.clientX,y:e.clientY,px:e.clientX,t:performance.now(),y0:yaw,x0:tilt,move:false,photo:e.target.closest('.photo')};
  spin=0;
}
stage.addEventListener('pointerdown',rotateStart);
stage.addEventListener('pointermove',e=>{
  if(!drag||!e.isPrimary)return;
  const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
  if(!drag.move&&Math.hypot(dx,dy)<6)return;
  if(!drag.move){stage.setPointerCapture(e.pointerId);drag.move=true;auto=false}
  const now=performance.now(),speed=104/side;
  yaw=drag.y0+dx*speed;tilt=clamp(drag.x0-dy*speed,-68,90);
  spin=clamp((e.clientX-drag.px)*speed*1000/Math.max(8,now-drag.t),-190,190);
  drag.px=e.clientX;drag.t=now;
});
function endDrag(e){
  if(drag&&!drag.move&&e.type==='pointerup'&&drag.photo&&e.target.closest('.photo')!==drag.photo){
    openImage(Number(drag.photo.dataset.photo),false);
    lastMove=performance.now();
  }
  if(drag?.move)lastMove=performance.now();
  if(!drag||performance.now()-drag.t>70||paused)spin=0;
  drag=null;
}
window.addEventListener('pointerup',endDrag);
window.addEventListener('pointercancel',endDrag);
stage.addEventListener('click',e=>{
  if(e.target.closest('button')||performance.now()-lastMove<240||modalMode)return;
  // A rotating edge can pass under the finger between touch-down and click.
  const candidates=[...inner,...outer].filter(b=>{
    if(b.tabIndex<0)return false;
    const r=b.getBoundingClientRect();
    return e.clientX>=r.left-2&&e.clientX<=r.right+2&&e.clientY>=r.top-2&&e.clientY<=r.bottom+2;
  });
  if(candidates.length)openImage(Number(candidates[0].dataset.photo),false);
});
function showModal(mode){
  if(!modalMode){returnFocus=document.activeElement;$('#card').inert=true}
  modalMode=mode;dialog.hidden=false;
  grid.hidden=mode!=='grid';viewer.hidden=mode!=='image';
  $('#dismiss').focus({preventScroll:true});
}
function showGrid(){
  showModal('grid');$('#top strong').textContent='我们的相册';
  $('#dismiss').setAttribute('aria-label','关闭相册');
}
function openImage(id,viaGrid){
  fromGrid=viaGrid;active=order.indexOf(id);
  showModal('image');
  $('#top strong').textContent='喜欢你的每一面';
  $('#dismiss').setAttribute('aria-label',viaGrid?'返回相册':'关闭照片');
  const img=$('#frame img');img.src=sources[id];img.alt='第 '+(active+1)+' 张照片';
  $('.pages span').textContent=(active+1)+' / 12';
}
function pageBy(d){openImage(order[(active+d+12)%12],fromGrid)}
$('#prev').onclick=()=>pageBy(-1);$('#next').onclick=()=>pageBy(1);
function closeModal(){
  if(modalMode==='image'&&fromGrid){showGrid();grid.children[active].focus({preventScroll:true});return}
  dialog.hidden=true;modalMode='';$('#card').inert=false;returnFocus?.focus({preventScroll:true});
}
$('#dismiss').onclick=closeModal;
let touchX=0,touchY=0;
$('#frame').addEventListener('touchstart',e=>{touchX=e.touches[0].clientX;touchY=e.touches[0].clientY},{passive:true});
$('#frame').addEventListener('touchend',e=>{
  const dx=e.changedTouches[0].clientX-touchX,dy=e.changedTouches[0].clientY-touchY;
  if(Math.abs(dx)>42&&Math.abs(dx)>Math.abs(dy))pageBy(dx<0?1:-1);
  else if(dy>90)closeModal();
},{passive:true});
document.addEventListener('keydown',e=>{
  if(!started)return;
  if(e.key==='Escape'&&modalMode)closeModal();
  const direction=e.key==='ArrowRight'?1:e.key==='ArrowLeft'?-1:0;
  if(!direction)return;
  if(modalMode==='image')pageBy(direction);
  else if(!modalMode){auto=false;yaw-=direction*90;}
});
let stars=[],petals=[],ripples=[],skyW=0,skyH=0,prevTime=0;
const TAU=2*Math.PI;
function petal(random){
  const z=Math.random()**2;
  return {x:Math.random()*skyW,y:random?Math.random()*skyH:-28,
   z,phase:Math.random()*TAU,land:skyH*(.70+Math.random()*.29),
   s:(.26+z*.84)*clamp(skyW/680,.68,1.52),v:(19+z*24),a:Math.random()*TAU};
}
function resizeSky(){
  skyW=innerWidth;skyH=innerHeight;
  const dpr=Math.min(2,devicePixelRatio||1);
  sky.width=skyW*dpr;sky.height=skyH*dpr;
  pen.setTransform(dpr,0,0,dpr,0,0);
  stars=Array.from({length:Math.min(200,skyW*skyH/4200+36)},()=>[Math.random()*skyW,Math.random()*skyH,Math.random()**4*1.4+.3,Math.random()*TAU]);
  petals=Array.from({length:clamp(skyW*skyH/15300,28,88)},()=>petal(true));
  ripples=[];
}
function night(ms){
  const t=ms/1000,dt=clamp(t-prevTime,0,.04);prevTime=t;
  if(!modalMode&&!document.hidden&&(!reduced||!sky.dataset.drawn)){
    sky.dataset.drawn='y';
    pen.clearRect(0,0,skyW,skyH);
    for(const [x,y,s,a] of stars){
      pen.globalAlpha=.32+.22*sin(t*1.06+a);
      pen.fillStyle='#ffe1dc';
      pen.beginPath();pen.arc(x,y,s,0,TAU);pen.fill();
      if(s>1.55){
        pen.fillRect(x-.38,y-5,.76,10);
        pen.fillRect(x-4,y-.38,8,.76);
      }
    }
    for(let i=0;i<petals.length;i++){
      let f=petals[i];
      f.y+=f.v*dt;
      f.x+=dt*(8+17*sin(t*.96+f.phase));
      if(f.x>skyW+18)f.x=-14;
      if(f.y>=f.land){
        if(f.y-f.land<3)ripples.push({x:f.x,y:f.y,s:f.s,r:0});
        f=petals[i]=petal(false);
      }
      pen.save();pen.translate(f.x+9*sin(t+f.a),f.y);
      pen.globalAlpha=.38+f.z*.46;
      pen.rotate(f.a+.7*sin(t+f.phase)+t*.42);
      pen.scale(f.s*(.56+.44*cos(f.phase+t*1.9)),f.s);
      const grad=pen.createLinearGradient(0,-12,2,11);
      grad.addColorStop(0,'#fff1ef');grad.addColorStop(.55,'#ffb5cc');grad.addColorStop(1,'#e86c97');
      pen.fillStyle=grad;
      pen.beginPath();pen.moveTo(0,10);pen.bezierCurveTo(-10,3,-8,-11,-2,-11);pen.lineTo(0,-8);pen.lineTo(2,-11);pen.bezierCurveTo(9,-10,9,1,0,10);pen.fill();
      pen.restore();
    }
    for(const r of ripples){
      r.r+=dt*.58;
      pen.strokeStyle='#f7b4cf';pen.lineWidth=.8;
      for(let j=0;j<2;j++){
        const u=r.r-j*.18;
        if(u<0||u>1)continue;
        pen.globalAlpha=.46*(1-u);
        pen.beginPath();pen.ellipse(r.x,r.y,62*r.s*u,11*r.s*u,0,0,TAU);pen.stroke();
      }
    }
    ripples=ripples.filter(r=>r.r<1.2);
    pen.globalAlpha=1;
  }
  requestAnimationFrame(night);
}
resizeSky();requestAnimationFrame(night);loadPhotos(hashKey());
