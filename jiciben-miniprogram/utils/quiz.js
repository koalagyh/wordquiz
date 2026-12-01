// 测验/词库核心逻辑：与网页版 index.html 对齐
// 统一封装：进度/错题本、统计、选题池、出题、方向、例句、朗读
const wd = require('./worddata.js')
const state = require('./state.js')

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    const t = a[i]; a[i] = a[j]; a[j] = t
  }
  return a
}

function W() { return wd.derived().W }

// ---- 进度 / 错题本 ----
// 与网页版一致：progress[i]={r,w,last}；wrongbook[i]={w,r,last}
function rec(i) {
  const st = state.get()
  if (!st.progress) st.progress = {}
  if (!st.progress[i]) st.progress[i] = { r: 0, w: 0 }
  return st.progress[i]
}
function wrongIndexes() {
  const st = state.get()
  const wb = st.wrongbook || st.wrong || {}
  const WArr = W()
  return Object.keys(wb).map(k => parseInt(k, 10))
    .filter(i => isFinite(i) && i >= 0 && i < WArr.length && wb[i] && (wb[i].w || 0) > 0)
}
function inWrong(i) {
  const st = state.get()
  const wb = st.wrongbook || st.wrong || {}
  return !!(wb[i] && (wb[i].w || 0) > 0)
}
function addWrong(i) {
  const st = state.get()
  if (!st.wrongbook) st.wrongbook = {}
  const e = st.wrongbook[i] || { w: 0, r: 0, last: 0 }
  e.w = (e.w || 0) + 1; e.last = Date.now()
  st.wrongbook[i] = e
  state.set(st); state.saveLocal()
}
function hitWrong(i) { // 答对时，若此前是错题，累计 r
  const st = state.get()
  if (!st.wrongbook) st.wrongbook = {}
  if (st.wrongbook[i]) {
    st.wrongbook[i].r = (st.wrongbook[i].r || 0) + 1
    state.set(st); state.saveLocal()
  }
}
function clearWrong() {
  const st = state.get(); st.wrongbook = {}
  state.set(st); state.saveLocal()
}
// 开关错题本：已加入则移出，未加入则加入（与网页版一致，避免误按）
function toggleWrong(i) {
  const st = state.get()
  if (!st.wrongbook) st.wrongbook = {}
  if (st.wrongbook[i] && (st.wrongbook[i].w || 0) > 0) {
    delete st.wrongbook[i]
    state.set(st); state.saveLocal()
    return false // 已移出
  }
  st.wrongbook[i] = { w: 1, r: 0, last: Date.now() }
  state.set(st); state.saveLocal()
  return true // 已加入
}

// ---- 朗读：英式真人发音 + 拟人断句/停顿（与网页/APK 一致）----
// 单词整词播放；例句按标点/从句切成语义段，逐段播放并在段间插入停顿，语速略降，模拟播音员。
let _audio = null
let _speakToken = 0
let _speakTimer = null
let _audioFailAt = 0

// 所有音源都失败时给一次提示（10 秒内不重复），否则用户只看到“点了没反应”
// 这里把底层错误一起记下来：真机上最常见的是“音频域名不在 downloadFile 合法域名里”
// （errCode 10003 / errMsg 含 domain），和普通网络失败要区分开，否则没法定位。
function notifyAudioFail(err) {
  const now = Date.now()
  if (now - _audioFailAt < 10000) return
  _audioFailAt = now
  const raw = String((err && (err.errMsg || err.errCode || err.message)) || '')
  try { console.warn('[发音] 播放失败', raw, err) } catch (e) {}
  const domainBlocked = /domain|10003/i.test(raw)
  try {
    wx.showToast({
      title: domainBlocked ? '发音域名未配置，暂不可用' : '发音加载失败，请检查网络',
      icon: 'none',
      duration: 2200,
    })
  } catch (e) {}
}

// 按句末标点切分。不能用后行断言 (?<=)：iOS 16.4 以下的 JavaScriptCore 不支持，
// 正则是字面量，会在解析阶段直接抛 SyntaxError，导致整个 quiz.js 加载失败（整页白屏）。
function splitSentences(t) {
  const out = []
  const enders = '.!?。！？;；:—–'
  let start = 0
  for (let i = 0; i < t.length; i++) {
    if (enders.indexOf(t[i]) < 0) continue
    let j = i + 1
    while (j < t.length && enders.indexOf(t[j]) >= 0) j++ // "?!" "…" 这类连续标点一起算句末
    if (j >= t.length || /\s/.test(t[j])) {
      const seg = t.slice(start, j).trim()
      if (seg) out.push(seg)
      start = j
      i = j - 1
    }
  }
  const rest = t.slice(start).trim()
  if (rest) out.push(rest)
  return out
}

