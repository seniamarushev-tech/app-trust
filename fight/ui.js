import {createMatch,begin,tick,act} from './engine.js';
import {paint} from './art.js';

const tg=window.Telegram?.WebApp;
tg?.ready();tg?.expand();tg?.disableVerticalSwipes?.();
const $=id=>document.getElementById(id);
const arena=new Image();
arena.src='./arena.webp';
const ctx=$('arena').getContext('2d',{alpha:false});
let match=createMatch(), skill=1, sound=true, audio;
let sparks=[], last=performance.now(), tilt=0, baseline, motionAngle, sensorSource;
const held=new Map();
const keys={ArrowLeft:'left',ArrowRight:'right',KeyF:'guard'};
const actions={KeyA:'jab',KeyS:'cross',KeyD:'kick',Space:'dodge'};

const init=tg?.initData||sessionStorage.getItem('trust-cards-init')||'';
const local=['localhost','127.0.0.1'].includes(location.hostname);
const api=local?'/fight/api':'https://trust-music-cards.onrender.com/fight/api';
let online=null, netTimer, netVersion=0, pending, controls={axis:0,guard:false}, guest;
async function netRequest(op,extra={}){
  const res=await fetch(api,{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({op,init,guest,code:online?.code,...extra})});
  const data=await res.json();
  if(!res.ok)throw new Error(data.error||'Сервер недоступен');
  return data;
}
function applyNet(data){
  const old=match.phase;
  online=data;match=data.match;
  $('net-status').textContent=data.players.length<2?'Код комнаты: '+data.code+' · ждём друга':data.ready?'Ждём готовности второго игрока…':'Ты играешь за '+(data.side===0?'Марса':'Грея');
  $('net-share').hidden=data.players.length===2;
  if(match.phase==='fight')$('overlay').hidden=true;
  else if(match.phase!=='ready'&&old!==match.phase)result();
  if(match.phase==='roundOver'||match.phase==='matchOver')$('start').disabled=data.ready;
  for(const event of data.events){
    tone(event.kind);
    if(event.kind!=='round'){
      sparks.push({...event,born:performance.now()/1000});
      haptic(event.kind==='hit');
    }
  }
}
function queueNet(){
  clearTimeout(netTimer);
  if(online)netTimer=setTimeout(networkFrame,85);
}
async function networkFrame(){
  if(!online)return;
  const version=netVersion;
  const next=pending;pending=null;
  try{
    const data=await netRequest(next?.op||'play',{
      ...controls,round:match.round,seq:online.seq,event:online.event,move:next?.move
    });
    if(version===netVersion)applyNet(data);
  }catch(e){
    if(version===netVersion)$('motion-status').textContent=e.message;
  }finally{if(version===netVersion)queueNet();}
}
function leaveOnline(){
  clearTimeout(netTimer);netVersion++;
  online=null;pending=null;match=createMatch();held.clear();
  $('net-leave').hidden=true;$('net-share').hidden=true;
  $('net-status').textContent='';$('start').disabled=false;
  $('headline').textContent='Последний раунд';
  $('subtitle').textContent='Бой до двух побед';
  $('start').textContent='Против компьютера';$('difficulty-label').hidden=false;
  $('overlay').hidden=false;
}
async function connect(op){
  if(online)return;
  if(!init&&!local){$('net-status').textContent='Открой Trust Music через @trust_music_bot.';return;}
  const buttons=[$('net-create'),$('net-join')];
  if(buttons[0].disabled)return;
  buttons.forEach(b=>b.disabled=true);
  try{
    if(local&&!guest)guest=(await netRequest('guest',{name:'Игрок '+Math.floor(Math.random()*1000)})).guest;
    const data=await netRequest(op,{code:$('net-code').value});
    netVersion++;
    $('net-leave').hidden=false;$('start').disabled=true;
    $('difficulty-label').hidden=true;
    applyNet(data);queueNet();
  }catch(e){$('net-status').textContent=e.message;}
  finally{buttons.forEach(b=>b.disabled=false);}
}
$('online').onclick=()=>$('net-panel').hidden=!$('net-panel').hidden;
$('net-create').onclick=()=>connect('create');
$('net-join').onclick=()=>connect('join');
$('net-leave').onclick=leaveOnline;
$('net-share').onclick=()=>{
  if(!online)return;
  const url='https://t.me/share/url?'+new URLSearchParams({url:'https://t.me/trust_music_bot',
    text:'Trust Music → Бои → Онлайн с другом. Код комнаты: '+online.code});
  if(tg?.initData&&tg.openTelegramLink)tg.openTelegramLink(url);else window.open(url,'_blank','noopener');
};

