import {randomBytes} from 'node:crypto';
import {act,begin,createMatch,tick} from '../fight/engine.js';

const idle={axis:0,guard:false};
const rooms=new Map();
const timeout=30*60*1000;
const moves=new Set(['jab','cross','kick','dodge']);
const initialSlot=user=>({user,input:idle,touched:0,ready:false});
function advance(room,now){
  const elapsed=Math.min(1000,Math.max(0,now-room.frame))/1000;
  room.frame=now;
  const inputs=room.players.map(p=>now-p.touched<650?p.input:idle);
  if(room.players.length!==2)return;
  for(let t=elapsed;t>0;){
    const dt=Math.min(.025,t);
    room.events.push(...tick(room.match,dt,inputs[0],0,Math.random,inputs[1]).map(e=>({...e,id:++room.eventId})));
    t-=dt;
  }
  room.events=room.events.slice(-20);
}
const timer=setInterval(()=>{
  const now=Date.now();
  for(const [code,room] of rooms){
    if(now-room.touched>timeout)rooms.delete(code);
    else if(room.match.phase==='fight')advance(room,now);
  }
},25);
timer.unref();
function enter(room,user,now){
  let side=room.players.findIndex(p=>p.user.id===user.id);
  if(side<0&&room.players.length<2){
    room.players.push(initialSlot(user));side=1;
    room.frame=now;begin(room.match);
  }
  return side;
}
export function handleFight(user,input,now){
  const code=typeof input.code==='string'?input.code.trim().toUpperCase():'';
  let room=rooms.get(code);
  if(input.op==='create'){
    if(rooms.size>=200)return [503,{error:'Сервер занят. Попробуйте чуть позже.'}];
    const existing=[...rooms.values()].find(r=>r.players[0].user.id===user.id&&r.players.length===1);
    if(existing)room=existing;
    else{
      let id;
      do{id=randomBytes(3).toString('hex').toUpperCase();}while(rooms.has(id));
      room={code:id,match:createMatch(),players:[initialSlot(user)],touched:now,frame:now,events:[],eventId:0,seq:0};
      rooms.set(id,room);
    }
  }
  if(!room)return [404,{error:'Комната не найдена или закрыта.'}];
  const side=input.op==='join'?enter(room,user,now):room.players.findIndex(p=>p.user.id===user.id);
  if(side<0)return [403,{error:input.op==='join'?'В комнате уже два игрока.':'Войдите в комнату.'}];
  const player=room.players[side];
  room.touched=now;
  if(input.op==='play'){
    const axis=Number.isFinite(input.axis)?Math.min(1,Math.max(-1,input.axis)):0;
    player.input={axis,guard:input.guard===true};player.touched=now;
    if(input.round===room.match.round&&moves.has(input.move))act(room.match,side,input.move);
  }else if(input.op==='ready'){
    if(room.players.length===2&&['roundOver','matchOver'].includes(room.match.phase)&&input.seq===room.seq){
      player.ready=true;
      if(room.players.every(p=>p.ready)){
        if(room.match.phase==='matchOver')room.match=createMatch();
        for(const p of room.players){p.ready=false;p.input=idle;}
        room.frame=now;room.seq++;begin(room.match);
      }
    }
  }else if(!['create','join','state'].includes(input.op))return [400,{error:'Неизвестное действие.'}];
  const recent=typeof input.event==='number'?room.events.filter(e=>e.id>input.event):[];
  return [200,{match:room.match,side,code:room.code,ready:player.ready,seq:room.seq,event:room.eventId,events:recent,
    players:room.players.map(p=>p.user.name)}];
}
