import {randomBytes} from 'node:crypto';

export const levels=[
  ['#########','#A..K..E#','#.###.#.#','#B.....E#','#########'],
  ['#########','#A.P#K.E#','#...G...#','#B..#P.E#','#########'],
  ['###########','#A...#K..E#','#.##.#.##.#','#B.P.G.P.E#','###########'],
  ['###########','#A.P#..K.E#','#.#.G.##..#','#B..#P.G.E#','#...#.....#','###########']
];
const directions={up:[0,-1],down:[0,1],left:[-1,0],right:[1,0]};
const lifetime=12*60*60*1000;
const same=(a,b)=>a[0]===b[0]&&a[1]===b[1];
function find(board,symbol){
  const y=board.findIndex(row=>row.includes(symbol));
  return [board[y].indexOf(symbol),y];
}
function reset(room){
  const board=levels[room.level];
  room.positions=[find(board,'A'),find(board,'B')];
  room.key=false;
}
export function step(room,player,direction){
  if(room.done||room.players.length!==2||!Object.hasOwn(directions,direction))return false;
  const board=levels[room.level], [dx,dy]=directions[direction];
  const [x,y]=room.positions[player], at=[x+dx,y+dy], other=room.positions[1-player];
  const tile=board[at[1]]?.[at[0]];
  if(!tile||tile==='#'||same(at,other)||(tile==='G'&&board[other[1]][other[0]]!=='P'))return false;
  room.positions[player]=at;
  if(tile==='K')room.key=true;
  if(room.key&&room.positions.every(([px,py])=>board[py][px]==='E')){
    if(room.level+1===levels.length)room.done=true;
    else{room.level++;reset(room);}
  }
  return true;
}
export function handleCoop(state,user,input,now,persist){
  const rooms=state.coop||{};
  const code=typeof input.code==='string'?input.code.trim().toUpperCase():'';
  let room=/^[A-F0-9]{6}$/.test(code)&&rooms[code];
  const op=input.op;
  if(op==='create'){
    if(Object.values(rooms).filter(r=>r.players[0].id===user.id&&r.touched>now-lifetime).length>=8)
      return [429,{error:'Слишком много комнат. Откройте уже созданную комнату.'}];
    let id;
    do{id=randomBytes(3).toString('hex').toUpperCase();}while(rooms[id]);
    room={code:id,players:[user],level:0,key:false,positions:[],done:false,touched:now,rev:0};
    reset(room);
  }else{
    if(!room||room.touched<=now-lifetime)return [404,{error:'Комната не найдена или истекла.'}];
    room=structuredClone(room);
    const player=room.players.findIndex(p=>p.id===user.id);
    if(op==='join'){
      if(player<0&&room.players.length>=2)return [409,{error:'В комнате уже два игрока.'}];
      if(player<0){room.players.push(user);room.rev++;}
    }else{
      if(player<0)return [403,{error:'Сначала войдите в комнату.'}];
      if(op==='step'&&input.level===room.level&&step(room,player,input.direction))room.rev++;
      else if(op!=='step'&&op!=='state')return [400,{error:'Неизвестное действие.'}];
    }
  }
  if(op!=='state'&&rooms[room.code]?.rev!==room.rev){
    room.touched=now;
    const kept=Object.fromEntries(Object.entries(rooms).filter(([,r])=>r.touched>now-lifetime));
    persist({...state,coop:{...kept,[room.code]:room}});
  }
  const {positions,key,level,done,rev}=room;
  return [200,{code:room.code,players:room.players.map(p=>p.name),
    you:room.players.findIndex(p=>p.id===user.id),positions,key,level,done,rev,total:levels.length,board:levels[level]}];
}
