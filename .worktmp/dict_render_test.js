// 用 detail.js 里真实的 DICT_PATHS（相对 pages/detail 解析）加载分片，确认能渲染出各板块
const fs=require('fs'),path=require('path')
const root='C:/Users/wangg/WorkBuddy/2026-11-17-21-19-50/jiciben-miniprogram'
const src=fs.readFileSync(path.join(root,'pages/detail/detail.js'),'utf8')
const m=src.match(/const DICT_PATHS = \[([\s\S]*?)\]/)
if(!m){console.log('未找到 DICT_PATHS');process.exit(1)}
const paths=m[1].match(/'([^']+)'/g).map(s=>s.slice(1,-1))
console.log('detail.js 里的路径:',paths.join(' '))
const packed=require(path.join(root,'utils/packed.js'))
let list=[]
paths.forEach((p,i)=>{ const abs=path.resolve(path.join(root,'pages/detail'),p); if(!fs.existsSync(abs)){console.log('不存在',p);process.exit(1)} list[i]=packed.unpack(require(abs)) })
function shard(w){const s=String(w).toLowerCase().trim();let h=0;for(let i=0;i<s.length;i++)h=(h*31+s.charCodeAt(i))&0x7fffffff;return h%6}
const FORM_LABEL={p:'过去式',d:'过去分词',i:'现在分词','3':'第三人称单数',r:'比较级',t:'最高级',s:'复数',0:'原型',1:'词形变换'}
function entry(word){const d=list[shard(word)][word]; if(!d) return null
  const en=(d.e||[]).length, ph=(d.p||[]).length, forms=String(d.x||'').split('/').filter(x=>{const p=x.split(':');return p.length===2&&FORM_LABEL[p[0]]}).length
  const gpt=String(d.n||'').split('‖').filter(s=>s.split('｜').length>=2).map(s=>s.split('｜')[0].trim())
  return {en,ph,forms,syn:(d.s||[]).length,ant:(d.a||[]).length,der:(d.dw||[]).length,roots:(d.r||[]).length,ex:(d.j||[]).length,dist:String(d.v||'').trim()?1:0,gpt}
}
let bad=0
;['plate','epidemic','ring','gold','apple','run','abandon','breakfast','subsidy','name'].forEach(w=>{
  const e=entry(w)
  if(!e){console.log('MISS',w);bad++;return}
  const secs=1+(e.en?1:0)+(e.ex?1:0)+(e.ph?1:0)+(e.syn?1:0)+(e.ant?1:0)+(e.der?1:0)+(e.forms?1:0)+(e.roots?1:0)+(e.dist?1:0)+e.gpt.length
  console.log(w.padEnd(10),'板块约',String(secs).padStart(2),'| 英英',e.en,'词组',e.ph,'词形',e.forms,'近',e.syn,'反',e.ant,'派生',e.der,'词根',e.roots,'例句',e.ex,'辨析',e.dist,'GPT',e.gpt.join('/'))
})
console.log(bad?bad+' 个词无扩展词条':'全部有词条并通过')
