import {randomInt} from 'node:crypto';

export function deck(min=2) {
  const cards = Array.from({length:52}, (_,i)=>i).filter(c=>rank(c)>=min);
  for(let i=cards.length-1;i>0;i--) {
    const j=randomInt(i+1);
    [cards[i],cards[j]]=[cards[j],cards[i]];
  }
  return cards;
}
const rank=c=>c%13+2, suit=c=>Math.floor(c/13);
export function start(game, previousTrumpSuit) {
  const pile=deck(game==='durak'?6:2);
  if(game==='durak'&&suit(pile[0])===previousTrumpSuit){
    const candidates=pile.map((card,index)=>({card,index})).filter(({card})=>suit(card)!==previousTrumpSuit);
    const {index}=candidates[randomInt(candidates.length)];
    [pile[0],pile[index]]=[pile[index],pile[0]];
  }
  const hands=[[],[]];
  const size=game==='war'?26:game==='poker'?5:6;
  for(let i=0;i<size;i++) for(const hand of hands) hand.push(pile.pop());
  const trump=game==='durak'?pile[0]:null;
  let attacker=0;
  if(trump!==null) {
    const low=hand=>Math.min(15,...hand.filter(c=>suit(c)===suit(trump)).map(rank));
    const [left,right]=hands.map(low);
    attacker=left===right?randomInt(2):+(right<left);
  }
  return {game,pile,hands,trump,attacker,table:[],discard:[],winner:null,done:false,
    limit:Math.min(6,hands[1-attacker].length),ready:[false,false],capture:[]};
}
function finish(s,winner){s.done=true;s.winner=winner;}
function settle(s,take){
  const a=s.attacker,d=1-a;
  const cards=s.table.flatMap(([x,y])=>y===null?[x]:[x,y]);
  (take?s.hands[d]:s.discard).push(...cards);
  s.table=[];
  s.taking=false;
  for(const p of [a,d]) while(s.hands[p].length<6&&s.pile.length) s.hands[p].push(s.pile.pop());
  if(!s.pile.length&&(s.hands[0].length===0||s.hands[1].length===0)){
    finish(s,s.hands[0].length===s.hands[1].length?null:+(s.hands[1].length===0));
  }
  if(!take)s.attacker=d;
  s.limit=Math.min(6,s.hands[1-s.attacker].length);
}
function beats(c,x,trump){
  return suit(c)===suit(x)?rank(c)>rank(x):suit(c)===suit(trump);
}
function legalDurak(s,p,c){
  if(s.done||!s.hands[p].includes(c))return [];
  if(p===s.attacker){
    if(s.table.length>=s.limit)return [];
    return !s.table.length||s.table.flat().some(x=>x!==null&&rank(x)===rank(c))?[-1]:[];
  }
  if(s.taking)return [];
  return s.table.flatMap(([x,y],i)=>y===null&&beats(c,x,s.trump)?[i]:[]);
}
function durak(s,p,action,c,target){
  const attacking=p===s.attacker, open=s.table.some(pair=>pair[1]===null);
  if(action==='take'&&!attacking&&open&&!s.taking){
    s.taking=true;
    if(s.table.length>=s.limit||!s.hands[s.attacker].some(x=>legalDurak(s,s.attacker,x).length))settle(s,true);
    return true;
  }
  if(action==='pass'&&attacking&&s.table.length&&(s.taking||!open)){
    settle(s,Boolean(s.taking));
    return true;
  }
  if(action!=='play')return false;
  const targets=legalDurak(s,p,c);
  if(!targets.length)return false;
  if(attacking)s.table.push([c,null]);
  else{
    const index=target??(targets.length===1?targets[0]:null);
    if(!targets.includes(index))return false;
    s.table[index][1]=c;
  }
  s.hands[p].splice(s.hands[p].indexOf(c),1);
  if(s.taking&&(
    s.table.length>=s.limit||!s.hands[s.attacker].some(x=>legalDurak(s,s.attacker,x).length)
  ))settle(s,true);
  return true;
}
export function pokerScore(hand){
  const ranks=hand.map(rank).sort((a,b)=>b-a);
  const groups=[...new Set(ranks)].map(r=>[ranks.filter(x=>x===r).length,r]).sort((a,b)=>b[0]-a[0]||b[1]-a[1]);
  const flush=hand.every(c=>suit(c)===suit(hand[0]));
  const straight=groups.length===5&&(ranks[0]-ranks[4]===4?ranks[0]:ranks.join()==='14,5,4,3,2'?5:0);
  if(straight&&flush)return [8,straight];
  if(groups[0][0]===4)return [7,...groups.map(g=>g[1])];
  if(groups[0][0]===3&&groups[1][0]===2)return [6,...groups.map(g=>g[1])];
  if(flush)return [5,...ranks];
  if(straight)return [4,straight];
  if(groups[0][0]===3)return [3,...groups.map(g=>g[1])];
  if(groups[1][0]===2)return [2,...groups.map(g=>g[1])];
  if(groups[0][0]===2)return [1,...groups.map(g=>g[1])];
  return [0,...ranks];
}
function poker(s,p,action,cards){
  if(action!=='draw'||s.ready[p]||!Array.isArray(cards)||cards.length>3||
    new Set(cards).size!==cards.length||!cards.every(c=>s.hands[p].includes(c)))return false;
  s.hands[p]=s.hands[p].map(c=>cards.includes(c)?s.pile.pop():c);
  s.ready[p]=true;
  if(s.ready.every(Boolean)){
    const [a,b]=s.hands.map(pokerScore);
    const i=a.findIndex((v,j)=>v!==b[j]);
    finish(s,i===-1?null:+(a[i]<b[i]));
  }
  return true;
}
function war(s,p,action){
  if(action!=='flip'||s.ready[p])return false;
  s.ready[p]=true;
  if(s.ready.every(Boolean)){
    const pair=s.hands.map(h=>h.shift());
    s.table=[pair];s.capture.push(...pair);s.ready=[false,false];
    if(rank(pair[0])!==rank(pair[1])){
      s.hands[+(rank(pair[1])>rank(pair[0]))].push(...s.capture);
      s.capture=[];
    }
    if(s.hands.some(h=>!h.length)) finish(s,s.hands[0].length===s.hands[1].length?null:+(!s.hands[0].length));
  }
  return true;
}
export function move(s,p,{action,card,cards,target}){
  if(s.done)return false;
  if(action==='resign'){finish(s,1-p);return true;}
  if(s.game==='durak')return durak(s,p,action,card,target);
  if(s.game==='poker')return poker(s,p,action,cards);
  return war(s,p,action);
}
export function view(s,p){
  return {game:s.game,hand:s.game==='war'?[]:s.hands[p],myCount:s.hands[p].length,
    otherCount:s.hands[1-p].length,otherHand:s.game==='poker'&&s.done?s.hands[1-p]:[],
    stock:s.pile.length,trump:s.trump,attacking:s.attacker===p,table:s.table,
    ready:s.ready[p],taking:Boolean(s.taking),legal:s.game==='durak'?Object.fromEntries(s.hands[p].map(c=>[c,legalDurak(s,p,c)])):null,done:s.done,winner:s.winner===null?null:s.winner===p};
}
