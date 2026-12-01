// 词库加载：主包元数据 + 4 个内置词库分包 + 用户 Excel 导入词（extras）
// 关键约束：内置词必须始终排在数组前面且索引不变，否则学习进度/错题会错位。
const META = require('./meta.js')
const state = require('./state.js')
const packed = require('./packed.js')

let _baseWords = null   // 仅内置分片的词，作为不可变基底
let _words = null       // 内置 + 导入后的最终词表
let _derived = null
let _loadPromise = null

// 跨分包加载模块：微信真机规定主包不能同步 require 分包内的 JS（模拟器/预览环境
// 所有文件同包所以能跑），必须走官方「分包异步化」require.async（基础库 2.11.2+），
// 运行时会自动下载目标分包。路径必须是静态相对路径字面量。
function loadShard(p) {
  // 真机用异步分包；若异步不可用或失败（预览/模拟器环境问题），回退同步 require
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

// 读取并还原一个词库分片。分包里是压缩文本，由 packed.unpack 还原成原始的词数组。
// 非压缩格式（无 __packed 标记）会原样返回，保持兼容。
function unpackShard(mod) {
  return packed.unpack(mod) || []
}

// 下载并合并 4 个内置词库分包（幂等）
function loadAll() {
  if (_words) return Promise.resolve(_words)
  if (_loadPromise) return _loadPromise
  _loadPromise = (async () => {
    _baseWords = []
    const shards = [
      '../pkgWords0/data.js',
      '../pkgWords1/data.js',
      '../pkgWords2/data.js',
      '../pkgWords3/data.js',
    ]
    for (const p of shards) {
      try {
        const part = unpackShard(await loadShard(p))
        if (part && part.length) _baseWords = _baseWords.concat(part)
      } catch (e) {
        console.warn('[词库] 分片读取失败', p, (e && (e.errMsg || e.message)) || '')
      }
    }
    // 兜底：异步全失败且同步可用时，逐一同步重试（覆盖预览环境 require.async 静默失败）
    if (!_baseWords.length) {
      for (const p of shards) {
        try {
          const part = unpackShard(require(p))
          if (part && part.length) _baseWords = _baseWords.concat(part)
        } catch (e) {
          console.warn('[词库] 同步兜底失败', p, (e && (e.errMsg || e.message)) || '')
        }
      }
    }
    rebuildWithExtras()
    // 若仍为 0 词，清掉缓存允许下次重试（否则失败态被永久缓存）
    if (!_words || !_words.length) { _loadPromise = null; _words = null; _baseWords = null }
    return _words || []
  })()
  return _loadPromise
}

function parseExample(raw) {
  if (!raw) return { en: '', zh: '' }
  if (typeof raw === 'object') return { en: raw.en || '', zh: raw.zh || '' }
  const cjk = /[\u3400-\u9fff]/
  let en = '', zh = ''
  const lines = String(raw).split(/[\n\r]+/)
  for (const line of lines) {
    const t = line.replace(/\u00a0/g, ' ').trim()
    if (!t) continue
    if (cjk.test(t)) zh += (zh ? ' ' : '') + t
    else en += (en ? ' ' : '') + t
  }
  return { en, zh }
}

// 导入词/旧数据没有例句时兜底，保证所有单词和词组都有例句
function fallbackExample(word, zhRaw) {
  const w = String(word || '').trim()
  if (!w) return null
  let zh = String(zhRaw || '').replace(/^[a-z]+\.\s*/i, '').trim()
  zh = zh.split('；')[0].split(';')[0].replace(/（[^）]*）/g, '').trim() || '该词'
  return { en: 'This is an example of “' + w + '”.', zh: '这是 “' + w + '” 的一个例子（' + zh + '）。' }
}

// 从给定词表构建派生索引。所有结构都做拷贝，绝不修改 META 原对象。
function buildDerivedFrom(W) {
  const CATS = META.cats.slice()
  const MODS = META.mods.map(m => m.slice())
  const SUBS = (META.subs || []).map(s => s.slice())
  const BOOKS = META.books.map(b => ({ name: b.name, cats: (b.cats || []).slice() }))
  const CAT_BOOK = Object.assign({}, META.catBook)

  const WORDS_BY_MOD = {}
  const WORDS_BY_SUB = {}
  for (let i = 0; i < W.length; i++) {
    const mi = W[i][3]
    if (mi === undefined || mi === null || !MODS[mi]) continue
    if (!WORDS_BY_MOD[mi]) WORDS_BY_MOD[mi] = []
    WORDS_BY_MOD[mi].push(i)
    const si = W[i][6]
    if (si === undefined || si === null || si < 0 || !SUBS[si]) continue
    if (!WORDS_BY_SUB[si]) WORDS_BY_SUB[si] = []
    WORDS_BY_SUB[si].push(i)
  }
  const MODS_BY_CAT = {}
  for (let mi = 0; mi < MODS.length; mi++) {
    const ci = MODS[mi][1]
    if (!MODS_BY_CAT[ci]) MODS_BY_CAT[ci] = []
    MODS_BY_CAT[ci].push(mi)
  }
  const SUBS_BY_MOD = {}
  SUBS.forEach((s, si) => {
    if (!SUBS_BY_MOD[s[1]]) SUBS_BY_MOD[s[1]] = []
    SUBS_BY_MOD[s[1]].push(si)
  })
  const NO_MODULE_CATS = []
  for (let ci = 0; ci < CATS.length; ci++) {
    if (!MODS_BY_CAT[ci]) NO_MODULE_CATS.push(ci)
  }
  return { W, CATS, MODS, SUBS, BOOKS, CAT_BOOK, WORDS_BY_MOD, WORDS_BY_SUB, SUBS_BY_MOD, MODS_BY_CAT, NO_MODULE_CATS }
}

// 把用户导入的词（state.extras）合并进词表。
// extras[书名] = [[en, 音标, 释义, 大类, 模块, 例句, 三级分类], ...]，例句可为 {en,zh} 或原始字符串。
// 返回本次新增词数。幂等：每次都从 _baseWords 重建。
function rebuildWithExtras() {
  if (!_baseWords) return 0
  const d = buildDerivedFrom(_baseWords)
  let added = 0
  let extras = {}
  try { extras = (state.get().extras) || {} } catch (e) { extras = {} }

  Object.keys(extras).forEach(bookName => {
    const items = extras[bookName]
    if (!bookName || !Array.isArray(items)) return

    let book = null
    for (let i = 0; i < d.BOOKS.length; i++) if (d.BOOKS[i].name === bookName) book = d.BOOKS[i]
    if (!book) { book = { name: bookName, cats: [] }; d.BOOKS.push(book) }

    // 同一本书内按英文去重（与网页版一致）
    const exist = {}
    book.cats.forEach(ci => {
      ;(d.MODS_BY_CAT[ci] || []).forEach(mi => {
        ;(d.WORDS_BY_MOD[mi] || []).forEach(i => {
          const w = d.W[i]; if (w && w[0]) exist[String(w[0]).toLowerCase()] = 1
        })
      })
    })

    items.forEach(it => {
      if (!it || !it[0]) return   // 结构占位行（空单词）跳过
      const en = String(it[0]).trim()
      if (!en) return
      const key = en.toLowerCase()
      if (exist[key]) return
      exist[key] = 1

      // 无大类/模块时，用书名兜底建立层级，保证在大纲范围里也能被选到
      const catName = String(it[3] || '').trim() || bookName
      let ci = d.CATS.indexOf(catName)
      if (ci < 0) {
        ci = d.CATS.length; d.CATS.push(catName)
        d.CAT_BOOK[ci] = d.BOOKS.indexOf(book)
      }
      if (book.cats.indexOf(ci) < 0) book.cats.push(ci)

      const modName = String(it[4] || '').trim() || catName
      let mi = -1
      for (let j = 0; j < d.MODS.length; j++) {
        if (d.MODS[j][0] === modName && d.MODS[j][1] === ci) { mi = j; break }
      }
      if (mi < 0) { mi = d.MODS.length; d.MODS.push([modName, ci]) }
      if (!d.MODS_BY_CAT[ci]) d.MODS_BY_CAT[ci] = []
      if (d.MODS_BY_CAT[ci].indexOf(mi) < 0) d.MODS_BY_CAT[ci].push(mi)
      if (!d.WORDS_BY_MOD[mi]) d.WORDS_BY_MOD[mi] = []

      // 三级分类（可选）：SUBS[si]=[名称, 所属二级模块]
      const subName = String(it[6] || '').trim()
      let si = -1
      if (subName) {
        for (let j = 0; j < d.SUBS.length; j++) {
          if (d.SUBS[j][0] === subName && d.SUBS[j][1] === mi) { si = j; break }
        }
        if (si < 0) { si = d.SUBS.length; d.SUBS.push([subName, mi]) }
        if (!d.SUBS_BY_MOD[mi]) d.SUBS_BY_MOD[mi] = []
        if (d.SUBS_BY_MOD[mi].indexOf(si) < 0) d.SUBS_BY_MOD[mi].push(si)
        if (!d.WORDS_BY_SUB[si]) d.WORDS_BY_SUB[si] = []
      }

      const rawEx = it[5]
      let ex = rawEx ? parseExample(rawEx) : null
      if (!ex || !ex.en) ex = fallbackExample(en, String(it[2] || ''))
      const idx = d.W.length
      d.W.push([en, String(it[1] || '').trim(), String(it[2] || '').trim(), mi, 0, ex, si])
      d.WORDS_BY_MOD[mi].push(idx)
      if (si >= 0) d.WORDS_BY_SUB[si].push(idx)
      const ni = d.NO_MODULE_CATS.indexOf(ci)
      if (ni >= 0) d.NO_MODULE_CATS.splice(ni, 1)
      added++
    })
  })

  _words = d.W
  _derived = d
  return added
}

// 导入完成后调用：重新合并 extras 并刷新派生数据（内置词索引保持不变）
function reloadExtras() {
  if (!_baseWords) return 0
  return rebuildWithExtras()
}

function words() { return _words || [] }
function baseWords() { return _baseWords || [] }
function derived() { if (!_derived) _derived = buildDerivedFrom(_baseWords || []); return _derived }

module.exports = { META, loadAll, words, baseWords, derived, reloadExtras, parseExample }
