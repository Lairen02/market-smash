const reply=data=>Response.json(data,{headers:{'Cache-Control':'no-store'}})
const createPlayer=()=>({money:1000000,ref:100,last:0,zone:.5,seq:0,msg:'準備就緒',rows:Array.from({length:36},(_,i)=>{let c=100+(35-i)*.07*Math.sin(i),o=i?100+(36-i)*.07*Math.sin(i-1):100;return {o,c,h:Math.max(o,c)+.15,l:Math.min(o,c)-.15}})})
function move(p,d){
 p.money=Math.max(0,p.money+d)
 let b=p.rows.at(-1);b.c=p.money/10000;b.h=Math.max(b.h,b.c);b.l=Math.min(b.l,b.c)
}
function advance(g,now){
 const rnd=()=>((g.seed=(Math.imul(g.seed,1664525)+1013904223)>>>0)/4294967296)
 while(g.phase==='live'&&g.tick<Math.floor((now-g.start)/1000)){
  g.tick++
  for(const p of g.ps){
   let c=p.money/10000;p.rows.shift();p.rows.push({o:c,c,h:c,l:c})
   move(p,Math.round((rnd()-.52)*14000)-(rnd()<.018?28000:0))
  }
  if(g.ps.some(p=>!p.money))g.phase='end'
  else if(g.tick>=600)g.phase='close'
 }
}
async function api(req,db){
 if(req.method!=='POST'||!req.headers.get('content-type')?.startsWith('application/json'))return reply({error:'請重新開啟遊戲'})
 const {action,code,key,seq,attack,at}=await req.json()
 if(!/^[a-f0-9]{32}$/.test(key))return reply({error:'裝置識別失敗'})
 const query=(sql,...args)=>db.prepare(sql).bind(...args)
 if(action==='create'){
  if(code!==''&&!/^[A-Z0-9]{4,10}$/.test(code))return reply({error:'房號限 4～10 碼英文字母或數字'})
  const id=code||crypto.randomUUID().replaceAll('-','').slice(0,10).toUpperCase(),g={ps:[createPlayer(),createPlayer()],phase:'wait',tick:0,start:0,round:1,seed:Date.now()>>>0}
  await query('DELETE FROM rooms WHERE expires < ?',Date.now()).run()
  let created=await query('INSERT OR IGNORE INTO rooms VALUES(?,?,?,0,?,?)',id,key,'',JSON.stringify(g),Date.now()+14400000).run()
  if(!created.meta.changes)return reply({error:'這個房號已有人使用，請換一組或直接加入'})
  return reply({code:id})
 }
 if(!/^[A-Z0-9]{4,10}$/.test(code))return reply({error:'請輸入 4～10 碼英數房號'})
 for(let attempt=0;attempt<5;attempt++){
  let r=await query('SELECT * FROM rooms WHERE code=?',code).first(),now=Date.now()
  if(!r||r.expires<now)return reply({error:'房間不存在或已過期'})
  let g=JSON.parse(r.state),i=key===r.host?0:key===r.guest?1:-1,write=false
  if(i<0&&action==='join'&&!r.guest&&g.phase==='wait'){i=1;r.guest=key;g.phase='ready';write=true}
  if(i<0)return reply({error:'房間已滿或已離開'})
  let old=g.phase;advance(g,now);write=write||old!==g.phase
  if(action==='leave'&&!['end','left'].includes(g.phase)){g.phase='left';write=true}
  if(action==='start'&&i===0&&['ready','close','end'].includes(g.phase)){
   if(g.phase==='end'){g.ps=[createPlayer(),createPlayer()];g.round=1}
   else if(g.phase==='close')g.round++
   g.start=now+2500;g.tick=0;g.phase='live';write=true
   for(let p of g.ps){let c=p.ref=p.money/10000;p.rows.shift();p.rows.push({o:c,c,h:c,l:c});p.msg='瞄準金色';p.last=0}
  }
  let p=g.ps[i]
  if(action==='hit'&&g.phase==='live'&&Number.isSafeInteger(seq)&&seq===p.seq+1&&Number.isFinite(at)&&at>=g.start&&at>=now-2000&&at<=now+250&&at>=p.last){
   let gap=Math.abs(1-Math.abs(((at-g.start)/950+i)%2-1)-p.zone),good=gap<.22,gold=gap<.0704,amt=gold?40000:20000
   let d=!good?-10000:attack?-amt:Math.min(amt,Math.max(0,Math.round(p.ref*10000)-p.money))
   move(good&&attack?g.ps[1-i]:p,d)
   p.msg=!good?'失手 −10,000':!d?'已回到開盤價':(gold?'完美 ':'命中 ')+(attack?'攻擊 −':'救市 +')+Math.abs(d).toLocaleString('en-US')
   p.last=at+(good?700:950);p.seq++;p.zone=.23+Math.random()*.54;write=true
   if(g.ps.some(x=>!x.money))g.phase='end'
  }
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
