function splitSentences(t){const out=[];const enders='.!?。！？;；:—–';let start=0;for(let i=0;i<t.length;i++){if(enders.indexOf(t[i])<0)continue;let j=i+1;while(j<t.length&&enders.indexOf(t[j])>=0)j++;if(j>=t.length||/\s/.test(t[j])){const seg=t.slice(start,j).trim();if(seg)out.push(seg);start=j;i=j-1}}const rest=t.slice(start).trim();if(rest)out.push(rest);return out}
function old(t){return t.split(/(?<=[.!?。！？;；:—–])\s+/).filter(Boolean)}
const cases=[
 "This ring wasn't solid gold; it was only plated.",
 "He said: \"Stop!\" Then he left. Did he? Yes.",
 "The U.S. economy grew 3.5% in 2024. That is fast.",
 "It costs 3.14 dollars. Ok.",
 "No punctuation here",
 "第一句。第二句！第三句？",
 "Wait... what?! Really—now.",
 "a;b; c",
 "Ends with period.",
]
let bad=0
cases.forEach(c=>{const a=old(c),b=splitSentences(c);const ok=JSON.stringify(a)===JSON.stringify(b);if(!ok)bad++;console.log(ok?'PASS':'DIFF',JSON.stringify(c));if(!ok){console.log('  old',JSON.stringify(a));console.log('  new',JSON.stringify(b))}})
console.log(bad?bad+' 处差异':'完全一致（'+cases.length+' 例）')
