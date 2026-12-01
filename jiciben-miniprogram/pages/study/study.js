const wd = require('../../utils/worddata.js')
const state = require('../../utils/state.js')
const ui = require('../../utils/wxui.js')
const qz = require('../../utils/quiz.js')
const share = require('../../utils/share.js')

const LETTERS = ['A', 'B', 'C', 'D']

Page({
  onShareAppMessage() { return share.message() },
  onShareTimeline() { return share.timeline() },
  data: {
    ready: false,
    quizList: [], quizIndex: 0,
    dir: 'en2zh', dirLabel: '看英文 · 选中文',
    quizWord: '', quizPhonetic: '',
    options: [], optState: ['', '', '', ''], letters: LETTERS,
    feedback: '', feedbackOk: false, fbDetail: '', exEn: '', exZh: '',
    canNext: false, answerLocked: false,
    right: 0, total: 0, progressPct: 0,
    quizDone: false, rate: 0, comment: '', scopeName: '', ringPct: '0%',
    wrongList: [],
  },

  onLoad(query) {
    const ready = () => this._init(query)
    const d = wd.derived()
    if (!d.W || !d.W.length) wd.loadAll().then(ready).catch(() => this.setData({ ready: true }))
    else ready()
  },

  _init(query) {
    let cfg = { list: [], dir: 'en2zh', scope: 'all', scopeVals: [], linkMods: [] }
    try { if (query.q) cfg = Object.assign(cfg, JSON.parse(decodeURIComponent(query.q))) } catch (e) {}
    this._scopeName = cfg
    const list = (cfg.list && cfg.list.length) ? cfg.list : qz.buildQuestionPool(cfg)
    this.setData({
      ready: true, dir: cfg.dir,
      dirLabel: cfg.dir === 'zh2en' ? '看中文 · 选英文' : (cfg.dir === 'mix' ? '混合测验' : '看英文 · 选中文'),
      quizList: list, total: list.length, right: 0, quizIndex: 0, quizDone: false,
    })
    if (!list.length) { this.setData({ quizDone: true }); this._showResult(); return }
    this._renderQuestion()
  },

  _renderQuestion() {
    const list = this.data.quizList
    const idx = list[this.data.quizIndex]
    if (idx === undefined) { this._showResult(); return }
    const dir = qz.decideDir(this.data.dir)
    this._q = qz.makeQuestion(idx, dir)
    const w = this._q.w
    const word = dir === 'en2zh' ? w[0] : w[2]
    const phonetic = dir === 'en2zh' ? (w[1] || '') : ''
    const pct = Math.round(this.data.quizIndex / list.length * 100)
    this.setData({
      quizWord: word, quizPhonetic: phonetic,
      options: this._q.opts, optState: ['', '', '', ''],
      feedback: '', fbDetail: '', exEn: '', exZh: '',
      canNext: false, answerLocked: false,
      progressPct: pct,
      dirLabel: dir === 'en2zh' ? '看英文 · 选中文' : '看中文 · 选英文',
    })
  },

  pickOption(e) {
    if (this.data.answerLocked) return
    const k = Number(e.currentTarget.dataset.idx)
    const chosen = this.data.options[k]
    const q = this._q, w = q.w, ok = (chosen === q.answer)

    // 进度
    const p = qz.rec(q.i)
    if (ok) { p.r = (p.r || 0) + 1; p.last = Date.now(); qz.hitWrong(q.i) }
    else { p.w = (p.w || 0) + 1; p.last = Date.now(); qz.addWrong(q.i) }
    state.set(state.get()); state.saveLocal()

    const optState = ['', '', '', '']
    q.opts.forEach((t, i) => {
      if (t === q.answer) optState[i] = 'correct'
      else if (i === k) optState[i] = 'wrong'
      else optState[i] = 'dim'
    })

    const ex = qz.wordExample(q.i)
    const detail = q.dir === 'en2zh'
      ? (w[0] + (w[1] ? ' ' + w[1] : '') + ' = ' + w[2])
      : (w[2] + ' = ' + w[0] + (w[1] ? ' ' + w[1] : ''))
    const fb = ok ? '✓ 回答正确' : '✕ 回答错误'
    if (!ok) { this._wrongThis = this._wrongThis || []; this._wrongThis.push(q.i) }

    this.setData({
      optState, answerLocked: true, canNext: true,
      feedback: fb, feedbackOk: ok, fbDetail: detail,
      exEn: ex.en || '', exZh: ex.zh || '',
      right: this.data.right + (ok ? 1 : 0),
    })
  },

  nextQuestion() {
    const ni = this.data.quizIndex + 1
    if (ni >= this.data.quizList.length) {
      this.setData({ quizIndex: ni })
      this._showResult()
    } else {
      this.setData({ quizIndex: ni })
      this._renderQuestion()
    }
  },

  quitQuiz() {
    ui.showModal({
      title: '退出本轮测验', content: '当前进度不会保留，确定退出吗？',
      success: r => { if (r.confirm) wx.navigateBack({ delta: 1 }) },
    })
  },

  speakWord() {
    const w = this._q && this._q.w
    if (w && w[0]) qz.speak(w[0])
  },
  speakEx() {
    if (this.data.exEn) qz.speak(this.data.exEn)
  },

  _showResult() {
    const right = this.data.right
    const wrong = (this.data.total - right) > 0 ? (this.data.total - right) : 0
    const total = this.data.total
    const rate = total ? Math.round(right / total * 100) : 0
    const comment = rate >= 90 ? '太棒了，几乎全对！' : rate >= 75 ? '不错，掌握得挺好' : rate >= 60 ? '还可以，继续巩固' : '需要多练练哦'
    const cfg = this._scopeName || {}
    const d = wd.derived()
    let scopeName = '全部单词'
    if (cfg.scope === 'cat') {
      const names = (cfg.scopeVals || []).map(v => d.CATS[v]).filter(Boolean)
      scopeName = names.length <= 3 ? names.join('、') : (names.slice(0, 3).join('、') + ' 等' + names.length + '项')
      let needMod = false, totalMods = 0
      ;(cfg.scopeVals || []).forEach(c => {
        if (qz.catHasModules(c)) { needMod = true; totalMods += (d.MODS_BY_CAT[c] || []).length }
      })
      if (needMod) scopeName += '（' + (cfg.linkMods || []).length + '/' + totalMods + ' 模块）'
    } else if (cfg.scope === 'wrong') scopeName = '错题重练'

    const wrongList = (this._wrongThis || []).map(i => {
      const w = qz.W()[i] || []
      return { i, en: w[0] || '', phonetic: w[1] || '', zh: w[2] || '' }
    })

    this.setData({
      quizDone: true, rate, comment, scopeName, wrong, right, total, wrongList,
      ringPct: rate + '%',
    })
    state.saveToCloud()
  },

  retryWrong() {
    const list = (this._wrongThis || []).slice()
    if (!list.length) { ui.showToast({ title: '本轮没有错题', icon: 'none' }); return }
    qz.shuffle(list)
    this._wrongThis = []
    this.setData({ quizList: list, total: list.length, right: 0, quizIndex: 0, quizDone: false })
    this._renderQuestion()
  },
  backHome() { wx.navigateBack({ delta: 1 }) },
})
