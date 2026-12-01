const wd = require('../../utils/worddata.js')
const state = require('../../utils/state.js')
const ui = require('../../utils/wxui.js')
const qz = require('../../utils/quiz.js')
const share = require('../../utils/share.js')

Page({
  onShareAppMessage() { return share.message() },
  onShareTimeline() { return share.timeline() },
  data: {
    ready: false, level: 'book',
    bookQuery: '', catQuery: '', query: '',
    bookList: [], catList: [],
    book: null, cat: null,
    viewMode: 'both', hiddenSide: null,
    shuffled: true, revealed: {},
    modFilter: [], modList: [], modListOpen: false, modFilterLabel: '全部',
    subFilter: [], subList: [],
    groups: [], countText: '', countTextTotal: 0,
  },

  onLoad() {
    const ready = () => this._renderBooks()
    const d = wd.derived()
    if (!d.W || !d.W.length) wd.loadAll().then(ready).catch(() => this.setData({ ready: true }))
    else ready()
  },
  // 从详情页加入/移出错题本后返回，重新渲染词表以同步 ✓/＋ 状态（与网页版一致）
  // 需求3：返回后恢复进入详情前的滚动位置（如第50个词），不回到第一个。
  onShow() {
    if (this.data.ready && this.data.level === 'words') {
      this._renderWords(() => {
        if (this._savedScroll != null) {
          const s = this._savedScroll
          this._savedScroll = null
          setTimeout(() => { try { wx.pageScrollTo({ scrollTop: s, duration: 0 }) } catch (e) {} }, 30)
        }
      })
    }
  },
  // 向下滑单词时自动收起分类面板；回到词表顶部时重新显示（也可点分类按钮打开）
  onPageScroll(e) {
    this._scrollTop = e.scrollTop
    const open = this.data.modListOpen
    if (open && e.scrollTop > 20) this.setData({ modListOpen: false })
    else if (!open && e.scrollTop <= 4 && (this.data.modList || []).length > 1) this.setData({ modListOpen: true })
  },

  _hasChinese(s) { return /[\u3400-\u9fff]/.test(String(s)) },

  // ---- 第1级 单词书 ----
  _renderBooks() {
    const d = wd.derived()
    const q = this.data.bookQuery.trim().toLowerCase()
    const list = d.BOOKS.map((bk, bi) => {
      let count = 0
      ;(bk.cats || []).forEach(ci => { count += qz.catWordCount(ci) })
      return { bi, name: bk.name, count, catCount: (bk.cats || []).length }
    }).filter(b => {
      if (!q) return true
      if (b.name.toLowerCase().indexOf(q) >= 0) return true
      // 书中英文单词匹配
      const mis = []
      ;(d.BOOKS[b.bi].cats || []).forEach(ci => (d.MODS_BY_CAT[ci] || []).forEach(mi => mis.push(mi)))
      for (const mi of mis) {
        for (const i of (d.WORDS_BY_MOD[mi] || [])) {
          const w = d.W[i]
          if (String(w[0]).toLowerCase().indexOf(q) >= 0 || String(w[2]).toLowerCase().indexOf(q) >= 0) return true
        }
      }
      return false
    })
    this.setData({ ready: true, level: 'book', bookList: list })
  },
  onBookSearch(e) { this.setData({ bookQuery: e.detail.value }, () => this._renderBooks()) },

  enterBook(e) {
    const bi = e.currentTarget.dataset.bi
    this.setData({ book: bi, cat: null, catQuery: '' })
    this._renderCats()
  },

  // ---- 第2级 大类 ----
  _renderCats() {
    const d = wd.derived(), bi = this.data.book
    const q = this.data.catQuery.trim().toLowerCase()
    const cis = (d.BOOKS[bi] && d.BOOKS[bi].cats) || []
    // 00_全部词汇单元：置顶，显示本书全部单词（ci=-1 作全书哨兵）
    let bookTotal = 0
    cis.forEach(ci => { bookTotal += qz.catWordCount(ci) })
    const list = [{ ci: -1, no: '00', name: '00. 全部词汇单元', count: bookTotal }].concat(
      cis.map(ci => {
        const nm = d.CATS[ci] || ('大类 ' + ci)
        const m = /^(\d{1,2})\s*[.．、]/.exec(nm)
        return { ci, no: m ? m[1] : String(ci + 1), name: nm, count: qz.catWordCount(ci) }
      }).filter(c => {
        if (!q) return true
        if (c.name.toLowerCase().indexOf(q) >= 0) return true
        ;(d.MODS_BY_CAT[c.ci] || []).forEach(mi => {
          for (const i of (d.WORDS_BY_MOD[mi] || [])) {
            const w = d.W[i]
            if (String(w[0]).toLowerCase().indexOf(q) >= 0 || String(w[2]).toLowerCase().indexOf(q) >= 0) c._hit = true
          }
        })
        return !!c._hit
      })
    )
    this.setData({ level: 'cat', catList: list })
  },
  onCatSearch(e) { this.setData({ catQuery: e.detail.value }, () => this._renderCats()) },

  enterCat(e) {
    let ci = e.currentTarget.dataset.ci
    if (ci === -1) ci = null   // 00_全部词汇单元 → 全书
    this.setData({ cat: ci, query: '', revealed: {}, modFilter: [], subFilter: [], modListOpen: false })
    this._renderWords()
  },

  // ---- 第3级 词表 ----
  onWordSearch(e) { this.setData({ query: e.detail.value }, () => this._renderWords()) },
  setViewMode(e) {
    const v = e.currentTarget.dataset.v
    this.setData({ viewMode: v, hiddenSide: v === 'zh' ? 'en' : (v === 'en' ? 'zh' : null), revealed: {} }, () => this._renderWords())
  },
  toggleOrder() { this.setData({ shuffled: !this.data.shuffled }, () => this._renderWords()) },

  _renderWords(cb) {
    const d = wd.derived(), W = d.W
    const q = this.data.query.trim().toLowerCase()
    let cis = []
    if (this.data.cat !== null) cis = [this.data.cat]
    else if (this.data.book !== null && d.BOOKS[this.data.book]) cis = (d.BOOKS[this.data.book].cats || []).slice()
    else cis = d.CATS.map((_, i) => i)

    let modIdx = [], modList = []
    const sel = Array.isArray(this.data.modFilter) ? this.data.modFilter : []
    ;(d.MODS || []).forEach((m, mi) => {
      if (cis.indexOf(m[1]) < 0) return
      modList.push({ mi, name: m[0], on: sel.indexOf(mi) >= 0 })
      if (sel.length === 0 || sel.indexOf(mi) >= 0) modIdx.push(mi)
    })

    // 点选唯一二级分类且它有三级分类时，按三级分组展示；否则仍按二级
    let singleMod = -1
    if (sel.length === 1) {
      const mm = sel[0]
      if (((d.SUBS_BY_MOD[mm] || []).some(si => (d.WORDS_BY_SUB[si] || []).length > 0))) singleMod = mm
    }
    const rawSub = Array.isArray(this.data.subFilter) ? this.data.subFilter : []
    const subList = singleMod >= 0
      ? (d.SUBS_BY_MOD[singleMod] || []).filter(si => (d.WORDS_BY_SUB[si] || []).length > 0)
        .map(si => ({ si, name: d.SUBS[si][0], count: (d.WORDS_BY_SUB[si] || []).length, on: rawSub.indexOf(si) >= 0 }))
      : []
    const subSel = rawSub.filter(si => subList.some(s => s.si === si))

    const modFilterLabel = singleMod >= 0
      ? (subSel.length === 0 ? ((d.MODS[singleMod] && d.MODS[singleMod][0]) || '全部')
        : (subSel.length === 1 ? ((d.SUBS[subSel[0]] && d.SUBS[subSel[0]][0]) || '三级')
          : ('三级已选 ' + subSel.length + ' 项')))
      : (sel.length === 0 ? '全部' : ('已选 ' + sel.length + ' 项'))

    let groupDefs = []
    if (singleMod >= 0) {
      ;(d.SUBS_BY_MOD[singleMod] || []).forEach(si => {
        if (subSel.length && subSel.indexOf(si) < 0) return
        groupDefs.push({ key: 's' + si, name: d.SUBS[si][0], ids: (d.WORDS_BY_SUB[si] || []).slice() })
      })
      if (!subSel.length) {
        const done = {}
        groupDefs.forEach(g => g.ids.forEach(i => { done[i] = 1 }))
        const rest = (d.WORDS_BY_MOD[singleMod] || []).filter(i => !done[i])
        if (rest.length) groupDefs.push({ key: 'm' + singleMod, name: d.MODS[singleMod][0], ids: rest })
      }
    } else {
      groupDefs = modIdx.map(mi => ({ key: 'm' + mi, name: d.MODS[mi][0], ids: (d.WORDS_BY_MOD[mi] || []).slice() }))
    }
    if (this.data.shuffled && !q) groupDefs = qz.shuffle(groupDefs.slice())

    const revealed = this.data.revealed || {}
    let total = 0
    const groups = groupDefs.map(g => {
      let ids = g.ids.filter(i => {
        const w = W[i]
        return !q || String(w[0]).toLowerCase().indexOf(q) >= 0 || String(w[2]).toLowerCase().indexOf(q) >= 0
      })
      if (this.data.shuffled && !q) ids = qz.shuffle(ids.slice())
      total += ids.length
      const words = ids.map(i => {
        const w = W[i], ex = qz.wordExample(i)
        return {
          i, en: w[0] || '', phonetic: w[1] || '', zh: w[2] || '',
          revealed: !!revealed[i], inWrong: qz.inWrong(i), hasEx: !!(ex && ex.en),
        }
      })
      return { key: g.key, name: g.name, count: ids.length, words }
    }).filter(g => g.count > 0)

    this.setData({
      level: 'words', groups, countTextTotal: total, modList, subList, subFilter: subSel, modFilterLabel,
      countText: '共 ' + total + ' 词',
    }, () => { if (typeof cb === 'function') cb() })
  },

  // ---- 交互 ----
  tapCard(e) {
    const i = e.currentTarget.dataset.i
    if (!this.data.hiddenSide) {
      ui.showToast({ title: '点击右侧图标加入错题或看详情', icon: 'none' })
      return
    }
    const revealed = this.data.revealed || {}
    revealed[i] = !revealed[i]
    this.setData({ revealed }, () => this._renderWords())
  },
  addWrong(e) {
    const i = e.currentTarget.dataset.i
    const added = qz.toggleWrong(i)
    state.saveToCloud()
    ui.showToast({ title: added ? '已加入错题本' : '已移出错题本', icon: added ? 'success' : 'none' })
    this._renderWords()
  },
  speakWord(e) {
    const en = e.currentTarget.dataset.en
    if (en) qz.speak(en)
  },
  // 需求5：点被遮挡的一侧即显示；再次点击重新遮挡
  tapMask(e) {
    const ds = e.currentTarget.dataset
    if (ds.side !== this.data.hiddenSide) return
    const i = Number(ds.i)
    const revealed = this.data.revealed || {}
    revealed[i] = !revealed[i]
    this.setData({ revealed }, () => this._renderWords())
  },
  // 下级分类筛选：二级可多选；选中唯一二级后展开三级，三级也可多选；"全部"清空
  toggleModList() { this.setData({ modListOpen: !this.data.modListOpen }) },
  pickMod(e) {
    const raw = e.currentTarget.dataset.mi
    const sel = Array.isArray(this.data.modFilter) ? this.data.modFilter.slice() : []
    if (raw === '' || raw === undefined) {
      sel.length = 0
    } else {
      const mi = Number(raw), at = sel.indexOf(mi)
      if (at >= 0) sel.splice(at, 1); else sel.push(mi)
    }
    this.setData({ modFilter: sel, subFilter: [] }, () => this._renderWords())
  },
  pickSub(e) {
    const raw = e.currentTarget.dataset.si
    const sel = Array.isArray(this.data.subFilter) ? this.data.subFilter.slice() : []
    if (raw === '' || raw === undefined) {
      sel.length = 0
    } else {
      const si = Number(raw), at = sel.indexOf(si)
      if (at >= 0) sel.splice(at, 1); else sel.push(si)
    }
    this.setData({ subFilter: sel }, () => this._renderWords())
  },
  goDetail(e) {
    const i = e.currentTarget.dataset.i
    this._savedScroll = this._scrollTop || 0  // 需求3：记录滚动位置，返回时恢复
    wx.navigateTo({ url: '/pages/detail/detail?i=' + i })
  },
  revealAll() {
    if (!this.data.hiddenSide) { ui.showToast({ title: '当前已是全部显示', icon: 'none' }); return }
    const revealed = {}
    this.data.groups.forEach(g => g.words.forEach(w => { revealed[w.i] = true }))
    this.setData({ revealed }, () => { this._renderWords(); ui.showToast({ title: '已全部展开', icon: 'none' }) })
  },
  hideAll() {
    this.setData({ revealed: {} }, () => { this._renderWords(); ui.showToast({ title: '已全部收起', icon: 'none' }) })
  },
})
