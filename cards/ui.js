import { cardsApiOrigin } from './config.js';
const tg=window.Telegram?.WebApp;
const local=['localhost','127.0.0.1'].includes(location.hostname);
const initData=tg?.initData||sessionStorage.getItem('trust-cards-init')||'';
const inTelegram=Boolean(initData);
tg?.ready();
tg?.expand();
const modes={durak:'Дурак',poker:'Покер',solitaire:'Косынка',war:'Пьяница'};
const root=document.querySelector('#content');
const notice=document.querySelector('#notice');
let game='durak', state, guest=sessionStorage.getItem('trust-cards-guest');
let selected=new Set(), locked=false, closed=null, solitaire, source;
let lobbyError='';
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
function card(c,call,pressed=false){
  if(!call)return el('span',c===null?'▧':cardName(c),'card '+(c===null?'back':red(c)?'red':''));
  const b=button(cardName(c),call,'card '+(red(c)?'red':''));
  b.setAttribute('aria-pressed',String(pressed));return b;
}
async function request(op,options={}){
  if(locked)return;
  locked=true;
  try{
    const r=await fetch(new URL('/cards/api',cardsApiOrigin||location.origin),{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({op,init:initData,guest,...options})});
    const result=await r.json();
    if(!r.ok){
      if(r.status===401&&guest){guest=null;sessionStorage.removeItem('trust-cards-guest');state=null;}
      throw new Error(result.error);
    }
    const previous=state?.match?.id;
    const wasOffline=Boolean(lobbyError);
    lobbyError='';
    if(op==='guest'){
      guest=result.guest;sessionStorage.setItem('trust-cards-guest',guest);
    }else{
      const changed=wasOffline||JSON.stringify(state)!==JSON.stringify(result);
      state=result;
      document.querySelector('#profile').textContent=state.me.name;
      if(state.match&&!state.match.done&&state.match.id!==previous){
        game=state.match.game;selected.clear();closed=null;
      }
      if(changed&&game!=='solitaire')render();
    }
    if(op!=='state'||wasOffline)notice.textContent='';
  }catch(e){
    if(op==='state'){lobbyError=e.message;if(game!=='solitaire')render();}
    else notice.textContent=e.message;
  }finally{locked=false;}
  if(op==='guest'&&guest)await request('state');
}
function send(m,action,options={}){
  return request('move',{id:m.id,rev:m.rev,action,...options});
}
function render(){
  const tabs=document.querySelector('#modes');
  tabs.replaceChildren(...Object.entries(modes).map(([id,name])=>{
    const item=button(name,()=>{game=id;notice.textContent='';render();});
    item.setAttribute('aria-pressed',String(game===id));
    return item;
  }));
  root.replaceChildren();
  if(game==='solitaire'){renderSolo();return;}
  const m=state?.match;
  if(m&&m.game===game&&(!m.done||closed!==m.id)){renderMatch(m);return;}
  renderLobby();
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
  const panel=el('div','','felt'), table=el('div','','cards'), hand=el('div','','cards'), actions=el('div','','row actions');
  root.append(panel);
  panel.append(el('h2',modes[m.game]+' · '+m.opponent),
    el('p',m.done?(m.winner===null?'Ничья':m.winner?'Вы выиграли':'Соперник выиграл'):'Карт у соперника: '+m.otherCount));
  if(m.game==='durak'){
    panel.append(el('p','Козырь '+cardName(m.trump).slice(-1)+' · Колода: '+m.stock));
    const open=m.table.some(pair=>pair[1]===null);
    if(!m.done)panel.append(el('p',m.attacking?(open?'Соперник отбивается':'Атакуйте или завершите отбой'):(open?'Отбейте карту или заберите стол':'Ход соперника')));
    for(const pair of m.table){
      const wrap=el('div','','pair');wrap.append(...pair.map(c=>card(c)));table.append(wrap);
    }
    for(const c of m.hand)hand.append(card(c,!m.done&&(m.attacking?!open:open)?()=>send(m,'play',{card:c}):null));
    if(!m.done&&m.attacking&&!open&&m.table.length)actions.append(button('Бито',()=>send(m,'pass')));
    if(!m.done&&!m.attacking&&open)actions.append(button('Взять',()=>send(m,'take')));
  }else if(m.game==='poker'){
    panel.append(el('p',m.done?'Карты соперника':m.ready?'Ждём соперника':'Выберите до трёх карт для обмена'));
    for(const c of m.otherHand)table.append(card(c));
    for(const c of m.hand)hand.append(card(c,!m.done&&!m.ready?()=>{
      if(selected.has(c))selected.delete(c);
      else if(selected.size<3)selected.add(c);
      render();
    }:null,selected.has(c)));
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
  if(hand.childNodes.length)panel.append(el('p','Ваши карты'),hand);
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
  source=null;
}
function soloMove(type,index){
  if(!source)return;
  const s=solitaire;
  const from=source.type==='waste'?s.waste:s.columns[source.column];
  const cards=source.type==='waste'?[from.at(-1)]:from.slice(source.index).map(x=>x.c);
  const c=cards[0];
  if(type==='home'){
    const home=s.homes[index];
    if(cards.length!==1||suit(c)!==index||(home.length?soloRank(c)!==soloRank(home.at(-1))+1:soloRank(c)!==0))return;
    home.push(c);
  }else{
    if(source.type==='column'&&source.column===index)return;
    const column=s.columns[index], target=column.at(-1);
    if(target?(!target.up||red(c)===red(target.c)||soloRank(c)!==soloRank(target.c)-1):soloRank(c)!==12)return;
    column.push(...cards.map(c=>({c,up:true})));
  }
  from.splice(from.length-cards.length);
  if(source.type==='column'&&from.length)from.at(-1).up=true;
  source=null;render();
}
function renderSolo(){
  if(!solitaire)deal();
  const s=solitaire, panel=el('div','','felt'), top=el('div','','row'), cols=el('div','','piles');
  root.append(panel);
  panel.append(el('h2','Косынка'),el('p',s.homes.every(p=>p.length===13)?'Пасьянс сошёлся!':'Соберите четыре масти от туза до короля.'));
  top.append(button(s.stock.length?'Колода · '+s.stock.length:'Перевернуть',()=>{
    if(s.stock.length)s.waste.push(s.stock.pop());else s.stock=s.waste.splice(0).reverse();
    source=null;render();
  },'',!s.stock.length&&!s.waste.length));
  if(s.waste.length)top.append(card(s.waste.at(-1),()=>{source=source?.type==='waste'?null:{type:'waste'};render();},source?.type==='waste'));
  const homes=el('div','','row');
  s.homes.forEach((home,i)=>homes.append(home.length?card(home.at(-1),()=>soloMove('home',i)):
    button(['♠','♥','♣','♦'][i],()=>soloMove('home',i),'card placeholder')));
  s.columns.forEach((column,i)=>{
    const pile=el('div','','pile');
    if(!column.length)pile.append(button('＋',()=>soloMove('column',i),'card placeholder'));
    column.forEach(({c,up},j)=>pile.append(up?card(c,()=>{
      if(source&&(source.type==='waste'||source.column!==i)){soloMove('column',i);return;}
      source=source?.column===i&&source.index===j?null:{type:'column',column:i,index:j};render();
    },source?.column===i&&source.index===j):el('span','▧','card back')));
    cols.append(pile);
  });
  const tools=el('div','','row actions');
  tools.append(button('Новая раскладка',()=>{deal();render();}));
  if(source)tools.append(button('Снять выбор',()=>{source=null;render();}));
  panel.append(top,homes,cols,tools);
}
render();
if((cardsApiOrigin||local)&&(inTelegram||guest))request('state');
setInterval(()=>{if((cardsApiOrigin||local)&&(inTelegram||guest))request('state');},2200);