// 把长句切成适合朗读的语义段（保留标点，尽量 3~12 词一段）
function splitForSpeech(text) {
  const t = String(text).trim()
  if (!t) return []
  const rough = splitSentences(t)
  const parts = []
  rough.forEach(seg => {
    seg = seg.trim(); if (!seg) return
    const words = seg.split(/\s+/)
    if (words.length > 12 && /,\s/.test(seg)) {
      const sub = seg.split(/,\s+/)
      sub.forEach((s, i) => { const x = s.trim(); if (x) parts.push(x + (i < sub.length - 1 ? ',' : '')) })
    } else parts.push(seg)
  })
  const merged = []
  parts.forEach(p => {
    const wc = p.replace(/[^A-Za-z0-9']+/g, ' ').trim().split(/\s+/).filter(Boolean).length
    if (merged.length && wc < 3) merged[merged.length - 1] += ' ' + p
    else merged.push(p)
  })
  return merged.length ? merged : [t]
}

// 播放单个片段：多在线源依次兜底；成功回调 ok，彻底失败回调 fail
function playSegment(text, token, rate, ok, fail) {
  const hasSpace = /\s/.test(text)
  const q = encodeURIComponent(text)
  const youdaoEn = 'https://dict.youdao.com/dictvoice?audio=' + q + '&type=1'
  const youdaoAlt = 'https://dict.youdao.com/dictvoice?audio=' + q + '&type=' + (hasSpace ? 2 : 1)
  const baidu = 'https://fanyi.baidu.com/gettts?lan=en&text=' + q + '&spd=3&source=web'
  // 有道 dictvoice 对整句（含空格）基本都返回 500，只有单词可用；百度 TTS 整句稳定。
  // 所以：单词先用有道英式真人，例句先用百度，避免先等两次失败才出声。
  const urls = hasSpace ? [baidu, youdaoAlt, youdaoEn] : [youdaoEn, baidu, youdaoAlt]
  let idx = 0
  let lastErr = null
  const playNext = () => {
    if (token !== _speakToken) return
    if (idx >= urls.length) { fail(lastErr); return }
    const src = urls[idx++]
    try {
      if (_audio) { try { _audio.stop(); _audio.destroy() } catch (e) {} }
      const a = wx.createInnerAudioContext()
      _audio = a
      try { a.obeyMuteSwitch = false } catch (e) {} // iOS 静音键下也要出声
      try { a.volume = 1 } catch (e) {}
      try { a.playbackRate = rate || 1 } catch (e) {}
      let ended = false, canplay = false, endTimer = null
      const failOne = () => { if (ended || token !== _speakToken) return; ended = true; try { a.destroy() } catch (e) {}; playNext() }
      const finish = () => { if (ended || token !== _speakToken) return; ended = true; if (endTimer) clearTimeout(endTimer); try { a.destroy() } catch (e) {}; ok() }
      a.onError((res) => { lastErr = res || lastErr; if (canplay) finish(); else failOne() })
      a.onCanplay(() => {
        if (canplay) return; canplay = true
        // 部分机型 onEnded 不稳：按音频时长兜底推进
        const d = a.duration
        if (d && isFinite(d) && d > 0 && d < 60) endTimer = setTimeout(finish, d * 1000 + 250)
      })
      a.onEnded(finish)
      a.src = src
      a.play()
      // 仅当迟迟未能加载(无 canplay)才切下一源
      setTimeout(() => { if (!ended && !canplay) failOne() }, 6000)
    } catch (e) { playNext() }
  }
  playNext()
}

function speak(text) {
  if (!text) return
  const t = String(text).trim()
  if (!t) return
  const token = ++_speakToken
  if (_speakTimer) { clearTimeout(_speakTimer); _speakTimer = null }
  if (_audio) { try { _audio.stop(); _audio.destroy() } catch (e) {}; _audio = null }

  const hasSpace = /\s/.test(t)
  // 单词：整词播放
  if (!hasSpace) {
    playSegment(t, token, 1, () => {}, notifyAudioFail)
    return
  }
  // 例句：语义分段 + 停顿 + 略降语速
  const segs = splitForSpeech(t)
  let i = 0
  const next = () => {
    if (token !== _speakToken) return
    if (i >= segs.length) return
    const seg = segs[i++]
    playSegment(seg, token, 0.94, () => {
      if (token !== _speakToken) return
      if (i < segs.length) {
        const gap = /[.!?。！？;；]$/.test(seg) ? 380 : 260
        _speakTimer = setTimeout(next, gap)
      }
    }, (err) => {
      if (token !== _speakToken) return
      if (i === 1) notifyAudioFail(err) // 第一段就全失败，基本是网络/域名问题，提示一次
      if (i < segs.length) _speakTimer = setTimeout(next, 200)
    })
  }
  next()
}

function stats() {
  const st = state.get()
  const pr = st.progress || {}
  let done = 0, right = 0, total = 0
  Object.keys(pr).forEach(k => {
    const p = pr[k]; const r = p.r || 0, w = p.w || 0
    if (r + w > 0) done++
    right += r; total += r + w
  })
  return {
    totalWords: W().length,
    done,
    rate: total ? Math.round(right / total * 100) : 0,
    wrongCount: wrongIndexes().length,
  }
}

// ---- 派生数据 ----
function modWordCount(mi) { return (wd.derived().WORDS_BY_MOD[mi] || []).length }
function catWordCount(ci) {
  const d = wd.derived(); let n = 0
  ;(d.MODS_BY_CAT[ci] || []).forEach(mi => { n += (d.WORDS_BY_MOD[mi] || []).length })
  return n
}
function bookWordCount(bi) {
  const d = wd.derived(); let n = 0
  ;((d.BOOKS[bi] && d.BOOKS[bi].cats) || []).forEach(ci => { n += catWordCount(ci) })
  return n
}
function catHasModules(ci) {
  const d = wd.derived()
  return d.NO_MODULE_CATS.indexOf(ci) < 0 && (d.MODS_BY_CAT[ci] || []).length > 0
}

// ---- 选题池 ----
// cfg: {dir,scope,count,book,scopeVals,linkMods}
function buildQuestionPool(cfg) {
  const d = wd.derived(), WArr = d.W
  let idx = []
  if (cfg.scope === 'cat') {
    const catSet = {}, modSet = {}
    ;(cfg.scopeVals || []).forEach(c => { catSet[c] = 1 })
    ;(cfg.linkMods || []).forEach(m => { modSet[m] = 1 })
    for (let k = 0; k < WArr.length; k++) {
      const mi = WArr[k][3]
      if (mi === undefined || mi === null || !d.MODS[mi]) continue
      const ci = d.MODS[mi][1]
      if (!catSet[ci]) continue
      if (!catHasModules(ci) || modSet[mi]) idx.push(k)
    }
  } else if (cfg.scope === 'all') {
    for (let i = 0; i < WArr.length; i++) idx.push(i)
  } else if (cfg.scope === 'wrong') {
    idx = wrongIndexes()
  }
  idx = shuffle(idx)
  return cfg.count === 'all' ? idx : idx.slice(0, cfg.count)
}

function decideDir(dir) {
  if (dir === 'mix') return Math.random() < 0.5 ? 'en2zh' : 'zh2en'
  return dir
}

function makeQuestion(i, dir) {
  const d = wd.derived(), WArr = d.W, w = WArr[i]
  const answer = dir === 'en2zh' ? w[2] : w[0]
  const pool = [], used = {}; used[answer] = 1
  const same = [], any = []
  for (let k = 0; k < WArr.length; k++) {
    if (k === i) continue
    const t = dir === 'en2zh' ? WArr[k][2] : WArr[k][0]
    if (!t || used[t]) continue
    if (WArr[k][3] === w[3]) same.push(t); else any.push(t)
  }
  const cand = shuffle(same).concat(shuffle(any))
  for (let m = 0; m < cand.length && pool.length < 3; m++) {
    if (!used[cand[m]]) { used[cand[m]] = 1; pool.push(cand[m]) }
  }
  return { i, dir, w, answer, opts: shuffle([answer].concat(pool)) }
}

// ---- 例句 ----
function parseExample(raw) {
  if (!raw) return { en: '', zh: '' }
  const cjk = /[\u3400-\u9fff]/
  let en = '', zh = ''
  String(raw).split(/[\n\r]+/).forEach(line => {
    const t = line.replace(/\u00a0/g, ' ').trim()
    if (!t) return
    if (cjk.test(t)) zh += (zh ? ' ' : '') + t
    else en += (en ? ' ' : '') + t
  })
  return { en: en.trim(), zh: zh.trim() }
}
function wordExample(i) {
  const w = W()[i]; if (!w || !w[5]) return { en: '', zh: '' }
  if (typeof w[5] === 'string') return parseExample(w[5])
  return { en: w[5].en || '', zh: w[5].zh || '' }
}

module.exports = {
  shuffle, rec, wrongIndexes, inWrong, addWrong, hitWrong, clearWrong, toggleWrong, speak, stats,
  modWordCount, catWordCount, bookWordCount, catHasModules,
  buildQuestionPool, decideDir, makeQuestion, parseExample, wordExample, W,
}
