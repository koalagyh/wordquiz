const wd = require('../../utils/worddata.js')
const state = require('../../utils/state.js')
const ui = require('../../utils/wxui.js')
const qz = require('../../utils/quiz.js')

const DICT_CACHE_KEY = 'jiciben_dict_v2'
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

// 本地词库打底：把词条解析为权威释义 + 例句
function localEntry(w, idx) {
  const defs = []
  if (w[2]) {
    const raw = String(w[2])
    const m = raw.match(/^([a-z]+\.)\s*([\s\S]*)$/i)
    defs.push({ pos: m ? m[1] : '', en: '', zh: m ? m[2] : raw })
  }
  const ex = idx != null ? qz.wordExample(idx) : null
  return {
    word: String(w[0] || ''), phonetic: String(w[1] || ''), uk: '', us: '',
    defs, examples: ex && ex.en ? [ex] : [], local: true,
  }
}

// 给 AI 的提示：本地命中时只补拓展板块，不让 AI 编造本地已有的释义/例句
function dictPrompt(word, hasLocal) {
  const base = '查询词条："' + word + '"。你是权威英汉词典，输出内容必须基于公认的词典释义，不可编造。\n'
    + '只输出一个 JSON 对象，不要任何解释文字或代码块标记。字段齐全（无内容给空数组或空字符串）：\n'
    + '{"word":"原词","uk":"英式音标(含首尾斜杠)","us":"美式音标(含首尾斜杠)",'
    + '"enDefs":[{"pos":"词性 noun./verb. 等","en":"简明英文释义","zh":"该英文释义的中文翻译"}],'
    + '"phrases":[{"en":"英文词组/搭配","zh":"中文意思"}],'
    + '"synonyms":[{"en":"英文近义词","zh":"中文意思"}],'
    + '"antonyms":[{"en":"英文反义词","zh":"中文意思"}],'
    + '"derivatives":[{"en":"派生词","zh":"中文意思"}],'
    + '"similar":[{"en":"易混淆的近形词","zh":"中文意思及辨析"}],'
    + '"etymology":"词源/词根来源，简明中文说明",'
    + '"mnemonic":"助记方法，简明中文",'
    + '"pronTip":"发音技巧提示，简明中文"}'
  if (hasLocal) return base + '\n该词在用户词库中已有权威中文释义和例句：不要输出 defs 和 examples 字段，只输出上面的拓展板块。enDefs 给2-3条，phrases 给3-5条，其余各2-3条。'
  return base.replace('"enDefs":', '"defs":[{"pos":"词性缩写 n./v./adj.","en":"英文释义","zh":"中文释义"}],"examples":[{"en":"英文例句(自然地道,包含该词)","zh":"例句中文翻译"}],"enDefs":')
    + '\ndefs 给3-6条，examples 给2-3条，enDefs 给2-3条，phrases 给3-5条，其余各2-3条。'
}

