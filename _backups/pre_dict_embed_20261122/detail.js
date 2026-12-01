const wd = require('../../utils/worddata.js')
const state = require('../../utils/state.js')
const ui = require('../../utils/wxui.js')
const qz = require('../../utils/quiz.js')

Page({
  data: {
    ready: false, idx: 0, word: '', wordSize: 64, phonetic: '', pos: '', meaning: '',
    exampleEn: '', exampleZh: '', hasEx: false, starred: false, dictUrl: '',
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
      dictUrl: 'https://www.iciba.com/word?w=' + encodeURIComponent(String(w[0] || '').trim()),
    })
  },

  speak() {
    if (this.data.word) qz.speak(this.data.word)
  },
  speakEx() {
    if (this.data.exampleEn) qz.speak(this.data.exampleEn)
  },
  // 需求1：在线词典。小程序 web-view 需业务域名白名单（iciba 未配置），
  // 故复制链接并提示在浏览器打开，确保功能可用。
  openDict() {
    const url = this.data.dictUrl
    if (!url) return
    wx.setClipboardData({
      data: url,
      success() {
        wx.showModal({
          title: '在线词典',
          content: '词典链接已复制，请粘贴到浏览器打开，查看详细的 AI 释义、英英释义与例句。',
          showCancel: false, confirmText: '知道了',
        })
      },
    })
  },

  toggleStar() {
    const idx = this.data.idx
    const added = qz.toggleWrong(idx)
    state.saveToCloud()
    this.setData({ starred: added })
    ui.showToast({ title: added ? '已加入错题本' : '已移出错题本', icon: added ? 'success' : 'none' })
  },
})
