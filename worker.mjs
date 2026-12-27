function validCode(v){return typeof v==='string'&&/^[A-Z0-9]{4}$/.test(v)&&/[A-Z]/.test(v)&&/[0-9]/.test(v)}
function randomCode(){
 for(;;){
  const n=crypto.getRandomValues(new Uint32Array(1))[0]
  if(n>=Math.floor(4294967296/1679616)*1679616)continue
  const id=(n%1679616).toString(36).padStart(4,'0').toUpperCase()
  if(validCode(id))return id
 }
}
function settleTrade(p){
 p.cash=p.money;p.carry=0;p.entry=0;p.margin=0;p.short=false
}
function orderTrade(p,sell,lev,size,short){
 if(p.entry){if(sell!==p.short)settleTrade(p);return}
 if(sell!==short)return
 p.carry=0;p.entry=p.price;p.lev=lev;p.margin=p.cash*size;p.short=short
}
function mark(p){
 p.money=Math.max(0,Math.round(p.cash+(p.carry||0)+(p.entry?(p.price-p.entry)*p.margin*p.lev/p.entry*(p.short?-1:1):0)))
 if(p.entry&&(p.short||p.lev>1)&&p.money<=p.margin/2){settleTrade(p);p.msg='已強制平倉'}
}
const reply=data=>Response.json(data,{headers:{'Cache-Control':'no-store'}})
const createPlayer=()=>({cash:1000000,price:1000000,entry:0,margin:0,lev:1,short:false,money:1000000,ref:100,last:0,zone:.5,seq:0,msg:'準備就緒',rows:Array.from({length:36},(_,i)=>{let c=100+(35-i)*.008*Math.sin(i),o=i?100+(36-i)*.008*Math.sin(i-1):100;return {o,c,h:Math.max(o,c)+.15,l:Math.min(o,c)-.15}})})
function move(p,d){
 p.price=Math.max(0,p.price+d);mark(p)
 let b=p.rows.at(-1);b.c=p.price/10000;b.h=Math.max(b.h,b.c);b.l=Math.min(b.l,b.c)
}
function advance(g,now){
 const rnd=()=>((g.seed=(Math.imul(g.seed,1664525)+1013904223)>>>0)/4294967296)
 while(g.phase==='live'&&g.tick<Math.floor((now-g.start)/1000)){
  g.tick++
  for(const p of g.ps){
   let c=p.price/10000;p.rows.shift();p.rows.push({o:c,c,h:c,l:c})
   let ramp=Math.min(1,g.tick/60)
   let noise=(rnd()+rnd()-1)*(g.easy?8200:5900)*(.24+.76*ramp)
   let event=g.tick>45&&rnd()<.012?(rnd()<.5?-1:1)*17000:0
   let drift=Math.max(-900,Math.min(900,(p.ref*10000-p.price)*.003))
   move(p,Math.round(noise+event+drift))
  }
  if(g.ps.some(p=>!p.money||!p.price))g.phase='end'
  else if(g.tick>=600)g.phase='close'
 }
}
async function api(req,db){
 if(req.method!=='POST'||!req.headers.get('content-type')?.startsWith('application/json'))return reply({error:'請重新開啟遊戲'})
 const {action,code:rawCode,key,seq,attack,at,easy,lev,size,short,nick,pct}=await req.json()
 const code=typeof rawCode==='string'?rawCode.trim().toUpperCase():null
 const name=typeof nick==='string'?nick.trim().replace(/[<>\u0000-\u001f]/g,'').slice(0,12):''
 if(!/^[a-f0-9]{32}$/.test(key))return reply({error:'裝置識別失敗'})
 const query=(sql,...args)=>db.prepare(sql).bind(...args)
 if(action==='create'){
  if(code!==''&&!validCode(code))return reply({error:'四碼房號須含英文和數字'})
  const g={names:[name||"玩家 1",""],easy:easy===true,ps:[createPlayer(),createPlayer()],phase:'wait',tick:0,start:0,round:1,seed:Date.now()>>>0}
  await query('DELETE FROM rooms WHERE expires < ?',Date.now()).run()
  for(let attempt=0;attempt<10;attempt++){
  const id=code||randomCode()
  let created=await query('INSERT OR IGNORE INTO rooms VALUES(?,?,?,0,?,?)',id,key,'',JSON.stringify(g),Date.now()+14400000).run()
  if(created.meta.changes)return reply({code:id})
  if(code)return reply({error:'這個房號已有人使用，請換一組或直接加入'})
  }
  return reply({error:"房號忙碌，請再試一次"})
 }
 if(!code||!/^[A-Z0-9]{4,10}$/.test(code))return reply({error:'請輸入四碼英數房號'})
 for(let attempt=0;attempt<5;attempt++){
  let r=await query('SELECT * FROM rooms WHERE code=?',code).first(),now=Date.now()
  if(!r||r.expires<now)return reply({error:'房間不存在或已過期'})
  let g=JSON.parse(r.state),i=key===r.host?0:key===r.guest?1:-1,write=false
  if(i<0&&action==='join'&&!r.guest&&g.phase==='wait'){i=1;r.guest=key;g.names??=['玩家 1',''];g.names[1]=name||'玩家 2';g.phase='ready';write=true}
  if(i<0)return reply({error:'房間已滿或已離開'})
  for(let x of g.ps)if(x.price==null)Object.assign(x,{price:x.money,cash:x.money,entry:0,margin:0,lev:1,short:false});let old=g.phase;advance(g,now);write=write||old!==g.phase
  if(action==='leave'&&!['end','left'].includes(g.phase)){g.phase='left';write=true}
  if(action==='start'&&old===g.phase&&i===0&&['ready','close','end'].includes(g.phase)){
   if(g.phase==='end'){g.ps=g.ps.map(old=>{let cash=old.money||1000000;return {...createPlayer(),cash,money:cash}});g.round=1}
   else if(g.phase==='close')g.round++
   g.start=now+2400;g.tick=0;g.phase='live';write=true
   for(let p of g.ps){if(!p.price)p.price=1000000;let c=p.ref=p.price/10000;if(g.easy)orderTrade(p,false,1,1,false);p.rows.shift();p.rows.push({o:c,c,h:c,l:c});p.msg='瞄準金色';p.last=0;p.hit=null}
  }
  let p=g.ps[i]
  if(action==='gear'&&g.easy&&g.phase==='live'&&Number.isInteger(pct)&&pct>=1&&pct<=500){
   p.lev=pct/100
   if(p.entry)p.carry=p.money-p.cash-(p.price-p.entry)*p.margin*p.lev/p.entry
   write=true
  }
  if((action==='buy'||action==='sell')&&g.phase==='live'&&now>=g.start&&(g.easy||[1,2,4,5,10,25,50,100,150,200,250,300,350,400,450,500].includes(lev))&&[.25,.5,1].includes(size)){
   orderTrade(p,action==='sell',g.easy?p.lev:lev,g.easy?1:size,!g.easy&&short===true);write=true
  }
  if(action==='hit'&&p.entry&&g.phase==='live'&&Number.isSafeInteger(seq)&&seq===p.seq+1&&Number.isFinite(at)&&at>=g.start&&at>=now-2000&&at<=now+250&&at>=p.last){
   let gap=Math.abs(1-Math.abs(((at-g.start)/950+i)%2-1)-p.zone),good=gap<.22,gold=gap<.0704,amt=gold?40000:20000
   let back=Math.round(p.ref*10000)-p.price
   let d=!good?(p.short?10000:-10000):attack?(g.ps[1-i].short?amt:-amt):p.short?Math.max(-amt,Math.min(0,back)):Math.min(amt,Math.max(0,back))
   if(good&&attack){
    let victim=g.ps[1-i],recent=now-(victim.hit?.time||0)<2600
    let scale=(.25+.75*Math.min(1,g.tick/75))*(recent?.45:1)*Math.max(.3,Math.min(1,victim.price/1000000))
    d=Math.round(d*scale)
    victim.hit={time:now,delta:d,gold}
   }
   move(good&&attack?g.ps[1-i]:p,d)
   p.msg=!good?'失手 · 反向 1 元':!d?'已回到開盤價':(gold?'完美 ':'命中 ')+(attack?'攻擊 ':'救市 ')+(d>0?'+':'−')+(Math.abs(d)/10000).toFixed(2)+' 元'
   p.last=at+(good?700:950);p.seq++;p.zone=.23+Math.random()*.54;write=true
   if(g.ps.some(x=>!x.money||!x.price))g.phase='end'
  }
  if(write&&['end','close'].includes(g.phase))for(let x of g.ps){if(!x.price)x.money=0;settleTrade(x)}
  if(write){
   let result=await query('UPDATE rooms SET guest=?,state=?,rev=rev+1,expires=? WHERE code=? AND rev=?',r.guest,JSON.stringify(g),now+14400000,code,r.rev).run()
   if(!result.meta.changes)continue
  }
  return reply({g,i,now:Date.now(),version:r.rev+Number(write)})
 }
 return reply({retry:true})
}
export default {async fetch(req,env){
 if(new URL(req.url).pathname==='/api/room')return api(req,env.DB)
 return new Response(HTML,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-cache'}})
}}
