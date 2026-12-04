export const attacks={
  jab:{cost:8,range:105,damage:9,wind:.13,time:.32},
  cross:{cost:21,range:117,damage:19,wind:.28,time:.64},
  kick:{cost:25,range:144,damage:16,wind:.34,time:.73}
};
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const fighter=x=>({x,hp:100,energy:100,velocity:0,face:x<480?1:-1,guard:false,act:null,stun:0});
export function createMatch(){
  return {fighters:[fighter(325),fighter(635)],round:1,time:60,wins:[0,0],phase:'ready',result:null,aiTime:.3,ai:{axis:0,guard:false}};
}
export function begin(match){
  if(match.phase==='ready'){match.phase='fight';return;}
  if(match.phase!=='roundOver')return;
  match.round++;
  match.fighters=[fighter(325),fighter(635)];
  match.time=60;match.result=null;match.phase='fight';match.aiTime=.3;match.ai={axis:0,guard:false};
}
export function act(match,index,kind){
  const f=match.fighters[index];
  if(match.phase!=='fight'||f.act||f.stun>0||f.guard)return false;
  const move=kind==='dodge'?{cost:14,time:.31}:Object.hasOwn(attacks,kind)?attacks[kind]:null;
  if(!move||f.energy<move.cost)return false;
  f.energy-=move.cost;
  f.act={kind,t:0,done:false,time:move.time};
  return true;
}
function decide(match,skill,random){
  const [a,b]=match.fighters, d=Math.abs(a.x-b.x);
  const ahead=b.face;
  const r=random();
  match.aiTime=(.18+.23*random())/(.8+skill*.24);
  if(d>132){match.ai={axis:ahead,guard:false};return;}
  if(a.act&&a.act.kind!=='dodge'&&r<.28+skill*.12){
    match.ai={axis:0,guard:true};return;
  }
  if(b.energy<22){match.ai={axis:-ahead,guard:false};return;}
  match.ai={axis:d>98&&r<.6?ahead:r>.87?-ahead:0,guard:false};
  b.guard=false;
  if(random()<.5+skill*.13)act(match,1,d>102?'kick':r>.65?'cross':'jab');
}
function roundEnd(match){
  const [a,b]=match.fighters;
  const winner=a.hp===b.hp?null:a.hp>b.hp?0:1;
  if(winner!==null)match.wins[winner]++;
  const finished=match.round===3||match.wins.some(w=>w===2);
  match.phase=finished?'matchOver':'roundOver';
  match.result={winner,ko:!a.hp||!b.hp};
  return [{kind:'round'}];
}
export function tick(match,dt,player,skill=1,random=Math.random,opponent=null){
  if(match.phase!=='fight')return [];
  match.time=Math.max(0,match.time-dt);
  match.aiTime-=dt;
  if(!opponent&&match.aiTime<=0)decide(match,skill,random);
  const inputs=[player,opponent||match.ai], [a,b]=match.fighters;
  a.face=a.x<=b.x?1:-1;b.face=-a.face;
  for(let i=0;i<2;i++){
    const f=match.fighters[i], input=inputs[i];
    f.stun=Math.max(0,f.stun-dt);
    f.guard=Boolean(input.guard&&!f.act&&f.stun===0&&f.energy>2);
    f.energy=clamp(f.energy+dt*(f.guard?-6:f.act?1:19),0,100);
    f.velocity=f.stun?0:f.act?.kind==='dodge'?-f.face*390:f.act?0:input.axis*(i&&!opponent?142+skill*9:195)*(f.guard?.4:1);
    f.x=clamp(f.x+f.velocity*dt,80,880);
  }
  if(Math.abs(a.x-b.x)<52){
    const mid=(a.x+b.x)/2;
    a.x=clamp(mid-a.face*26,80,880);b.x=clamp(mid+b.face*26,80,880);
  }
  const events=[];
  const strikes=[];
  for(let i=0;i<2;i++){
    const f=match.fighters[i], other=match.fighters[1-i], action=f.act;
    if(!action)continue;
    action.t+=dt;
    const def=attacks[action.kind];
    if(def&&!action.done&&action.t>=def.wind){
      action.done=true;
      if(Math.abs(f.x-other.x)<=def.range&&other.act?.kind!=='dodge'){
        strikes.push({i,kind:action.kind,guard:other.guard,damage:other.guard?Math.max(1,Math.floor(def.damage*.21)):def.damage});
      }
    }
    if(action.t>=action.time)f.act=null;
  }
  for(const strike of strikes){
    const other=match.fighters[1-strike.i];
    other.hp=Math.max(0,other.hp-strike.damage);
    if(strike.guard)other.energy=Math.max(0,other.energy-strike.damage*2);
    else{other.stun=.17;other.act=null;other.x=clamp(other.x-other.face*9,80,880);}
    events.push({kind:strike.guard?'block':'hit',index:strike.i,x:other.x,attack:strike.kind});
  }
  if(match.time<=0||!a.hp||!b.hp)events.push(...roundEnd(match));
  return events;
}
