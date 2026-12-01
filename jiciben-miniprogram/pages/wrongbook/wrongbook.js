const wd = require('../../utils/worddata.js')
const state = require('../../utils/state.js')
const ui = require('../../utils/wxui.js')
const qz = require('../../utils/quiz.js')
const share = require('../../utils/share.js')

Page({
  onShareAppMessage() { return share.message() },
  onShareTimeline() { return share.timeline() },
  data: { ready: false, count: 0, times: 0, list: [] },

  onShow() {
    const ready = () => this._render()
    const d = wd.derived()
    if (!d.W || !d.W.length) wd.loadAll().then(ready).catch(() => this.setData({ ready: true }))
    else ready()
  },

  _render() {
    const st = state.get()
    const wb = st.wrongbook || {}
    const idxs = qz.wrongIndexes()
    let times = 0
    const W = qz.W()
    const list = idxs.map(i => {
      const w = W[i] || []
      times += (wb[i] && wb[i].w) || 0
      return { i, en: w[0] || '', phonetic: w[1] || '', zh: w[2] || '', w: (wb[i] && wb[i].w) || 0 }
    })
    this.setData({ ready: true, count: list.length, times, list })
  },

  practice() {
    const list = qz.wrongIndexes()
    if (!list.length) { ui.showToast({ title: '暂无错题', icon: 'none' }); return }
    qz.shuffle(list)
    const payload = JSON.stringify({ list, dir: 'en2zh', scope: 'wrong', scopeVals: [], linkMods: [] })
    wx.navigateTo({ url: '/pages/study/study?q=' + encodeURIComponent(payload) })
  },

  openDetail(e) {
    const i = e.currentTarget.dataset.i
    wx.navigateTo({ url: '/pages/detail/detail?i=' + i })
  },

  clearAll() {
    ui.showModal({
      title: '清空错题本', content: '确定清空全部错题吗？此操作不可恢复。',
      success: r => {
        if (!r.confirm) return
        qz.clearWrong()
        state.saveToCloud()
        this._render()
        ui.showToast({ title: '已清空', icon: 'success' })
      },
    })
  },
})
