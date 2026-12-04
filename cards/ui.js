import { cardsApiOrigin } from './config.js';
const tg=window.Telegram?.WebApp;
const local=['localhost','127.0.0.1'].includes(location.hostname);
const initData=tg?.initData||sessionStorage.getItem('trust-cards-init')||'';
const inTelegram=Boolean(initData);
tg?.ready();
tg?.expand();
tg?.disableVerticalSwipes?.();
const modes={durak:'Дурак',poker:'Покер',solitaire:'Косынка',war:'Пьяница',casino:'Казино',roulette:'Рулетка',dice:'Кости'};
const root=document.querySelector('#content');
const notice=document.querySelector('#notice');
let game='durak', state, guest=sessionStorage.getItem('trust-cards-guest');
let selected=new Set(), locked=false, closed=null, solitaire, source;
const storageScope=tg?.initDataUnsafe?.user?.id||'browser';
function readSaved(name){
  try{return JSON.parse(localStorage.getItem('trust-cards:'+storageScope+':'+name));}
  catch{return null;}
}
function writeSaved(name,value){
  try{localStorage.setItem('trust-cards:'+storageScope+':'+name,JSON.stringify(value));}
  catch{}
}
function loadSolitaire(){
  const saved=readSaved('solitaire-v1');
  if(!saved||!Array.isArray(saved.stock)||!Array.isArray(saved.waste)||
    !Array.isArray(saved.homes)||saved.homes.length!==4||!saved.homes.every(Array.isArray)||
    !Array.isArray(saved.columns)||saved.columns.length!==7||!saved.columns.every(Array.isArray))return;
  const tableau=saved.columns.flat();
  if(tableau.some(card=>!card||typeof card.up!=='boolean'))return;
  const cards=[...saved.stock,...saved.waste,...saved.homes.flat(),...tableau.map(card=>card.c)];
  if(cards.length===52&&new Set(cards).size===52&&cards.every(card=>Number.isInteger(card)&&card>=0&&card<52))return saved;
}
solitaire=loadSolitaire();
if(readSaved('last-mode')==='solitaire'&&solitaire)game='solitaire';
let pollController, pollTimer, movingCard=null, defenseCard=null, renderedMove=null;
let lobbyError='', slot, tableGame, soundOn=true, audioContext;
let handMatch=null, handPage=0;
const handPageSize=8;
const soloModes=new Set(['solitaire','casino','roulette','dice']);
const rank=c=>c%13;
const suit=c=>Math.floor(c/13);
const cardName=c=>['2','3','4','5','6','7','8','9','10','В','Д','К','Т'][rank(c)]+['♠','♥','♣','♦'][suit(c)];
const red=c=>suit(c)%2===1;
const soloRank=c=>(rank(c)+1)%13;
function el(tag,label='',cls=''){
  const item=document.createElement(tag);item.textContent=label;item.className=cls;return item;
}
function button(label,call,cls='',disabled=false){
  const item=el('button',label,cls);item.type='button';item.onclick=call;item.disabled=disabled;return item;
}
const svgNS='http://www.w3.org/2000/svg';
function card(c,call,pressed=false){
  const item=call?button('',call,'card'):el('span','','card');
  const label=c===null?'Закрытая карта':cardName(c);
  item.setAttribute('aria-label',label);
  if(call)item.setAttribute('aria-pressed',String(pressed));
  const symbol=c===null?'back':[
    'spade','heart','club','diamond'
  ][suit(c)]+'_'+[2,3,4,5,6,7,8,9,10,'jack','queen','king',1][rank(c)];
  const svg=document.createElementNS(svgNS,'svg');
  svg.setAttribute('viewBox','0 0 169.075 244.640');
  svg.setAttribute('aria-hidden','true');
  const use=document.createElementNS(svgNS,'use');
  use.setAttribute('href','./classic-deck.svg#'+symbol);
  use.setAttribute('width','169.075');
  use.setAttribute('height','244.640');
  svg.append(use);
  item.append(svg);
  return item;
}
function dragCard(item,onDrop,{onHover,stack}={}){
  let drag, skipClick=false;
  item.addEventListener('pointerdown',e=>{
    if(!e.isPrimary||e.button!==0||locked)return;
    const rect=item.getBoundingClientRect();
    drag={id:e.pointerId,x:e.clientX,y:e.clientY,rect};
    item.setPointerCapture(e.pointerId);
    item.classList.add('lift');
  });
  item.addEventListener('pointermove',e=>{
    if(!drag||e.pointerId!==drag.id)return;
    const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
    if(!drag.ghost&&Math.hypot(dx,dy)>5){
      drag.ghost=el('div','','drag-ghost');
      drag.ghost.setAttribute('aria-hidden','true');
      Object.assign(drag.ghost.style,{left:drag.rect.left+'px',top:drag.rect.top+'px',width:drag.rect.width+'px'});
      const cards=stack?.()||[item];
      for(const original of cards){
        const copy=original.cloneNode(true);
        copy.className='card';
        copy.tabIndex=-1;
        copy.style.top=(original.offsetTop-item.offsetTop)+'px';
        drag.ghost.append(copy);
      }
      document.body.append(drag.ghost);
      item.classList.add('drag-origin');
      root.classList.add('drag-active');
    }
    if(drag.ghost){
      drag.ghost.style.transform='translate3d('+dx+'px,'+dy+'px,0)';
      onHover?.(document.elementFromPoint(e.clientX,e.clientY));
    }
  });
  function finish(e,cancel){
    if(!drag||e.pointerId!==drag.id)return;
    const ghost=drag.ghost;
    drag=null;
    item.classList.remove('lift','drag-origin');
    root.classList.remove('drag-active');
    onHover?.(null);
    if(!ghost)return;
    ghost.remove();
    skipClick=true;
    setTimeout(()=>{skipClick=false;},350);
    if(!cancel)onDrop(document.elementFromPoint(e.clientX,e.clientY));
  }
  item.addEventListener('pointerup',e=>finish(e,false));
  item.addEventListener('pointercancel',e=>finish(e,true));
  item.addEventListener('lostpointercapture',e=>finish(e,true));
  item.addEventListener('click',e=>{
    if(skipClick){e.preventDefault();e.stopImmediatePropagation();}
  },true);
}
function schedulePoll(delay=0){
  clearTimeout(pollTimer);
  if((cardsApiOrigin||local)&&(inTelegram||guest))pollTimer=setTimeout(()=>request('state'),delay);
}
async function request(op,options={}){
  const polling=op==='state';
  if(locked||polling&&pollController)return;
  const controller=new AbortController();
  if(polling)pollController=controller;
  else{
    locked=true;
    clearTimeout(pollTimer);
    pollController?.abort();
  }
  let delay=0;
  const started=performance.now();
  try{
    const r=await fetch(new URL('/cards/api',cardsApiOrigin||location.origin),{method:'POST',headers:{'Content-Type':'application/json'},
      signal:controller.signal,body:JSON.stringify({op,init:initData,guest,since:polling&&state?JSON.stringify(state):undefined,...options})});
    const result=await r.json();
    if(!r.ok){
      if(r.status===401&&guest){guest=null;sessionStorage.removeItem('trust-cards-guest');state=null;}
      throw new Error(result.error);
    }
    const previous=state?.match?.id;
    const previousRev=state?.match?.rev;
    const wasOffline=Boolean(lobbyError);
    lobbyError='';
    if(op==='guest'){
      guest=result.guest;sessionStorage.setItem('trust-cards-guest',guest);
    }else{
      const changed=wasOffline||JSON.stringify(state)!==JSON.stringify(result);
      if(polling&&!changed&&performance.now()-started<1200)delay=800;
      state=result;
      if(state.match?.rev!==previousRev)defenseCard=null;
      document.querySelector('#profile').textContent=state.me.name;
      if(state.match&&!state.match.done&&state.match.id!==previous&&!(previous===undefined&&game==='solitaire')){
        game=state.match.game;writeSaved('last-mode',game);selected.clear();closed=null;
      }
      if(changed&&!soloModes.has(game))render();
    }
    if(op!=='state'||wasOffline)notice.textContent='';
  }catch(e){
    if(e.name!=='AbortError'){
      delay=1500;
      if(polling){
        if(lobbyError!==e.message){lobbyError=e.message;if(!soloModes.has(game))render();}
      }else notice.textContent=e.message;
    }
  }finally{
    if(polling&&pollController===controller)pollController=null;
    if(!polling)locked=false;
    if(!locked&&!pollController)schedulePoll(delay);
  }
}
function send(m,action,options={}){
  return request('move',{id:m.id,rev:m.rev,action,...options});
}
function render(){
  const tabs=document.querySelector('#modes');
  tabs.replaceChildren(...Object.entries(modes).map(([id,name])=>{
    const item=button(name,()=>{
      if(game===id)return;
      if(id==='casino')slot={balance:1000,reels:[0,1,2],busy:false,result:''};
      if(id==='roulette'||id==='dice')tableGame={balance:1000,bet:null,busy:false,result:'',roll:null,angle:0};
      game=id;writeSaved('last-mode',game);notice.textContent='';render();
    });
    item.setAttribute('aria-pressed',String(game===id));
    return item;
  }));
  root.replaceChildren();
  if(game==='solitaire'){renderSolo();return;}
  if(game==='casino'){renderCasino();return;}
  if(game==='roulette'||game==='dice'){renderTableGame(game);return;}
  const m=state?.match;
  if(m&&m.game===game&&(!m.done||closed!==m.id)){renderMatch(m);return;}
  renderLobby();
}
const spinCost=25;
const slotSymbols=[
  ['♠','пика',200],['♥','сердце',200],['♦','бубна',200],
  ['♣','трефа',200],['BAR','бар',300],['7','семёрка',500]
];
const dollars=n=>'$'+n.toLocaleString('ru-RU');
function slotPayout([a,b,c]){
  if(a===b&&b===c)return slotSymbols[a][2];
  return a===b||a===c||b===c?35:0;
}
function randomBelow(count){
  const value=new Uint8Array(1), limit=256-256%count;
  do{crypto.getRandomValues(value);}while(value[0]>=limit);
  return value[0]%count;
}
function playChime(kind){
  if(!soundOn)return;
  try{
    const Audio=window.AudioContext||window.webkitAudioContext;
    if(!Audio)return;
    audioContext??=new Audio();
    const audio=audioContext;
    if(audio.state==='suspended')audio.resume().catch(()=>{});
    const notes={start:[262,392,523],win:[523,659,784,1047],lose:[330,262]}[kind];
    const start=audio.currentTime;
    notes.forEach((hz,i)=>{
      const voice=audio.createOscillator(), envelope=audio.createGain(), time=start+i*.035;
      voice.type=i%2?'sine':'triangle';voice.frequency.value=hz;
      envelope.gain.setValueAtTime(.0001,time);
      envelope.gain.exponentialRampToValueAtTime(.055,time+.016);
      envelope.gain.exponentialRampToValueAtTime(.0001,time+.24);
      voice.connect(envelope).connect(audio.destination);
      voice.start(time);voice.stop(time+.25);
    });
  }catch{}
}
function soundButton(){
  const control=button(soundOn?'Звук включён':'Звук выключен',()=>{
    soundOn=!soundOn;
    control.textContent=soundOn?'Звук включён':'Звук выключен';
    control.setAttribute('aria-pressed',String(soundOn));
    if(soundOn)playChime('start');
  },'sound-button');
  control.setAttribute('aria-pressed',String(soundOn));
  return control;
}
const wheel=[0,32,15,19,4,21,2,25,17,34,6,27,13,36,11,30,8,23,10,5,24,16,33,1,20,14,31,9,22,18,29,7,28,12,35,3,26];
const redNumbers=new Set([1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36]);
const wheelColor=n=>n===0?'zero':redNumbers.has(n)?'red':'black';
const rouletteBets=[['red','Красное',2],['black','Чёрное',2],['zero','Зеро',36]];
const diceBets=[['low','Сумма 2–6',2],['seven','Ровно 7',5],['high','Сумма 8–12',2]];
function rollTable(mode,bet){
  if(mode==='roulette'){
    const index=randomBelow(wheel.length), n=wheel[index];
    return {index,values:[n],payout:wheelColor(n)===bet[0]?spinCost*bet[2]:0};
  }
  const values=[1+randomBelow(6),1+randomBelow(6)];
  const sum=values[0]+values[1];
  return {values,payout:(sum<7?'low':sum===7?'seven':'high')===bet[0]?spinCost*bet[2]:0};
}
function renderTableGame(mode){
  const roulette=mode==='roulette', round=tableGame;
  const panel=el('section','','slot-machine festive-table');
  const account=el('div','','slot-account'), amount=el('strong',dollars(round.balance));
  amount.setAttribute('aria-live','polite');
  account.append(el('span','Демо-баланс'),amount);
  const scene=el('div','',roulette?'roulette-scene':'dice-scene');
  const artifact=el('div','',roulette?'roulette-wheel':'dice-pair');
  scene.append(artifact);
  const readout=el('div','','table-readout');
  const result=el('p',round.result||' ','slot-result');
  result.setAttribute('role','status');
  const choices=el('div','','felt-bets');
  let choiceButtons=[];
  const spin=button(roulette?'Крутить · '+dollars(spinCost):'Бросить · '+dollars(spinCost),()=>{
    if(round.busy||!round.bet||round.balance<spinCost)return;
    round.busy=true;round.balance-=spinCost;
    playChime('start');sync();
    result.textContent=roulette?'Колесо крутится…':'Кости брошены…';
    const outcome=rollTable(mode,round.bet);
    if(roulette){
      const offset=outcome.index*360/wheel.length;
      round.angle+=720+(360-offset-round.angle%360+360)%360;
      artifact.style.transform='rotate('+round.angle+'deg)';
    }else artifact.classList.add('tumbling');
    setTimeout(()=>{
      if(tableGame!==round||game!==mode)return;
      round.busy=false;round.roll=outcome;round.balance+=outcome.payout;
      round.result=outcome.payout?'Выплата '+dollars(outcome.payout):
        round.balance<spinCost?'Зайдите во вкладку снова, чтобы пополнить демо-баланс.':'Ставка не сыграла.';
      result.textContent=round.result;
      artifact.classList.remove('tumbling');
      showOutcome();sync();playChime(outcome.payout?'win':'lose');
    },matchMedia('(prefers-reduced-motion: reduce)').matches?0:roulette?850:500);
  },'spin-button');
  for(const bet of roulette?rouletteBets:diceBets){
    const option=button(bet[1]+' ×'+bet[2],()=>{
      if(round.busy)return;
      round.bet=bet;sync();
    },'bet-choice '+bet[0]);
    choiceButtons.push([option,bet]);
    choices.append(option);
  }
  function sync(){
    amount.textContent=dollars(round.balance);
    spin.disabled=round.busy||!round.bet||round.balance<spinCost;
    for(const [control,bet] of choiceButtons){
      control.disabled=round.busy;
      control.setAttribute('aria-pressed',String(round.bet===bet));
    }
  }
  function showOutcome(){
    if(roulette){
      readout.textContent=round.roll?String(round.roll.values[0]):'—';
      readout.dataset.color=round.roll?wheelColor(round.roll.values[0]):'';
    }else{
      const values=round.roll?.values||[1,6];
      artifact.replaceChildren(...values.map(n=>{
        const face=el('span','⚀⚁⚂⚃⚄⚅'[n-1],'die');
        face.setAttribute('aria-label',String(n));
        return face;
      }));
      readout.textContent=round.roll?'Сумма: '+(values[0]+values[1]):' ';
    }
  }
  if(roulette){
    const step=360/wheel.length;
    const stops=wheel.map((n,i)=>({zero:'#136249',red:'#a92432',black:'#191719'}[wheelColor(n)])+
      ' '+i*step+'deg '+(i+1)*step+'deg');
    artifact.style.backgroundImage='conic-gradient(from '+(-step/2)+'deg,'+stops.join(',')+')';
    artifact.style.transform='rotate('+round.angle+'deg)';
  }
  showOutcome();sync();
  panel.append(el('h2',roulette?'Рулетка':'Игральные кости'),soundButton(),account,scene,readout,choices,spin,result,
    el('p','Виртуальные доллары для игры. При новом входе во вкладку баланс снова $1 000.','slot-note'));
  root.append(panel);
}
function renderCasino(){
  const machine=el('section','','slot-machine');
  root.append(machine);
  const title=el('h2','Однорукий бандит');
  const account=el('div','','slot-account');
  const amount=el('strong',dollars(slot.balance));
  amount.setAttribute('aria-live','polite');
  account.append(el('span','Демо-баланс'),amount);
  const cabinet=el('div','','slot-cabinet');
  const lamp=el('div','','cabinet-lamp');
  lamp.setAttribute('aria-hidden','true');
  const reels=el('div','','slot-reels');
  reels.setAttribute('aria-label','Барабаны');
  const reelNodes=slot.reels.map((_,i)=>{
    const reel=el('div','','slot-reel');
    reel.style.setProperty('--reel-delay',i*75+'ms');
    reels.append(reel);
    return reel;
  });
  function showReels(){
    slot.reels.forEach((value,i)=>{
      const [glyph,label]=slotSymbols[value];
      reelNodes[i].textContent=glyph;
      reelNodes[i].setAttribute('aria-label',label);
      reelNodes[i].classList.toggle('slot-red',[1,2,5].includes(value));
    });
  }
  showReels();
  const result=el('p',slot.result||' ','slot-result');
  result.setAttribute('role','status');
  const spin=button(slot.balance<spinCost?'Баланс закончился':'Крутить · '+dollars(spinCost),()=>{
    const round=slot;
    if(round.busy||round.balance<spinCost)return;
    round.busy=true;
    round.balance-=spinCost;
    playChime('start');
    amount.textContent=dollars(round.balance);
    spin.disabled=true;lever.disabled=true;
    result.textContent='Барабаны крутятся…';
    reels.classList.add('spinning');
    const next=Array.from({length:3},()=>randomBelow(slotSymbols.length));
    const payout=slotPayout(next);
    setTimeout(()=>{
      if(slot!==round||game!=='casino')return;
      round.reels=next;
      round.balance+=payout;
      round.result=payout?'Выплата '+dollars(payout):
        round.balance<spinCost?'Для нового демо-баланса зайдите во вкладку снова.':'Попробуйте ещё раз.';
      round.busy=false;
      playChime(payout?'win':'lose');
      reels.classList.remove('spinning');
      showReels();
      amount.textContent=dollars(round.balance);
      result.textContent=round.result;
      spin.disabled=round.balance<spinCost;lever.disabled=spin.disabled;
      if(spin.disabled)spin.textContent='Баланс закончился';
    },matchMedia('(prefers-reduced-motion: reduce)').matches?0:500);
  },'spin-button',slot.busy||slot.balance<spinCost);
  const lever=button('',()=>spin.click(),'slot-lever',spin.disabled);
  lever.setAttribute('aria-label','Потянуть рычаг');
  cabinet.append(lamp,reels,lever);
  const paytable=el('details','','slot-paytable');
  paytable.append(el('summary','Выплаты'),el('p','Пара — $35. Три масти одного вида — $200. Три BAR — $300. Три семёрки — $500.'));
  machine.append(title,soundButton(),account,cabinet,spin,result,paytable,el('p','Виртуальные доллары для игры. При новом входе во вкладку баланс снова $1 000.','slot-note'));
}
function renderLobby(){
  const panel=el('div','','panel');
  root.append(panel);
  panel.append(el('h2','Игроки онлайн'));
  if(!state){
    if(!cardsApiOrigin&&!local){
      panel.append(el('p','Онлайн-игры появятся после подключения сервера. Косынка уже доступна.'));
    }else if(!inTelegram&&local){
      const name=document.createElement('input');name.placeholder='Имя игрока';name.maxLength=40;
      name.setAttribute('aria-label','Имя игрока');
      panel.append(name,button('Войти для теста',()=>request('guest',{name:name.value})));
    }else panel.append(el('p',lobbyError||(inTelegram?'Подключаемся к Telegram…':'Откройте Trust Music через @trust_music_bot.')));
    return;
  }
  if(lobbyError)panel.append(el('p',lobbyError));
  if(!state.online.length)panel.append(el('p','Сейчас нет свободных игроков.','muted'));
  for(const p of state.online){
    const row=el('div','','row spread person');
    row.append(el('span',p.name),button('Пригласить',()=>request('invite',{target:p.id,game}),'',state.pending.length>0||Boolean(state.match&&!state.match.done)));
    panel.append(row);
  }
  for(const i of state.pending)panel.append(el('p','Ждём ответ: '+i.to.name+' · '+modes[i.game]));
  for(const i of state.invites){
    const row=el('div','','row person');
    row.append(el('span',i.from.name+' · '+modes[i.game]),button('Принять',()=>request('accept',{id:i.id})),
      button('Отклонить',()=>request('decline',{id:i.id})));
    panel.append(row);
  }
  if(state.match&&!state.match.done)panel.append(button('Вернуться к партии',()=>{game=state.match.game;render();}));
}
function renderMatch(m){
  const panel=el('div','','felt match-felt'), table=el('div','','cards'), hand=el('div','','hand'), actions=el('div','','row actions');
  if(handMatch!==m.id){handMatch=m.id;handPage=0;}
  const cards=m.game==='durak'?[...m.hand].sort((a,b)=>suit(a)-suit(b)||rank(a)-rank(b)):m.hand;
  const pageCount=Math.max(1,Math.ceil(cards.length/handPageSize));
  handPage=Math.min(handPage,pageCount-1);
  const visibleCards=cards.slice(handPage*handPageSize,(handPage+1)*handPageSize);
  root.append(panel);
  panel.append(el('h2',modes[m.game]+' · '+m.opponent),
    el('p',m.done?(m.winner===null?'Ничья':m.winner?'Вы выиграли':'Соперник выиграл'):'Карт у соперника: '+m.otherCount));
  if(m.game==='durak'){
    panel.append(el('p','Козырь '+cardName(m.trump).slice(-1)+' · Колода: '+m.stock));
    const open=m.table.some(pair=>pair[1]===null);
    const legal=m.legal||Object.fromEntries(m.hand.map(c=>[c,m.attacking?(!open?[-1]:[]):m.table.flatMap(([x,y],i)=>{
      if(y!==null)return [];
      const same=suit(c)===suit(x);
      return (same?rank(c)>rank(x):suit(c)===suit(m.trump))?[i]:[];
    })]));
    const tableKey=m.id+':'+m.rev;
    const animate=renderedMove!==tableKey;
    renderedMove=tableKey;
    if(!m.done)panel.append(el('p',m.taking?
      (m.attacking?'Соперник забирает. Можно подкинуть.':'Вы забираете. Соперник может подкинуть.'):
      m.attacking?'Нажмите карту или перетащите её на стол.':
      open?'Отбейте карту или заберите стол.':'Ход соперника.'));
    table.classList.add('table-area');
    table.dataset.table='1';
    if(!m.table.length)table.append(el('span','Положите сюда карту','table-hint'));
    function play(c,target){
      const targets=legal[c]||[];
      const position=m.attacking?-1:target??(targets.length===1?targets[0]:null);
      if(!targets.includes(position)){
        if(targets.length>1&&position===null){defenseCard=c;render();}
        return;
      }
      movingCard=c;
      send(m,'play',{card:c,target:position});
    }
    m.table.forEach((pair,index)=>{
      const wrap=el('div','','pair');
      wrap.dataset.target=String(index);
      pair.forEach((c,j)=>{
        if(c===null&&j===1)return;
        const eligible=j===0&&pair[1]===null&&defenseCard!==null&&legal[defenseCard]?.includes(index);
        const item=card(c,eligible?()=>play(defenseCard,index):null);
        if(eligible)item.classList.add('drop-choice');
        if(animate&&c===movingCard)item.classList.add('card-arrival');
        wrap.append(item);
      });
      table.append(wrap);
    });
    if(animate)movingCard=null;
    for(const c of visibleCards){
      const playable=!m.done&&Boolean(legal[c]?.length);
      const item=card(c,playable?()=>play(c):null,defenseCard===c);
      if(playable)dragCard(item,target=>{
        const area=target?.closest('[data-table]');
        if(!area)return;
        const pair=target.closest('[data-target]');
        play(c,pair?Number(pair.dataset.target):null);
      });
      hand.append(item);
    }
    if(!m.done&&m.attacking&&m.table.length&&(m.taking||!open))actions.append(button(m.taking?'Закончить':'Бито',()=>send(m,'pass')));
    if(!m.done&&!m.attacking&&open&&!m.taking)actions.append(button('Взять',()=>send(m,'take')));
  }else if(m.game==='poker'){
    panel.append(el('p',m.done?'Карты соперника':m.ready?'Ждём соперника':'Выберите до трёх карт для обмена'));
    for(const c of m.otherHand)table.append(card(c));
    function toggle(c){
      if(selected.has(c))selected.delete(c);
      else if(selected.size<3)selected.add(c);
      render();
    }
    if(!m.done&&!m.ready){
      table.classList.add('table-area');
      table.dataset.exchange='1';
      table.append(el('span',selected.size?'На обмен: '+selected.size:'Перетащите до трёх карт для обмена','table-hint'));
    }
    for(const c of visibleCards){
      const playable=!m.done&&!m.ready;
      const item=card(c,playable?()=>toggle(c):null,selected.has(c));
      if(playable)dragCard(item,target=>{
        if(target?.closest('[data-exchange]')&&!selected.has(c))toggle(c);
      });
      hand.append(item);
    }
    if(!m.done&&!m.ready)actions.append(button(selected.size?'Обменять '+selected.size:'Оставить карты',async()=>{
      await send(m,'draw',{cards:[...selected]});
      if(state?.match?.ready){selected.clear();render();}
    }));
  }else{
    panel.append(el('p','Ваших карт: '+m.myCount));
    if(m.table.length)table.append(...m.table[0].map(c=>card(c)));
    if(!m.done)actions.append(button(m.ready?'Ждём соперника':'Открыть карту',()=>send(m,'flip'),'',m.ready));
  }
  if(table.childNodes.length)panel.append(table);
  if(hand.childNodes.length){
    const tools=el('div','','hand-tools');
    tools.append(el('span','Ваши карты · '+cards.length));
    if(pageCount>1){
      const pagination=el('div','','hand-pages');
      const prev=button('‹',()=>{handPage--;render();},'',handPage===0);
      const next=button('›',()=>{handPage++;render();},'',handPage===pageCount-1);
      prev.setAttribute('aria-label','Предыдущие карты');
      next.setAttribute('aria-label','Следующие карты');
      pagination.append(prev,el('span',(handPage+1)+' / '+pageCount),next);
      tools.append(pagination);
    }
    panel.append(tools,hand);
  }
  actions.append(m.done?button('В лобби',()=>{closed=m.id;render();}):button('Сдаться',()=>{
    if(confirm('Завершить партию и засчитать поражение?'))send(m,'resign');
  }));
  panel.append(actions);
}
function deal(){
  const stock=Array.from({length:52},(_,i)=>i);
  for(let i=51;i>0;i--){
    const j=Math.floor(Math.random()*(i+1));[stock[i],stock[j]]=[stock[j],stock[i]];
  }
  solitaire={stock,waste:[],homes:[[],[],[],[]],columns:Array.from({length:7},(_,i)=>
    Array.from({length:i+1},(_,j)=>({c:stock.pop(),up:j===i})))};
  writeSaved('solitaire-v1',solitaire);
  source=null;
}
function soloCards(from){
  const s=solitaire;
  if(from.type==='waste')return s.waste.slice(-1);
  if(from.type==='home')return s.homes[from.index].slice(-1);
  return s.columns[from.column].slice(from.index).map(x=>x.c);
}
function soloLegal(from,type,index){
  if(!from)return false;
  const cards=soloCards(from),c=cards[0];
  if(c===undefined)return false;
  if(type==='home'){
    const top=solitaire.homes[index].at(-1);
    return from.type!=='home'&&cards.length===1&&suit(c)===index&&soloRank(c)===(top===undefined?0:soloRank(top)+1);
  }
  if(from.type==='column'&&from.column===index)return false;
  const top=solitaire.columns[index].at(-1);
  return top?top.up&&red(c)!==red(top.c)&&soloRank(c)===soloRank(top.c)-1:soloRank(c)===12;
}
function soloMove(type,index){
  if(!soloLegal(source,type,index))return false;
  const s=solitaire,cards=soloCards(source);
  if(type==='home')s.homes[index].push(cards[0]);
  else s.columns[index].push(...cards.map(c=>({c,up:true})));
  if(source.type==='waste')s.waste.pop();
  else if(source.type==='home')s.homes[source.index].pop();
  else{
    const column=s.columns[source.column];
    column.splice(source.index);
    if(column.length)column.at(-1).up=true;
  }
  source=null;writeSaved('solitaire-v1',solitaire);render();return true;
}
function renderSolo(){
  if(!solitaire)deal();
  const s=solitaire, panel=el('div','','felt solo-felt'), top=el('div','','solo-top'),
    cols=el('div','','piles'), homes=el('div','','solo-homes');
  root.append(panel);
  const hint=el('p',s.homes.every(p=>p.length===13)?'Пасьянс сошёлся!':
    (source?'Коснитесь подсвеченного места.':'Коснитесь карты или перетащите её.'),'solo-hint');
  hint.setAttribute('aria-live','polite');
  panel.append(el('h2','Косынка'),hint);
  function select(from){
    source=source&&from.type===source.type&&from.column===source.column&&from.index===source.index?null:from;
    render();
  }
  function tapTarget(type,index){
    if(soloMove(type,index))return;
    if(source)hint.textContent='Сюда эту карту положить нельзя.';
  }
  function bindDrag(item,from,stack){
    let highlighted;
    dragCard(item,target=>{
      const landing=target?.closest('[data-solo]');
      const previous=source;
      if(!landing)return;
      source=from;
      if(!soloMove(landing.dataset.solo,Number(landing.dataset.index))){
        source=previous;
        hint.textContent='Сюда эту карту положить нельзя.';
      }
    },{
      stack,
      onHover(target){
        const slot=target?.closest('[data-solo]');
        const next=slot&&soloLegal(from,slot.dataset.solo,Number(slot.dataset.index))?slot:null;
        if(next===highlighted)return;
        highlighted?.classList.remove('solo-hover');
        highlighted=next;
        highlighted?.classList.add('solo-hover');
      }
    });
  }
  top.append(button(s.stock.length?'Колода · '+s.stock.length:'Перевернуть',()=>{
    if(s.stock.length)s.waste.push(s.stock.pop());else s.stock=s.waste.splice(0).reverse();
    writeSaved('solitaire-v1',solitaire);source=null;render();
  },'',!s.stock.length&&!s.waste.length));
  const wasteSlot=el('div','','solo-waste');
  if(s.waste.length){
    const from={type:'waste'}, waste=card(s.waste.at(-1),()=>select(from),source?.type==='waste');
    bindDrag(waste,from);
    wasteSlot.append(waste);
  }
  top.append(wasteSlot);
  s.homes.forEach((home,i)=>{
    const from={type:'home',index:i};
    const slot=el('div','','solo-home');
    slot.dataset.solo='home';slot.dataset.index=i;
    const picked=source?.type==='home'&&source.index===i;
    const face=home.length?card(home.at(-1),()=>{
      if(source&&!picked)tapTarget('home',i);else select(from);
    },picked):button(['♠','♥','♣','♦'][i],()=>tapTarget('home',i),'card placeholder');
    if(home.length)bindDrag(face,from);
    if(soloLegal(source,'home',i))slot.classList.add('solo-target');
    slot.append(face);homes.append(slot);
  });
  s.columns.forEach((column,i)=>{
    const pile=el('div','','pile');
    pile.dataset.solo='column';pile.dataset.index=i;
    pile.style.setProperty('--stack-count',Math.max(1,column.length-1));
    if(soloLegal(source,'column',i))pile.classList.add('solo-target');
    if(!column.length)pile.append(button('＋',()=>tapTarget('column',i),'card placeholder'));
    column.forEach(({c,up},j)=>{
      const from={type:'column',column:i,index:j};
      const picked=source?.type==='column'&&source.column===i&&source.index===j;
      const item=up?card(c,()=>{
        if(source&&!(source.type==='column'&&source.column===i))tapTarget('column',i);
        else select(from);
      },picked):card(null);
      item.style.setProperty('--card-position',j);
      if(up)bindDrag(item,from,()=>Array.from(pile.children).slice(j));
      pile.append(item);
    });
    pile.addEventListener('click',e=>{if(!e.target.closest('button'))tapTarget('column',i);});
    cols.append(pile);
  });
  const tools=el('div','','row actions');
  tools.append(button('Новая раскладка',()=>{deal();render();}),
    button('Снять выбор',()=>{source=null;render();},'',!source));
  panel.append(top,homes,cols,tools);
}
render();
schedulePoll();
