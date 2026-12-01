// 详情页：本地朗文词库 + 内置词典数据包（ECDICT/WordNet/词根/辨析/GPT单词书），完全离线
const wd = require('../../utils/worddata.js')
const state = require('../../utils/state.js')
const ui = require('../../utils/wxui.js')
const qz = require('../../utils/quiz.js')
const packed = require('../../utils/packed.js')
const share = require('../../utils/share.js')

// 分包异步加载（基础库 2.11.2+，预览/模拟器自动回退同步 require）
function loadShard(p) {
  // 真机用异步分包；若异步不可用或失败（预览/模拟器环境），回退同步 require
  if (typeof require.async === 'function') {
    try {
      var r = require.async(p)
      if (r && typeof r.then === 'function') {
        return r.catch(function () { return require(p) })
      }
      if (r) return Promise.resolve(r)
    } catch (e) { /* 回退同步 */ }
  }
  return Promise.resolve(require(p))
}
const DICT_SHARD_CACHE = {}
function dictShard(word) {
  const s = String(word || '').toLowerCase().trim()
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) & 0x7fffffff
  return h % 6
}
function loadDictData(word) {
  const n = dictShard(word)
  if (DICT_SHARD_CACHE[n]) return Promise.resolve(DICT_SHARD_CACHE[n])
  return loadShard('../pkgDict' + n + '/dict.js').then(function (mod) {
    // 分包里是压缩文本，还原成 { 词: 词条 }；非压缩格式原样返回
    const data = packed.unpack(mod)
    DICT_SHARD_CACHE[n] = data && typeof data === 'object' ? data : {}
    return DICT_SHARD_CACHE[n]
  }).catch(function (e) {
    console.warn('[词典] 分片读取失败', n, (e && (e.errMsg || e.message)) || '')
    DICT_SHARD_CACHE[n] = {}
    return DICT_SHARD_CACHE[n]
  })
}

const FORM_LABEL = { p: '过去式', d: '过去分词', i: '现在分词', '3': '第三人称单数', r: '比较级', t: '最高级', s: '复数', 0: '原型', 1: '词形变换' }

// 本地词库打底：权威释义 + 例句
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