function parseDictJson(text) {
  const t = String(text || '').replace(/```(json)?/gi, '').trim()
  const a = t.indexOf('{'), b = t.lastIndexOf('}')
  if (a < 0 || b <= a) return null
  try {
    const o = JSON.parse(t.slice(a, b + 1))
    if (!o || typeof o !== 'object') return null
    const pairs = k => (Array.isArray(o[k]) ? o[k] : []).filter(x => x && (x.en || x.zh)).map(x => ({ pos: String(x.pos || ''), en: String(x.en || ''), zh: String(x.zh || '') }))
    const out = {
      word: String(o.word || ''), uk: String(o.uk || ''), us: String(o.us || ''),
      enDefs: pairs('enDefs'), phrases: pairs('phrases'), synonyms: pairs('synonyms'),
      antonyms: pairs('antonyms'), derivatives: pairs('derivatives'), similar: pairs('similar'),
      etymology: String(o.etymology || ''), mnemonic: String(o.mnemonic || ''), pronTip: String(o.pronTip || ''),
      defs: pairs('defs'), examples: pairs('examples'),
    }
    const has = out.enDefs.length || out.phrases.length || out.synonyms.length || out.antonyms.length || out.derivatives.length || out.similar.length || out.etymology || out.mnemonic || out.pronTip || out.defs.length || out.examples.length
    return has ? out : null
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

// 合并本地权威核心 + AI 拓展
function mergeDict(local, ai) {
  if (!ai) return local
  return {
    word: local.word, phonetic: local.phonetic,
    uk: ai.uk || '', us: ai.us || '', defs: local.defs, examples: local.examples,
    enDefs: ai.enDefs || [], phrases: ai.phrases || [], synonyms: ai.synonyms || [],
    antonyms: ai.antonyms || [], derivatives: ai.derivatives || [], similar: ai.similar || [],
    etymology: ai.etymology || '', mnemonic: ai.mnemonic || '', pronTip: ai.pronTip || '',
    local: true,
  }
}

Page({
  data: {
    ready: false, idx: 0, word: '', wordSize: 64, phonetic: '', pos: '', meaning: '',
    exampleEn: '', exampleZh: '', hasEx: false, starred: false,
    // 词典面板：state: loading|done|error；dictLoadingExt: 本地已显示、AI 拓展加载中
    dictOpen: false, dictState: 'loading', dictEntry: null, dictFromCache: false, dictLoadingExt: false, dictErr: '',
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

  // ---- 词典：本地朗文词库打底 + 云端 AI 拓展，应用内自建面板 ----
  openDict() {
    const word = String(this.data.word || '').trim()
    if (!word) return
    const open = !this.data.dictOpen
    this.setData({ dictOpen: open })
    if (open) {
      const cached = dictCacheGet(word)
      if (cached) { this.setData({ dictEntry: cached, dictState: 'done', dictFromCache: true, dictLoadingExt: false }); return }
      // 本地命中：立即用朗文词库权威释义+例句打底，AI 拓展异步补充
      const d = wd.derived()
      const idx = this.data.idx
      const w = d.W[idx]
      const local = w && String(w[0]).toLowerCase() === word.toLowerCase() ? localEntry(w, idx) : null
      if (local) this.setData({ dictEntry: local, dictState: 'done', dictFromCache: false, dictLoadingExt: true, dictErr: '' })
      else this.setData({ dictState: 'loading', dictEntry: null, dictLoadingExt: false, dictErr: '' })
      this._dictLookup(word, idx, local)
    }
  },
  async _dictLookup(word, idx, local) {
    try {
      const { cloud } = require('../../utils/cloud.js')
      if (!cloud || !cloud.llm || !cloud.llm.chat || !cloud.llm.chat.completions
        || !cloud.llm.chat.completions.createStreaming) throw new Error('云端词典不可用')
      const gen = cloud.llm.chat.completions.createStreaming({
        model: DICT_MODEL,
        messages: [
          { role: 'system', content: '你是权威英汉词典，只输出要求的 JSON，内容基于公认词典释义，不加任何其他文字。' },
          { role: 'user', content: dictPrompt(word, !!local) },
        ],
      })
      const text = await streamGenText(gen)
      const ai = parseDictJson(text)
      if (!ai) throw new Error('词典结果解析失败')
      const entry = local ? mergeDict(local, ai) : ai
      dictCachePut(word, entry)
      if (String(this.data.word).toLowerCase() !== word.toLowerCase()) return // 已切到别的词
      this.setData({ dictEntry: entry, dictState: 'done', dictFromCache: false, dictLoadingExt: false, dictErr: '' })
    } catch (e) {
      if (String(this.data.word).toLowerCase() !== word.toLowerCase()) return
      // 把服务端真实原因显示出来（如「该应用未开通 AI 能力」「请先登录」）
      const why = (e && e.message) ? String(e.message) : '网络异常'
      if (local) this.setData({ dictLoadingExt: false, dictErr: why }) // 本地释义保留，仅提示拓展加载失败
      else this.setData({ dictState: 'error', dictLoadingExt: false, dictErr: why })
    }
  },
  retryDict() {
    const word = String(this.data.word || '').trim()
    const d = wd.derived()
    const idx = this.data.idx
    const w = d.W[idx]
    const local = w && String(w[0]).toLowerCase() === word.toLowerCase() ? localEntry(w, idx) : null
    this._dictLookup(word, idx, local)
  },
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
