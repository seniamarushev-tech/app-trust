import {attacks} from './engine.js';
const ink='#201321';
const shade={
  mars:['#f59772','#3c1826','#fe5472','#831c40','#f3c9a1'],
  grey:['#ddb099','#193238','#76d7c7','#1b555f','#a0eadd']
};
function ellipse(ctx,x,y,rx,ry,color){
  ctx.fillStyle=color;ctx.beginPath();ctx.ellipse(x,y,rx,ry,0,0,Math.PI*2);ctx.fill();
}
function polygon(ctx,points,color,outline=false){
  ctx.fillStyle=color;ctx.beginPath();ctx.moveTo(...points[0]);points.slice(1).forEach(p=>ctx.lineTo(...p));ctx.closePath();ctx.fill();
  if(outline){ctx.strokeStyle=ink;ctx.lineWidth=3;ctx.stroke();}
}
function limb(ctx,points,width,color,light){
  const stroke=(w,c)=>{ctx.lineWidth=w;ctx.strokeStyle=c;ctx.beginPath();ctx.moveTo(...points[0]);points.slice(1).forEach(p=>ctx.lineTo(...p));ctx.stroke();};
  stroke(width+6,ink);stroke(width,color);if(light)stroke(Math.max(2,width*.2),light);
}
function body(ctx,f,index,time){
  const [skin,dark,bright,cloth,light]=index?shade.grey:shade.mars;
  const walk=Math.abs(f.velocity)>10?Math.sin(time*16)*13:0;
  const bounce=Math.sin(time*4+index)*2+Math.abs(walk)*.14;
  const action=f.act, def=action&&attacks[action.kind];
  const strike=def?Math.max(0,1-Math.abs(action.t-def.wind)/(def.wind+.08)):0;
  const kick=action?.kind==='kick'?strike:0;
  const punch=action&&['jab','cross'].includes(action.kind)?strike:0;
  const bend=f.stun?-.17:action?.kind==='dodge'?-.26:punch*.15;
  ellipse(ctx,f.x,391,54,10,'#130614b5');
  ctx.save();ctx.translate(f.x,382);ctx.scale(f.face,1);
  if(f.hp===0){ctx.translate(0,-12);ctx.rotate(-1.28);}
  ctx.lineCap='round';ctx.lineJoin='round';
  const hip=[-8,-75-bounce];
  const backFoot=[-38+walk,1], frontFoot=[29-walk+120*kick,-75*kick];
  limb(ctx,[hip,[-27+walk*.35,-36],backFoot],24,dark,cloth);
  limb(ctx,[hip,[12+walk*.35+60*kick,-39-22*kick],frontFoot],25,cloth,bright);
  const shoe=foot=>polygon(ctx,[[foot[0]-13,foot[1]-7],[foot[0]+8,foot[1]-8],[foot[0]+20,foot[1]+1],[foot[0]+15,foot[1]+8],[foot[0]-13,foot[1]+8]],'#e3d1b3',true);
  shoe(backFoot);shoe(frontFoot);
  ctx.translate(hip[0],hip[1]);ctx.rotate(bend);
  limb(ctx,[[-15,-57],[-25,-31],[f.guard?31:26,f.guard?-83:-56]],15,dark,skin);
  ellipse(ctx,f.guard?31:26,f.guard?-83:-56,12,10,dark);
  const jacket=ctx.createLinearGradient(-34,0,28,-62);
  jacket.addColorStop(0,dark);jacket.addColorStop(.63,cloth);jacket.addColorStop(1,bright);
  polygon(ctx,[[-24,4],[-28,-16],[-26,-46],[-17,-64],[7,-70],[26,-57],[25,-40],[17,-20],[21,4]],jacket,true);
  polygon(ctx,[[-22,-47],[-12,-62],[3,-65],[16,-56],[6,-29],[-3,-51]],light);
  polygon(ctx,[[-22,-48],[-10,-61],[-5,-42],[-14,-20]],cloth);
  limb(ctx,[[8,-63],[11,-76]],12,skin,light);
  ellipse(ctx,9,-91,17,20,ink);
  polygon(ctx,[[-4,-105],[6,-113],[21,-108],[24,-95],[29,-90],[23,-86],[22,-77],[11,-73],[1,-80],[-6,-90]],skin,true);
  polygon(ctx,[[-7,-88],[-11,-103],[-6,-112],[0,-108],[5,-117],[14,-114],[21,-116],[25,-107],[15,-103],[3,-103],[0,-87]],dark);
  limb(ctx,[[15,-94],[21,-94]],3,ink);
  limb(ctx,[[19,-82],[23,-82]],2,dark);
  const hand=[f.guard?31:38+punch*68,f.guard?-81:-53-punch*7], elbow=[18+punch*38,-32-punch*18];
  limb(ctx,[[13,-56],elbow,hand],19,cloth,punch?bright:null);
  ellipse(ctx,...hand,13,11,ink);
  ellipse(ctx,hand[0]+2,hand[1]-2,10,8,bright);
  limb(ctx,[[hand[0]-9,hand[1]+4],[hand[0]-4,hand[1]+6]],3,light);
  ctx.restore();
}
export function paint(ctx,arena,match,time,sparks){
  if(arena.complete&&arena.naturalWidth)ctx.drawImage(arena,0,0,960,480);
  else{
    const g=ctx.createLinearGradient(0,0,960,480);
    g.addColorStop(0,'#7f224c');g.addColorStop(.55,'#25202b');g.addColorStop(1,'#19807d');
    ctx.fillStyle=g;ctx.fillRect(0,0,960,480);
    ctx.fillStyle='#160c1e55';ctx.fillRect(0,305,960,175);
  }
  ctx.fillStyle='#1306161f';ctx.fillRect(0,0,960,480);
  match.fighters.forEach((f,i)=>body(ctx,f,i,time));
  for(const s of sparks){
    const age=time-s.born;
    if(age<0||age>.3)continue;
    ctx.save();ctx.globalAlpha=(1-age/.3)*.95;ctx.translate(s.x,241);
    for(let i=0;i<8;i++){
      ctx.rotate(Math.PI/4);const reach=age*108;
      polygon(ctx,[[reach+9,-2],[reach+27,0],[reach+10,3]],s.kind==='block'?'#9cfbe9':'#ffe0a1');
    }
    ctx.restore();
  }
}
