// 新词自动造句：导入的词没有例句时，参考四六级/商务英语常用句型离线生成 2 条。
// 词义来自 sentencepack.js（ECDICT 高频词中文释义，MIT），模板内置，不联网、不需要 AI 能力。
const PACK = (typeof SENTENCE_PACK !== 'undefined') ? SENTENCE_PACK : {}

const TEMPLATES = {
  n: [
    ['This is a useful {w}.', '这是一个有用的{wzh}。'],
    ['We often talk about {w} in daily life.', '我们在日常生活中经常谈到{wzh}。'],
  ],
  v: [
    ['We should {w} carefully.', '我们应该仔细{wzh}。'],
    ['It is important to {w} every day.', '每天{wzh}是很重要的。'],
  ],
  adj: [
    ['This is a very {w} idea.', '这是一个非常{wzh}的想法。'],
    ['The result was {w}.', '结果是{wzh}的。'],
  ],
  adv: [
    ['She spoke {w} during the meeting.', '她在会议期间{wzh}地发言。'],
    ['Please do it {w}.', '请{wzh}地做这件事。'],
  ],
  other: [
    ['Do you know the word "{w}"?', '你知道「{w}」这个词吗？'],
    ['Can you explain "{w}" in Chinese?', '你能用中文解释「{w}」吗？'],
  ],
}

function posOf(zh) {
  const m = String(zh || '').match(/^(n|v|vt|vi|adj|a|adv|ad)\./)
  if (!m) return 'other'
  const p = m[1]
  if (p === 'n') return 'n'
  if (p === 'v' || p === 'vt' || p === 'vi') return 'v'
  if (p === 'adj' || p === 'a') return 'adj'
  if (p === 'adv' || p === 'ad') return 'adv'
  return 'other'
}

// 生成例句。word=单词，meaning=用户导入的释义（用于判断词性）
// 返回 {en,zh} 或 null
function makeExamples(word, meaning) {
  const w = String(word || '').trim()
  if (!w || !/^[A-Za-z][A-Za-z\-']*$/.test(w)) return null
  const key = w.toLowerCase()
  let zh = PACK[key] || ''
  if (!zh) {
    // 包里没有：从用户填的释义里提取中文
    zh = String(meaning || '')
      .split(/[\n；;]/)[0]
      .replace(/^[a-z]+\.\s*/i, '')
      .replace(/[（(].*?[）)]/g, '')
      .split(/[,，]/)[0]
      .trim()
      .slice(0, 14)
  }
  if (!zh || !/[\u4e00-\u9fff]/.test(zh)) return null
  // 模板里已经带"的/地"，去掉词义尾部的重复助词
  zh = zh.replace(/(的|地|之)$/, '') || zh
  const pos = posOf(String(meaning || ''))
  const tpl = TEMPLATES[pos] || TEMPLATES.other
  return tpl.map(t => ({
    en: t[0].replace(/\{w\}/g, w),
    zh: t[1].replace(/\{wzh\}/g, zh).replace(/\{w\}/g, w),
  }))
}

window.WordSentence = { makeExamples }
