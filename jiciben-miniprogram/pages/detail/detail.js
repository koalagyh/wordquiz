// 详情页：本地朗文词库 + 内置词典数据包（ECDICT/WordNet/词根/辨析/GPT单词书），完全离线
const wd = require('../../utils/worddata.js')
const state = require('../../utils/state.js')
const ui = require('../../utils/wxui.js')
const qz = require('../../utils/quiz.js')
const packed = require('../../utils/packed.js')
const share = require('../../utils/share.js')
const sentence = require('../../utils/sentence.js')

// 6 个词典分包：路径必须是「静态字符串字面量」，且相对路径要相对本文件（pages/detail/）算，
// 所以是 ../../pkgDictN/dict.js。曾经写成 '../pkgDict' + n + '/dict.js'，踩了两个坑：
//   1) 拼接收不到分包依赖；2) 少一级，指向不存在的 pages/pkgDictN/dict.js。
// 结果真机上分片恒为空，词典详情只剩本地朗文的「释义 + 例句」，和不点开时一模一样。
const DICT_PATHS = [
  '../../pkgDict0/dict.js',
  '../../pkgDict1/dict.js',
  '../../pkgDict2/dict.js',
  '../../pkgDict3/dict.js',
  '../../pkgDict4/dict.js',
  '../../pkgDict5/dict.js',
]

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
// 返回 Promise<{词:词条}>；读取失败返回 null（不缓存失败态，下次进入还能重试）
function loadDictData(word) {
  const n = dictShard(word)
  if (DICT_SHARD_CACHE[n]) return Promise.resolve(DICT_SHARD_CACHE[n])
  const p = DICT_PATHS[n]
  if (!p) return Promise.resolve(null)
  return loadShard(p).then(function (mod) {
    // 分包里是压缩文本，还原成 { 词: 词条 }；非压缩格式原样返回
    const data = packed.unpack(mod)
    if (!data || typeof data !== 'object') return null
    DICT_SHARD_CACHE[n] = data
    return data
  }).catch(function (e) {
    console.warn('[词典] 分片读取失败', n, (e && (e.errMsg || e.message)) || '')
    return null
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
    // 字段齐全，WXML 里 dictEntry.xxx.length 不会读到 undefined
    enDefs: [], phrases: [], synonyms: [], antonyms: [], derivatives: [],
    forms: [], roots: [], dist: [], tags: [],
    etymology: '', mnemonic: '', story: '', gptRoot: '', gptAffix: '',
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
  // 本地例句兜底：不依赖传入的 local（从搜索/分类卡进入时 idx 可能对不上），
  // 直接按单词在词库里找，保证任何入口都能显示带中文的朗文例句。
  if (!base.examples || !base.examples.length) {
    const W = wd.derived().W
    for (let i = 0; i < W.length; i++) {
      if (W[i] && String(W[i][0]).toLowerCase() === key) {
        const ex = W[i][5]
        if (ex && ex.en) base.examples = [{ en: String(ex.en), zh: String(ex.zh || '') }]
        if (!base.phonetic && W[i][1]) base.phonetic = String(W[i][1])
        if (!base.defs || !base.defs.length) base.defs = [{ pos: '', zh: String(W[i][2] || '') }]
        break
      }
    }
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
  // 词根：数据格式 "词根｜中文"。中文过长时只取第一句
  const roots = (d.r || []).map(function (x) {
    const p = String(x).split('｜')
    let zh = String(p[1] || '')
    if (zh.length > 40) zh = zh.split(/[。！？]/)[0] + (zh.match(/[。！？]/) ? '。' : '')
    return { en: p[0] || '', zh: zh.slice(0, 50) }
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
    if (en && !seenEx[k]) {
      // 原始 GPT 约 13% 例句无中文：能补则补，补不到就跳过
      const fixedZh = zh || zhOf(en)
      if (fixedZh || base.examples.length) { examples.push({ en: en, zh: fixedZh }); seenEx[k] = 1 }
    }
  })
  // 派生词：v3 数据为 [英文, 中文]，兼容旧版纯字符串
  const derivatives = (d.dw || []).map(function (x) {
    if (Array.isArray(x)) return { en: String(x[0] || ''), zh: String(x[1] || '') || zhOf(String(x[0] || '')) }
    return { en: String(x), zh: zhOf(String(x)) }
  })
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
    var i = this.data.idx
    // 朋友圈不能带页面路径，只能带 query；详情页 onLoad 读的是 query.i，所以点开直达这个单词
    return share.timeline(w ? ('记词本 · ' + w + ' 单词详解') : undefined, 'i=' + i)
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
    this._loadDict(word)
  },
  // 拉扩展词条：本地朗文释义先秒开，再补内置词典数据包
  _loadDict(word) {
    const d = wd.derived()
    const idx = this.data.idx
    const w = d.W[idx]
    const local = w && String(w[0]).toLowerCase() === word.toLowerCase() ? localEntry(w, idx) : null
    this.setData({ dictEntry: local, dictLoading: true, dictErr: '' })
    loadDictData(word).then(function (mod) {
      if (String(this.data.word).toLowerCase() !== word.toLowerCase()) return
      if (!mod) {
        // 分片没读到：本地朗文释义照常显示，但要提示扩展词条没加载出来，避免误以为“词典只有释义”
        this.setData({ dictLoading: false, dictErr: '扩展词条加载失败，点此重试' })
        return
      }
      const entry = builtinEntry(word, local, mod)
      if (entry) this.setData({ dictEntry: entry, dictLoading: false, dictErr: '' })
      else {
        // 新导入的词不在内置数据包：用朗文释义 + 自动例句构造基础词条，
        // 保证点开词典详情仍有内容（不再空白/暂无此词）
        let examples = local && local.examples ? local.examples.slice() : []
        if (!examples.length) {
          const made = sentence.makeExamples(word, local && local.defs && local.defs[0] ? local.defs[0].zh : '')
          if (made && made.length) examples = made
        }
        this.setData({
          dictEntry: {
            word, phonetic: local ? local.phonetic : '', uk: '', us: '',
            defs: local && local.defs ? local.defs : [], examples, local: !!local,
            enDefs: [], phrases: [], synonyms: [], antonyms: [], forms: [], roots: [], derivatives: [], dist: [],
            etymology: '', mnemonic: '', story: '', tags: [], gptRoot: '', gptAffix: '',
          },
          dictLoading: false, dictErr: '',
        })
      }
    }.bind(this)).catch(function () {
      if (String(this.data.word).toLowerCase() !== word.toLowerCase()) return
      this.setData({ dictLoading: false, dictErr: '扩展词条加载失败，点此重试' })
    }.bind(this))
  },
  // 网络慢导致分包没下完时，不用退出页面，点一下就能重新拉
  retryDict() {
    if (!this.data.dictOpen || this.data.dictLoading) return
    const word = String(this.data.word || '').trim()
    if (word) this._loadDict(word)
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
