import http from 'node:http';
import {createHmac,randomUUID,timingSafeEqual} from 'node:crypto';
import {readFileSync,writeFileSync,renameSync} from 'node:fs';
import {start,move,view} from './games.mjs';
import {handleCoop} from './coop.mjs';
import {handleFight} from './fight.mjs';

const token=process.env.BOT_TOKEN;
const demo=process.env.CARDS_DEMO==='1';
if(!token&&!demo)throw new Error('Set BOT_TOKEN or enable CARDS_DEMO for local testing.');
const file=process.env.CARDS_STATE||'cards-state.json';
let state={matches:{},invites:{}};
try{state=JSON.parse(readFileSync(file,'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;}
const online=new Map(), guests=new Map(), listeners=new Set();
const modes=['durak','poker','war'];
const frontendOrigin='https://seniamarushev-tech.github.io';
function verify(raw){
  const params=new URLSearchParams(raw);
  const hash=params.get('hash'), age=Date.now()/1000-Number(params.get('auth_date'));
  if(!token||!hash||!/^[a-f0-9]{64}$/.test(hash)||!Number.isFinite(age)||age< -60||age>86400)return;
  params.delete('hash');params.sort();
  const secret=createHmac('sha256','WebAppData').update(token).digest();
  const digest=createHmac('sha256',secret).update([...params].map(([k,v])=>k+'='+v).join('\n')).digest();
  if(!timingSafeEqual(digest,Buffer.from(hash,'hex')))return;
  try{
    const u=JSON.parse(params.get('user'));
    if(Number.isSafeInteger(u.id)&&u.id>0)return {id:String(u.id),name:[u.first_name,u.last_name].filter(Boolean).join(' ').slice(0,60)||'Игрок'};
  }catch{}
}
function persist(next){
  writeFileSync(file+'.tmp',JSON.stringify(next),{mode:0o600});
  renameSync(file+'.tmp',file);
  state=next;
}
const assets=new Map([
  ['/cards/',['index.html','text/html']],
  ['/fight/',['../fight/index.html','text/html']],
  ['/fight/ui.js',['../fight/ui.js','text/javascript']],
  ['/fight/engine.js',['../fight/engine.js','text/javascript']],
  ['/fight/art.js',['../fight/art.js','text/javascript']],
  ['/fight/fight.css',['../fight/fight.css','text/css']],
  ['/fight/arena.webp',['../fight/arena.webp','image/webp']],
  ['/coop/',['../coop/index.html','text/html']],
  ['/coop/ui.js',['../coop/ui.js','text/javascript']],
  ['/coop/style.css',['../coop/style.css','text/css']],
  ['/coop/noir.webp',['../coop/noir.webp','image/webp']],
  ['/cards/config.js',['config.js','text/javascript']],
  ['/cards/classic-deck.svg',['classic-deck.svg','image/svg+xml']],
  ['/cards/ui.js',['ui.js','text/javascript']],['/cards/style.css',['style.css','text/css']]
]);
const fresh=(id,now)=>online.has(id)&&now-online.get(id).seen<18000;
const active=(db,id)=>Object.values(db.matches).find(m=>!m.state.done&&m.players.some(p=>p.id===id));
function snapshot(user,now){
  const matches=Object.values(state.matches).filter(m=>m.players.some(p=>p.id===user.id));
  const match=matches.findLast(m=>!m.state.done)||matches.at(-1);
  const inbox=Object.values(state.invites).filter(i=>now-i.time<60000);
  const busy=new Set(Object.values(state.matches).filter(m=>!m.state.done).flatMap(m=>m.players.map(p=>p.id)));
  return {me:user,online:[...online.values()].filter(p=>p.id!==user.id&&fresh(p.id,now)&&!busy.has(p.id)).map(({id,name})=>({id,name})),
    invites:inbox.filter(i=>i.to.id===user.id),pending:inbox.filter(i=>i.from.id===user.id),
    match:match&&{id:match.id,rev:match.rev,opponent:match.players.find(p=>p.id!==user.id).name,
      ...view(match.state,match.players.findIndex(p=>p.id===user.id))}};
}
async function body(req){
  let raw='';
  for await(const part of req){raw+=part;if(raw.length>8192)throw new Error('Слишком большой запрос');}
  const parsed=JSON.parse(raw);
  if(!parsed||typeof parsed!=='object')throw new Error('Некорректный запрос');
  return parsed;
}
const server=http.createServer(async(req,res)=>{
  const reply=(status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data));};
  try{
    const path=new URL(req.url,'http://localhost').pathname;
    if(req.method==='GET'&&path==='/health')return reply(200,{ok:true,release:process.env.RENDER_GIT_COMMIT});
    const coop=path==='/coop/api';
    const fight=path==='/fight/api';
    if((coop||fight||path==='/cards/api')&&req.headers.origin===frontendOrigin){
      res.setHeader('Access-Control-Allow-Origin',frontendOrigin);
      res.setHeader('Vary','Origin');
      if(req.method==='OPTIONS'){
        res.writeHead(204,{'Access-Control-Allow-Methods':'POST','Access-Control-Allow-Headers':'Content-Type'});
        return res.end();
      }
    }
    if(path==='/cards'){res.writeHead(308,{Location:'/cards/'});return res.end();}
    if(req.method==='GET'&&assets.has(path)){
      const [name,type]=assets.get(path);
      res.writeHead(200,{'Content-Type':type+(type.startsWith('image/')?'':'; charset=utf-8'),'X-Content-Type-Options':'nosniff'});
      return res.end(readFileSync(new URL('./'+name,import.meta.url)));
    }
    if(req.method!=='POST'||path!=='/cards/api'&&!coop&&!fight)return reply(404,{error:'Страница отсутствует'});
    const input=await body(req);
    const now=Date.now();
    let user=verify(input.init);
    if(!user&&demo){
      if(input.op==='guest'&&typeof input.name==='string'&&input.name.trim()){
        const guest=randomUUID();
        guests.set(guest,{id:guest,name:input.name.trim().slice(0,40)});
        return reply(200,{guest});
      }
      user=guests.get(input.guest);
    }
    if(!user)return reply(401,{error:'Откройте приложение через @trust_music_bot'});
    if(fight){const [status,data]=handleFight(user,input,now);return reply(status,data);}
    if(coop){const [status,data]=handleCoop(state,user,input,now,persist);return reply(status,data);}
    for(const [id,p] of online)if(now-p.seen>18000)online.delete(id);
    online.set(user.id,{...user,seen:now});
    if(input.op==='state'){
      for(const listener of listeners)listener();
      const send=()=>{
        const data=snapshot(user,Date.now());
        if(JSON.stringify(data)===input.since)return false;
        reply(200,data);
        return true;
      };
      if(send())return;
      const notify=()=>{if(send())cleanup();};
      const timer=setTimeout(()=>{cleanup();reply(200,snapshot(user,Date.now()));},7500);
      const cleanup=()=>{clearTimeout(timer);listeners.delete(notify);};
      listeners.add(notify);
      res.once('close',cleanup);
      return;
    }
    const next=structuredClone(state);
    for(const [id,i] of Object.entries(next.invites))if(now-i.time>=60000)delete next.invites[id];
    if(input.op==='invite'){
      const to=online.get(input.target);
      if(!modes.includes(input.game)||!to||to.id===user.id||active(next,to.id)||active(next,user.id))
        return reply(409,{error:'Игрок сейчас недоступен'});
      if(Object.values(next.invites).some(i=>i.from.id===user.id))
        return reply(409,{error:'У вас уже есть активное приглашение'});
      const id=randomUUID();
      next.invites[id]={id,from:user,to:{id:to.id,name:to.name},game:input.game,time:now};
    }else if(input.op==='accept'||input.op==='decline'){
      const i=Object.hasOwn(next.invites,input.id)&&next.invites[input.id];
      if(!i||i.to.id!==user.id)return reply(409,{error:'Приглашение истекло'});
      if(input.op==='accept'){
        if(!fresh(i.from.id,now)||active(next,i.from.id)||active(next,user.id))return reply(409,{error:'Игрок сейчас недоступен'});
        const id=randomUUID();
        const gameState=start(i.game,next.lastDurakTrumpSuit);
        if(i.game==='durak')next.lastDurakTrumpSuit=Math.floor(gameState.trump/13);
        next.matches[id]={id,rev:0,players:[i.from,user],state:gameState};
        for(const [key,item] of Object.entries(next.invites))
          if([i.from.id,user.id].some(p=>[item.from.id,item.to.id].includes(p)))delete next.invites[key];
      }
      delete next.invites[input.id];
    }else if(input.op==='move'){
      const match=Object.hasOwn(next.matches,input.id)&&next.matches[input.id];
      const p=match?match.players.findIndex(x=>x.id===user.id):-1;
      const simultaneous=p>=0&&input.rev===match.rev-1&&(
        (match.state.game==='poker'&&input.action==='draw'||match.state.game==='war'&&input.action==='flip')
        &&!match.state.ready[p]&&match.state.ready[1-p]
      );
      if(p<0||(input.rev!==match.rev&&!simultaneous)||!move(match.state,p,input))
        return reply(409,{error:'Этот ход сейчас недоступен'});
      match.rev++;
    }else return reply(400,{error:'Неизвестное действие'});
    persist(next);
    for(const listener of listeners)listener();
    return reply(200,snapshot(user,now));
  }catch(e){
    if(e instanceof SyntaxError||e.message==='Некорректный запрос'||e.message==='Слишком большой запрос')return reply(400,{error:'Некорректный запрос'});
    console.error(e);
    return reply(500,{error:'Сервер временно недоступен'});
  }
});
server.listen(Number(process.env.PORT||3000),process.env.HOST||(demo?'127.0.0.1':'0.0.0.0'));
