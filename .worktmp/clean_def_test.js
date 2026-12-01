const fs=require('fs'),path=require('path')
const html=fs.readFileSync('wordquiz/index.html','utf8')
const start=html.indexOf('  var POS_SET=[')
const retMark='    return s;'
const ri=html.indexOf(retMark,start)
const cb=html.indexOf('}',ri)
const end=cb+1
if(start<0||ri<0||cb<0){console.log('无法定位 cleanDefinition');process.exit(1)}
const block=html.slice(start,end)
const mk=(src)=>new Function(src+'\nreturn cleanDefinition;')()
const neu=mk(block)
let old=block
const subs=[
 ["'(^|[^A-Za-z])('+POS_SET", "'(?<![A-Za-z])('+POS_SET"],
 ["function(m,pre){ var t=m.slice(pre.length); slots.push(t); return pre+'@@P'+(slots.length-1)+'@@'; }",
  "function(m){ slots.push(m); return '@@P'+(slots.length-1)+'@@'; }"],
 ["s=s.replace(/(^|[^A-Za-z@])([a-zA-Z][a-zA-Z\\-]*)(?![A-Za-z])/g,function(m,pre){ return pre; });",
  "s=s.replace(/(?<![A-Za-z@])[a-zA-Z][a-zA-Z\\-]*(?![A-Za-z])/g,'');"],
 ["s=s.replace(/(^|[^@])\\./g,'$1').replace(/(^|[^@])\\./g,'$1');",
  "s=s.replace(/(?<!@)\\./g,'');"],
]
subs.forEach(([a,b])=>{ if(old.indexOf(a)<0){console.log('替换失败:',a.slice(0,60))} old=old.split(a).join(b) })
const oldFn=mk(old)
// 语料：词库全部释义 + 清洗函数常面对的脏数据
const packed=require(path.join('C:/Users/wangg/WorkBuddy/2026-11-17-21-19-50/jiciben-miniprogram','utils/packed.js'))
const words=[];
for(let n=0;n<4;n++){ words.push(...packed.unpack(require(path.join('C:/Users/wangg/WorkBuddy/2026-11-17-21-19-50/jiciben-miniprogram','pkgWords'+n,'data.js')))) }
const corpus=words.map(w=>String(w[2]||''))
corpus.push('n. 板；片；盘；n. 金属牌 vt. 电镀','adj. 高的，高处的；adv. 高高地','vt.& vi. 跑，奔跑；n. 跑步','a. 3.5 米 high. tall','pron. 什么；(疑问代词) 什么','【记】谐音记忆：xxx → 无意义','n. 苹果（=apple）…','phr. 起床；起身','n.. 双句点','abbr. etc. 等等','prep./adv. 在…上')
let diff=0
corpus.forEach((s,i)=>{ const a=oldFn(s), b=neu(s); if(a!==b){ if(diff<8){console.log('DIFF',i,JSON.stringify(s).slice(0,90));console.log('  old',JSON.stringify(a));console.log('  new',JSON.stringify(b))} diff++ } })
console.log('语料',corpus.length,'差异',diff, diff?'':'（完全一致）')
