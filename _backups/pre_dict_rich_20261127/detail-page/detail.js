const wd = require('../../utils/worddata.js')
const state = require('../../utils/state.js')
const ui = require('../../utils/wxui.js')
const qz = require('../../utils/quiz.js')

const DICT_CACHE_KEY = 'jiciben_dict_v1'
const DICT_MODEL = 'hy4flash-free'

function dictCacheGet(word) {
  try {
    const c = wx.getStorageSync(DICT_CACHE_KEY) || {}
    const h = c[String(word).toLowerCase()]
    return (h && h.e) || null
  } catch (e) { return null }
}
function dictCachePut(word, entry) {
  try {
    const c = wx.getStorageSync(DICT_CACHE_KEY) || {}
    c[String(word).toLowerCase()] = { e: entry, t: Date.now() }
    wx.setStorageSync(DICT_CACHE_KEY, c)
  } catch (e) {}
}

function dictPrompt(word) {
  return '你是英汉双解词典。查询词条："' + word + '"。\n'
    + '只输出一个 JSON 对象，不要输出任何解释文字、前后缀或代码块标记。严格按此格式：\n'
    + '{"word":"原词","uk":"英式音标(含首尾斜杠)","us":"美式音标(含首尾斜杠)",'
    + '"defs":[{"pos":"词性缩写如 n./v./adj.","en":"英文释义","zh":"中文释义"}],'
    + '"examples":[{"en":"英文例句(自然地道,包含该词)","zh":"例句中文翻译"}]}\n'
    + 'defs 给 3-6 条按常用度排序；examples 给 2-3 条；若是短语或变形，按整体释义。'
}

function parseDictJson(text) {
  const t = String(text || '').replace(/```(json)?/gi, '').trim()
  const a = t.indexOf('{'), b = t.lastIndexOf('}')
  if (a < 0 || b <= a) return null
  try {
    const o = JSON.parse(t.slice(a, b + 1))
    if (!o || !Array.isArray(o.defs) || !o.defs.length) return null
    return {
      word: String(o.word || ''), uk: String(o.uk || ''), us: String(o.us || ''),
      defs: o.defs.filter(d => d && (d.zh || d.en)).map(d => ({ pos: String(d.pos || ''), en: String(d.en || ''), zh: String(d.zh || '') })),
      examples: (Array.isArray(o.examples) ? o.examples : []).filter(x => x && x.en).map(x => ({ en: String(x.en), zh: String(x.zh || '') })),
    }
  } catch (e) { return null }
}

// 手动迭代异步生成器（避免 for-await-of 语法在低版本转译环境不可用）
async function streamGenText(gen) {
  let text = '', r
  while (true) {
    r = await gen.next()
    if (r.done) break
    const c = (r.value && r.value.choices && r.value.choices[0]) || {}
    if (c.delta && c.delta.content) text += c.delta.content
  }
  return text
}

Page({
  data: {
    ready: false, idx: 0, word: '', wordSize: 64, phonetic: '', pos: '', meaning: '',
    exampleEn: '', exampleZh: '', hasEx: false, starred: false,
    // AI 词典面板：closed → hidden；state: loading|done|error
    dictOpen: false, dictState: 'loading', dictEntry: null, dictFromCache: false,
  },

  onLoad(query) {
    this.setData({ idx: Number(query.i) || 0 })
    const d = wd.derived()
    if (!d.W || !d.W.length) wd.loadAll().then(() => this._render()).catch(() => this.setData({ ready: true }))
    else this._render()
  },

  _render() {
    const d = wd.derived()
    const idx = this.data.idx
    const w = d.W[idx]
    if (!w) { this.setData({ ready: true }); return }
    const ex = qz.wordExample(idx)
    const zhRaw = String(w[2] || '')
    const m = zhRaw.match(/^([a-z]+\.)\s*([\s\S]*)$/i)
    const pos = m ? m[1] : ''
    const meaning = m ? m[2] : zhRaw
    // 标题单词强制单行：按字符数自动缩小字号，长词（如 multilingual）不折行
    const wlen = String(w[0] || '').length
    const wordSize = Math.max(32, Math.min(64, Math.floor(wlen <= 9 ? 64 : 64 * 9 / wlen)))
    this.setData({
      ready: true,
      word: w[0] || '', wordSize, phonetic: w[1] || '', pos, meaning,
      exampleEn: (ex && ex.en) || '', exampleZh: (ex && ex.zh) || '', hasEx: !!(ex && ex.en),
      starred: qz.inWrong(idx),
      dictEntry: dictCacheGet(String(w[0] || '').trim()),
      dictState: 'done', dictFromCache: true,
    })
  },

  speak() {
    if (this.data.word) qz.speak(this.data.word)
  },
  speakEx() {
    if (this.data.exampleEn) qz.speak(this.data.exampleEn)
  },

  // ---- AI 词典：应用内自建面板（本地缓存 + 云端大模型），不再复制链接跳浏览器 ----
  openDict() {
    const word = String(this.data.word || '').trim()
    if (!word) return
    const open = !this.data.dictOpen
    this.setData({ dictOpen: open })
    if (open) {
      const cached = dictCacheGet(word)
      if (cached) { this.setData({ dictEntry: cached, dictState: 'done', dictFromCache: true }); return }
      this._dictLookup(word)
    }
  },
  async _dictLookup(word) {
    this.setData({ dictState: 'loading', dictEntry: null })
    try {
      const { cloud } = require('../../utils/cloud.js')
      if (!cloud || !cloud.llm || !cloud.llm.chat || !cloud.llm.chat.completions
        || !cloud.llm.chat.completions.createStreaming) throw new Error('云端词典不可用')
      const gen = cloud.llm.chat.completions.createStreaming({
        model: DICT_MODEL,
        messages: [
          { role: 'system', content: '你是严谨的英汉词典，只输出要求的 JSON，不加任何其他文字。' },
          { role: 'user', content: dictPrompt(word) },
        ],
      })
      const text = await streamGenText(gen)
      const entry = parseDictJson(text)
      if (!entry) throw new Error('词典结果解析失败')
      dictCachePut(word, entry)
      if (String(this.data.word).toLowerCase() !== word.toLowerCase()) return // 已切到别的词
      this.setData({ dictEntry: entry, dictState: 'done', dictFromCache: false })
    } catch (e) {
      if (String(this.data.word).toLowerCase() !== word.toLowerCase()) return
      this.setData({ dictState: 'error' })
    }
  },
  retryDict() { this._dictLookup(String(this.data.word || '').trim()) },
  closeDict() { this.setData({ dictOpen: false }) },
  sayDict() { if (this.data.word) qz.speak(this.data.word) },
  sayDictEx(e) { const en = e.currentTarget.dataset.en; if (en) qz.speak(en) },

  toggleStar() {
    const idx = this.data.idx
    const added = qz.toggleWrong(idx)
    state.saveToCloud()
    this.setData({ starred: added })
    ui.showToast({ title: added ? '已加入错题本' : '已移出错题本', icon: added ? 'success' : 'none' })
  },
})