// 把内置数据解析成统一词条结构；中文释义仍用本地朗文
function builtinEntry(word, local, shardData) {
  const key = String(word || '').toLowerCase().trim()
  const d = (shardData && shardData[key]) || null
  const base = local || { word: String(word || ''), phonetic: '', uk: '', us: '', defs: [], examples: [], local: false }
  if (!d) return null
  const zhOf = function (en) {
    const w = wd.derived().W
    const k = String(en || '').toLowerCase()
    for (let i = 0; i < w.length; i++) {
      if (w[i] && String(w[i][0]).toLowerCase() === k) return String(w[i][2] || '').replace(/^([a-z]+\.)\s*/i, '')
    }
    return ''
  }
  const enDefs = (d.e || []).map(function (x) {
    const m = String(x).match(/^([a-z]+\.)\s*([\s\S]*)$/i)
    return { pos: m ? m[1] : '', en: m ? m[2] : String(x), zh: '' }
  })
  const phrases = (d.p || []).map(function (x) { return { en: String(x[0] || ''), zh: String(x[1] || '') } })
  const synonyms = (d.s || []).map(function (x) { return { en: String(x), zh: zhOf(x) } })
  const antonyms = (d.a || []).map(function (x) { return { en: String(x), zh: zhOf(x) } })
  const forms = []
  String(d.x || '').split('/').forEach(function (x) {
    const p = x.split(':')
    if (p.length === 2 && FORM_LABEL[p[0]]) forms.push({ pos: FORM_LABEL[p[0]], en: p[1], zh: '' })
  })
  const roots = (d.r || []).map(function (x) {
    const p = String(x).split('｜')
    return { en: p[0] || '', zh: p[1] || '' }
  })
  const gpt = {}
  String(d.n || '').split('‖').forEach(function (seg) {
    const p = seg.split('｜')
    if (p.length >= 2) gpt[p[0].trim()] = p.slice(1).join('｜').trim()
  })
  const dist = String(d.v || '').split('\n').map(function (x) {
    return x.replace(/^[-*]\s*/, '').trim()
  }).filter(function (x) { return x; }).map(function (x) {
    const p = x.split('：')
    return { en: p[0] || '', zh: p.slice(1).join('：') || '' }
  })
  // 例句：本地朗文打底 + GPT 例句补充，去重，最多 6 条
  const examples = (base.examples || []).slice()
  const seenEx = {}
  examples.forEach(function (e) { seenEx[String(e.en || '').toLowerCase().replace(/\s+/g, ' ').slice(0, 40)] = 1 })
  ;(d.j || []).forEach(function (x) {
    const en = String(x[0] || ''), zh = String(x[1] || '')
    const k = en.toLowerCase().replace(/\s+/g, ' ').slice(0, 40)
    if (en && !seenEx[k]) { examples.push({ en: en, zh: zh }); seenEx[k] = 1 }
  })
  const derivatives = (d.dw || []).map(function (x) { return { en: String(x), zh: zhOf(String(x)) } })
  const phonetic = base.phonetic || (d.ph ? '/' + String(d.ph).replace(/^\//, '').replace(/\/$/, '') + '/' : '')
  return {
    word: base.word, phonetic: phonetic, uk: base.uk || '', us: base.us || '',
    defs: base.defs, examples: examples.slice(0, 6), local: !!base.local,
    enDefs, phrases, synonyms, antonyms, derivatives, forms, roots, dist,
    etymology: gpt['词源与文化'] || '', mnemonic: gpt['助记'] || '', story: gpt['小故事'] || '',
    tags: String(d.g || '').split(/\s+/).filter(function (x) { return x; }).slice(0, 8),
    gptRoot: gpt['词根'] || '', gptAffix: gpt['词缀'] || '',
  }
}

Page({
  onShareAppMessage() {
    var w = this.data.word
    var i = this.data.idx
    return share.message(
      w ? ('记词本 · ' + w + ' 单词详解') : undefined,
      w ? ('/pages/detail/detail?i=' + i) : undefined
    )
  },
  onShareTimeline() {
    var w = this.data.word
    return share.timeline(w ? ('记词本 · ' + w + ' 单词详解') : undefined)
  },
  data: {
    ready: false, idx: 0, word: '', wordSize: 64, phonetic: '', pos: '', meaning: '',
    exampleEn: '', exampleZh: '', hasEx: false, starred: false,
    dictOpen: false, dictLoading: false, dictEntry: null, dictErr: '',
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
    const wlen = String(w[0] || '').length
    const wordSize = Math.max(32, Math.min(64, Math.floor(wlen <= 9 ? 64 : 64 * 9 / wlen)))
    this.setData({
      ready: true,
      word: w[0] || '', wordSize, phonetic: w[1] || '', pos: m ? m[1] : '', meaning: m ? m[2] : zhRaw,
      exampleEn: (ex && ex.en) || '', exampleZh: (ex && ex.zh) || '', hasEx: !!(ex && ex.en),
      starred: qz.inWrong(idx), dictEntry: null, dictErr: '',
    })
  },

  speak() { if (this.data.word) qz.speak(this.data.word) },
  speakEx() { if (this.data.exampleEn) qz.speak(this.data.exampleEn) },

  // ---- 词典：内置数据，应用内展开，不跳第三方网页 ----
  openDict() {
    const word = String(this.data.word || '').trim()
    if (!word) return
    const open = !this.data.dictOpen
    this.setData({ dictOpen: open })
    if (!open) return
    const d = wd.derived()
    const idx = this.data.idx
    const w = d.W[idx]
    const local = w && String(w[0]).toLowerCase() === word.toLowerCase() ? localEntry(w, idx) : null
    // 本地释义先秒开
    this.setData({ dictEntry: local, dictLoading: true, dictErr: '' })
    loadDictData(word).then(function (mod) {
      if (String(this.data.word).toLowerCase() !== word.toLowerCase()) return
      const entry = builtinEntry(word, local, mod)
      if (entry) this.setData({ dictEntry: entry, dictLoading: false, dictErr: '' })
      else this.setData({ dictLoading: false, dictErr: local ? '' : '内置词典暂无此词' })
    }.bind(this)).catch(function () {
      if (String(this.data.word).toLowerCase() !== word.toLowerCase()) return
      this.setData({ dictLoading: false, dictErr: '内置词典读取失败' })
    }.bind(this))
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