function tone(kind){
  if(!sound)return;
  try{
    const Audio=window.AudioContext||window.webkitAudioContext;
    if(!Audio)return;
    audio??=new Audio();
    if(audio.state==='suspended')audio.resume().catch(()=>{});
    const now=audio.currentTime;
    const notes={start:[162,248,330],jab:[112,71],hit:[86,48],block:[181,267],round:[150,213,282]}[kind];
    notes.forEach((value,i)=>{
      const osc=audio.createOscillator(), gain=audio.createGain(), start=now+i*.027;
      osc.type=kind==='hit'?'triangle':'sine';
      osc.frequency.setValueAtTime(value,start);
      osc.frequency.exponentialRampToValueAtTime(Math.max(value*.51,30),start+.13);
      gain.gain.setValueAtTime(.0001,start);
      gain.gain.exponentialRampToValueAtTime(.084,start+.012);
      gain.gain.exponentialRampToValueAtTime(.0001,start+.18);
      osc.connect(gain).connect(audio.destination);osc.start(start);osc.stop(start+.19);
    });
  }catch{}
}
function haptic(strong){
  try{tg?.HapticFeedback?.impactOccurred(strong?'medium':'light');}catch{}
}
function hud(){
  const [a,b]=match.fighters;
  const values={'hp-a':a.hp,'hp-b':b.hp,'en-a':a.energy,'en-b':b.energy};
  for(const [id,value] of Object.entries(values)){
    const meter=$(id), rounded=Math.round(value);
    if(meter.value!==rounded)meter.value=rounded;
  }
  $('time').textContent=String(Math.ceil(match.time)).padStart(2,'0');
  $('round').textContent='РАУНД '+match.round;
  $('wins-a').textContent='●'.repeat(match.wins[0]);$('wins-b').textContent='●'.repeat(match.wins[1]);
}
function result(){
  if(match.phase==='fight')return;
  held.clear();
  const finished=match.phase==='matchOver', {winner,ko}=match.result;
  const [a,b]=match.wins;
  const yourSide=online?.side??0;
  $('headline').textContent=finished?(a===b?'Ничья':(a>b?0:1)===yourSide?'Ты победил':'Соперник победил'):(winner===null?'Ничья':winner===0?'Раунд за Марсом':'Раунд за Греем');
  $('subtitle').textContent=(ko?'Нокаут':'Решение по здоровью')+' · '+a+' : '+b;
  $('start').textContent=finished?'Реванш':'Следующий раунд';
  $('difficulty-label').hidden=Boolean(online)||!finished;
  if(online){$('net-panel').hidden=false;$('start').disabled=online.ready;}
  $('overlay').hidden=false;
}
function startRound(){
  if(match.phase==='fight')return;
  if(online){if(match.phase!=='ready')pending={op:'ready'};return;}
  if(match.phase==='matchOver')match=createMatch();
  if(match.phase==='ready')skill=Number($('difficulty').value);
  held.clear();sparks=[];
  begin(match);tone('start');
  $('overlay').hidden=true;
  $('start').blur();
}
function attack(kind){
  if(online){
    if(match.phase==='fight'&&!pending)pending={op:'play',move:kind};
  }else if(kind&&act(match,0,kind))tone('jab');
}
function frame(now){
  const dt=Math.min(.035,(now-last)/1000);
  last=now;
  const time=now/1000;
  if(!document.hidden){
    const active=new Set(held.values());
    const axis=Number(active.has('right'))-Number(active.has('left'));
    controls={axis:axis||tilt,guard:active.has('guard')};
    const events=online?[]:tick(match,dt,controls,skill);
    for(const event of events){
      tone(event.kind);
      if(event.kind==='round'){result();continue;}
      sparks.push({...event,born:time});
      haptic(event.kind==='hit');
    }
    sparks=sparks.filter(s=>time-s.born<.32);
    paint(ctx,arena,match,time,sparks);hud();
  }
  requestAnimationFrame(frame);
}

$('start').onclick=startRound;
$('sound').onclick=()=>{
  sound=!sound;$('sound').textContent=sound?'♫':'×';
  $('sound').setAttribute('aria-pressed',String(sound));
  $('sound').setAttribute('aria-label',sound?'Звук включён':'Звук выключен');
  if(sound)tone('start');
};
for(const button of document.querySelectorAll('[data-hold]')){
  button.addEventListener('pointerdown',e=>{
    e.preventDefault();button.setPointerCapture(e.pointerId);
    held.set('pointer:'+e.pointerId,button.dataset.hold);
    button.classList.add('pressed');
  });
  const release=e=>{held.delete('pointer:'+e.pointerId);button.classList.remove('pressed');};
  for(const name of ['pointerup','pointercancel','lostpointercapture'])button.addEventListener(name,release);
}
for(const button of document.querySelectorAll('[data-act]'))button.onclick=()=>attack(button.dataset.act);
document.addEventListener('keydown',e=>{
  if(match.phase!=='fight'||e.ctrlKey||e.altKey||e.metaKey||!Object.hasOwn(keys,e.code)&&!Object.hasOwn(actions,e.code))return;
  e.preventDefault();
  if(keys[e.code])held.set(e.code,keys[e.code]);
  else if(!e.repeat)attack(actions[e.code]);
});
document.addEventListener('keyup',e=>held.delete(e.code));
function clearInputs(){held.clear();tilt=0;}
window.addEventListener('blur',clearInputs);
document.addEventListener('visibilitychange',clearInputs);

