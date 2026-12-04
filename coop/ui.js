const tg=window.Telegram?.WebApp;
tg?.ready();tg?.expand();tg?.disableVerticalSwipes?.();
const local=['localhost','127.0.0.1'].includes(location.hostname);
const api=local?'/coop/api':'https://trust-music-cards.onrender.com/coop/api';
const init=tg?.initData||sessionStorage.getItem('trust-cards-init')||'';
const $=id=>document.getElementById(id);
let guest, room, busy=false, timer, generation=0, controller;
async function request(op,extra={},signal){
  const res=await fetch(api,{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({op,init,guest,code:room?.code,...extra}),signal});
  const data=await res.json();
  if(!res.ok)throw new Error(data.error||'Сервер недоступен');
  return data;
}
function status(text){$('status').textContent=text;}
function schedule(){
  clearTimeout(timer);
  if(room&&!room.done)timer=setTimeout(poll,900);
}
async function poll(){
  if(!room||busy)return;
  controller=new AbortController();
  const version=generation;
  try{
    const next=await request('state',{},controller.signal);
    if(version===generation&&next.rev!==room?.rev){room=next;render();}
  }catch(e){if(version===generation&&e.name!=='AbortError')status(e.message);}
  finally{if(version===generation)schedule();}
}
async function action(op,extra){
  if(busy)return;
  busy=true;
  const version=++generation;
  clearTimeout(timer);controller?.abort();
  status(op==='step'?'':'Подключаемся…');
  try{
    const next=await request(op,extra);
    if(version!==generation)return;
    const changed=room?.rev!==next.rev||room?.code!==next.code;
    room=next;
    sessionStorage.setItem('trust-coop-room',room.code);
    if(changed)render();
    status('');
  }catch(e){if(version===generation)status(e.message);}
  finally{if(version===generation){busy=false;schedule();}}
}
function render(){
  $('lobby').hidden=Boolean(room);$('room').hidden=!room;$('controls').hidden=!room;
  if(!room)return;
  $('room-code').textContent='Комната '+room.code;
  $('level').textContent=room.done?'Все уровни пройдены':'Уровень '+(room.level+1)+' / '+room.total;
  $('players').textContent=room.players.map((name,i)=>name+(i===room.you?' (вы)':'')).join(' · ');
  $('guide').textContent=room.done?'Оба на выходе. Победа!':room.players.length<2?
    'Передайте код другу. Игра начнётся, когда он войдёт.':
    room.key?'Ключ взят. Встаньте на две зелёные клетки.':'Возьмите ключ. Чтобы открыть ворота, напарник должен стоять на золотой плите.';
  const board=$('board');
  board.style.setProperty('--columns',room.board[0].length);
  const items=[];
  room.board.forEach((row,y)=>[...row].forEach((tile,x)=>{
    const cell=document.createElement('span');
    cell.className='tile';
    const player=room.positions.findIndex(([px,py],i)=>i<room.players.length&&px===x&&py===y);
    const tiles={'#':['wall',''],G:['gate','▥'],P:['plate','◈'],E:['exit','◎'],K:['key',room.key?'':'⚿']};
    const [cls,label]=player>=0?[player===room.you?'me':'partner',String(player+1)]:tiles[tile]||['',''];
    if(cls)cell.classList.add(cls);
    cell.textContent=label;
    items.push(cell);
  }));
  board.replaceChildren(...items);
  for(const button of $('controls').querySelectorAll('button'))button.disabled=room.done||room.players.length<2;
}
function move(direction){
  if(room&&!room.done&&room.players.length===2)action('step',{direction,level:room.level});
}
$('create').onclick=()=>action('create');
$('join').onsubmit=e=>{
  e.preventDefault();
  const code=$('code').value.trim().toUpperCase();
  if(/^[A-F0-9]{6}$/.test(code))action('join',{code});else status('Введите шестизначный код комнаты.');
};
$('leave').onclick=()=>{
  generation++;clearTimeout(timer);controller?.abort();
  room=null;busy=false;sessionStorage.removeItem('trust-coop-room');status('');render();
};
$('share').onclick=()=>{
  const text='Открой @trust_music_bot → Trust Music → Игра вдвоём. Код комнаты: '+room.code;
  const url='https://t.me/share/url?'+new URLSearchParams({url:'https://t.me/trust_music_bot',text});
  if(tg?.initData&&tg.openTelegramLink)tg.openTelegramLink(url);else window.open(url,'_blank','noopener');
};
$('controls').onclick=e=>{const direction=e.target.closest('button')?.dataset.dir;if(direction)move(direction);};
document.addEventListener('keydown',e=>{
  const direction={ArrowUp:'up',ArrowDown:'down',ArrowLeft:'left',ArrowRight:'right'}[e.key];
  if(!room||!direction)return;
  e.preventDefault();move(direction);
});
if(local){
  const box=$('auth'), button=document.createElement('button');
  box.hidden=false;button.textContent='Войти для локального теста';
  button.onclick=async()=>{
    try{guest=(await request('guest',{name:'Игрок '+Math.floor(Math.random()*1000)})).guest;
      box.hidden=true;$('create').disabled=false;$('join').querySelector('button').disabled=false;
    }catch(e){status(e.message);}
  };
  box.append(button);
}
if(!init){
  $('create').disabled=true;$('join').querySelector('button').disabled=true;
  if(!local)status('Для игры откройте Trust Music через @trust_music_bot.');
}else{
  const saved=sessionStorage.getItem('trust-coop-room');
  if(saved)$('code').value=saved;
}