const landscape=matchMedia('(orientation: landscape)');
function displayTilt(on){
  $('tilt').setAttribute('aria-pressed',String(on));
  $('tilt').textContent=on?'Наклон включён':'Управление наклоном';
  $('calibrate').hidden=!on;
}
function updateOrientation(beta,gamma){
  if(!sensorSource||!Number.isFinite(beta)||!Number.isFinite(gamma))return;
  const angle=screen.orientation?.angle??window.orientation??0;
  const landscapeMode=landscape.matches;
  let value=landscapeMode?beta:gamma;
  if(angle===270||angle===-90||angle===180)value=-value;
  motionAngle=value;
  if(baseline===undefined){baseline=value;$('motion-status').textContent='Наклон готов';}
  const delta=(value-baseline+540)%360-180;
  tilt=Math.abs(delta)<4?0:Math.sign(delta)*Math.min(1,(Math.abs(delta)-4)/15);
}
function nativeOrientation(){
  const sensor=tg.DeviceOrientation;
  updateOrientation(sensor.beta*180/Math.PI,sensor.gamma*180/Math.PI);
}
function browserOrientation(e){
  if(e.beta!==null&&e.gamma!==null)updateOrientation(e.beta,e.gamma);
}
function stopTilt(){
  if(sensorSource==='telegram'){
    tg.offEvent?.('deviceOrientationChanged',nativeOrientation);
    tg.DeviceOrientation.stop();
  }else window.removeEventListener('deviceorientation',browserOrientation);
  sensorSource=undefined;baseline=undefined;motionAngle=undefined;tilt=0;displayTilt(false);
}
$('tilt').onclick=async()=>{
  if(sensorSource){stopTilt();$('motion-status').textContent='';return;}
  const button=$('tilt');button.disabled=true;
  $('motion-status').textContent='Подключаем датчик…';
  try{
    if(tg?.initData&&tg.isVersionAtLeast?.('8.0')&&tg.DeviceOrientation?.start){
      const started=await new Promise(resolve=>tg.DeviceOrientation.start({refresh_rate:33,need_absolute:false},resolve));
      if(started){
        sensorSource='telegram';
        tg.onEvent('deviceOrientationChanged',nativeOrientation);
      }
    }
    if(!sensorSource){
      if(!window.DeviceOrientationEvent||!matchMedia('(pointer: coarse)').matches)throw Error();
      const request=window.DeviceOrientationEvent.requestPermission;
      if(request&&await window.DeviceOrientationEvent.requestPermission()!=='granted')throw Error();
      sensorSource='browser';
      window.addEventListener('deviceorientation',browserOrientation);
    }
    displayTilt(true);
    $('motion-status').textContent='Держи телефон удобно…';
    setTimeout(()=>{
      if(sensorSource&&baseline===undefined){
        stopTilt();$('motion-status').textContent='Датчик недоступен. Используй стрелки.';
      }
    },2400);
  }catch{
    stopTilt();$('motion-status').textContent='Датчик недоступен. Используй стрелки.';
  }finally{button.disabled=false;}
};
$('calibrate').onclick=()=>{
  baseline=motionAngle;tilt=0;
  $('motion-status').textContent=baseline===undefined?'Ожидаем датчик…':'Положение откалибровано';
};
landscape.addEventListener('change',()=>{baseline=undefined;tilt=0;});
$('full').onclick=async()=>{
  if(!landscape.matches){
    $('motion-status').textContent='Сначала поверни телефон горизонтально.';
    return;
  }
  try{
    if(tg?.initData&&tg.isVersionAtLeast?.('8.0')&&tg.requestFullscreen){
      tg.requestFullscreen();tg.lockOrientation?.();
    }else if(!document.fullscreenElement&&document.documentElement.requestFullscreen){
      await document.documentElement.requestFullscreen();
    }
  }catch{$('motion-status').textContent='Полноэкранный режим недоступен.';}
};
window.addEventListener('pagehide',()=>{
  try{stopTilt();if(tg?.isOrientationLocked)tg.unlockOrientation?.();}catch{}
});
requestAnimationFrame(frame);
