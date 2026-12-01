const { cloud } = require('../../utils/cloud.js')
const wd = require('../../utils/worddata.js')
const state = require('../../utils/state.js')
const ui = require('../../utils/wxui.js')
const qz = require('../../utils/quiz.js')
const share = require('../../utils/share.js')

const COUNT_OPTIONS = [
  { v: 10, label: '10 题' }, { v: 20, label: '20 题' }, { v: 50, label: '50 题' },
  { v: 100, label: '100 题' }, { v: 'all', label: '全部' },
]

Page({
  onShareAppMessage() { return share.message() },
  onShareTimeline() { return share.timeline() },
  data: {
    loading: true,
    // loggedIn=false 为游客模式：全部功能可直接使用，记录保存在本机，登录由用户在右上角主动选择
    loggedIn: false,
    userName: '', syncDot: '',
    stats: { totalWords: 0, done: 0, rate: 0, wrongCount: 0 },
    cfg: { dir: 'en2zh', scope: 'all', count: 20, book: 0, scopeVals: [], linkMods: [] },
    bookNames: [], bookCounts: [],
    scopeCats: [], linkMods: [],
    allCatSelected: false, allModSelected: false,
    countOptions: COUNT_OPTIONS,
    importMsg: '', importBusy: false,
    exportOpen: false, exportBooksList: [], exportMsg: '', exportBusy: false,
  },

  async onShow() {
    // 会话检查：getSession 返回 { data: CloudSession|null, error }
    // 没有账号时进入游客模式：不跳登录页、不弹授权，用户可以先用，登录是自己的选择
    let session = null
    try {
      const r = await getApp().ensureSession()
      const d = r && r.data
      session = d ? (d.user ? d : d.session) : null
    } catch (e) {}
    if (!session || !session.user) {
      getApp().resetSession()
      getApp().globalData.user = null
      state.setLoggedIn(false)
      this.setData({ loggedIn: false, userName: '', syncDot: '' })
      if (this.data.loading) this.loadBooks()
      else this._refreshStats()
      return
    }
    getApp().globalData.user = session.user
    state.setLoggedIn(true)
    this.setData({ loggedIn: true })
    if (!this.data.userName) {
      this.setData({ userName: this._displayName(session.user) })
      this.setData({ syncDot: 'busy' })
      state.syncOnLogin().then(() => { this.setData({ syncDot: '' }); this._refreshStats() })
        .catch(() => this.setData({ syncDot: 'err' }))
    }
    if (this.data.loading) this.loadBooks()
    else this._refreshStats()
  },

  _displayName(u) {
    if (!u) return '已登录'
    if (u.phone) { const p = String(u.phone); return p.slice(0, 3) + '****' + p.slice(-4) }
    return u.nickName || u.name || '微信用户'
  },

  _refreshStats() { this.setData({ stats: qz.stats() }) },

  loadBooks() {
    const self = this
    ui.showLoading({ title: '加载词库…' })
    wd.loadAll().then(() => {
      ui.hideLoading()
      const d = wd.derived()
      const bookNames = d.BOOKS.map(b => b.name)
      const bookCounts = d.BOOKS.map((_, bi) => qz.bookWordCount(bi))
      // 恢复配置
      const st = state.get()
      const saved = st.cfg || {}
      const cfg = Object.assign({}, self.data.cfg, saved.cfg || {})
      if (cfg.book >= bookNames.length || cfg.book < 0) cfg.book = 0
      if (cfg.count !== 'all') cfg.count = Number(cfg.count) || 20
      if (!Array.isArray(cfg.scopeVals)) cfg.scopeVals = []
      if (!Array.isArray(cfg.linkMods)) cfg.linkMods = []
      self.setData({ bookNames, bookCounts, cfg, loading: false })
      if (cfg.scope === 'cat') self._rebuildScope(true)
      self._refreshStats()
    }).catch(err => {
      ui.hideLoading()
      self.setData({ loading: false })
      ui.showToast({ title: '词库加载失败', icon: 'none' })
      console.warn('[词库] 加载失败', (err && err.message) || '')
    })
  },

  _saveCfg() {
    const st = state.get(); st.cfg = st.cfg || {}
    st.cfg.cfg = this.data.cfg
    state.set(st); state.saveLocal()
  },

  // ---- 测验方向 / 题数 ----
  setDir(e) { const cfg = this.data.cfg; cfg.dir = e.currentTarget.dataset.v; this.setData({ cfg }); this._saveCfg() },
  setCount(e) {
    const cfg = this.data.cfg; let v = e.currentTarget.dataset.v
    cfg.count = v === 'all' ? 'all' : Number(v)
    this.setData({ cfg }); this._saveCfg()
  },

  // ---- 题目范围 ----
  setScope(e) {
    const cfg = this.data.cfg
    cfg.scope = e.currentTarget.dataset.v
    if (cfg.scope === 'cat') {
      if (cfg.book >= this.data.bookNames.length) cfg.book = 0
      this.setData({ cfg })
      this._rebuildScope()
    } else {
      cfg.scopeVals = []; cfg.linkMods = []
      this.setData({ cfg, linkMods: [] })
    }
    this._saveCfg()
  },

  onBookChange(e) {
    const cfg = this.data.cfg
    cfg.book = Number(e.detail.value) || 0
    cfg.scopeVals = []; cfg.linkMods = []
    this.setData({ cfg })
    this._rebuildScope()
    this._saveCfg()
  },

  _rebuildScope(keep) {
    const d = wd.derived(), cfg = this.data.cfg
    const cats = ((d.BOOKS[cfg.book] && d.BOOKS[cfg.book].cats) || []).map(ci => ({
      ci, name: d.CATS[ci] || ('大类 ' + ci), count: qz.catWordCount(ci),
    }))
    if (!keep) { cfg.scopeVals = []; cfg.linkMods = [] }
    // 过滤已保存但已不存在的选择
    const validCis = cats.map(c => c.ci)
    cfg.scopeVals = cfg.scopeVals.filter(ci => validCis.indexOf(ci) >= 0)
    this.setData({ scopeCats: cats, cfg }, () => {
      if (cfg.scopeVals.length) this._rebuildLinkMods(true)
      else this.setData({ linkMods: [] }, () => this._updateCounts())
    })
  },

  toggleCat(e) {
    const v = Number(e.currentTarget.dataset.v), cfg = this.data.cfg
    const k = cfg.scopeVals.indexOf(v)
    if (k >= 0) cfg.scopeVals.splice(k, 1); else cfg.scopeVals.push(v)
    this.setData({ cfg }, () => { this._rebuildLinkMods(); this._saveCfg() })
  },

  selAllCat() {
    const cfg = this.data.cfg
    const all = cfg.scopeVals.length === this.data.scopeCats.length && this.data.scopeCats.length > 0
    cfg.scopeVals = all ? [] : this.data.scopeCats.map(c => c.ci)
    this.setData({ cfg }, () => { this._rebuildLinkMods(); this._saveCfg() })
  },
  selClearCat() {
    const cfg = this.data.cfg; cfg.scopeVals = []
    this.setData({ cfg }, () => { this._rebuildLinkMods(); this._saveCfg() })
  },

  _rebuildLinkMods(keep) {
    const d = wd.derived(), cfg = this.data.cfg
    const mods = []
    cfg.scopeVals.forEach(ci => {
      if (!qz.catHasModules(ci)) return
      ;(d.MODS_BY_CAT[ci] || []).forEach(mi => { if (mods.indexOf(mi) < 0) mods.push(mi) })
    })
    if (keep) cfg.linkMods = cfg.linkMods.filter(mi => mods.indexOf(mi) >= 0)
    else cfg.linkMods = mods.slice()
    const list = mods.map(mi => ({ mi, name: d.MODS[mi][0], count: qz.modWordCount(mi) }))
    this.setData({ cfg, linkMods: list }, () => { this._updateCounts(); this._saveCfg() })
  },

  toggleMod(e) {
    const v = Number(e.currentTarget.dataset.v), cfg = this.data.cfg
    const k = cfg.linkMods.indexOf(v)
    if (k >= 0) cfg.linkMods.splice(k, 1); else cfg.linkMods.push(v)
    this.setData({ cfg }, () => this._saveCfg())
  },
  selAllMod() {
    const cfg = this.data.cfg
    const all = cfg.linkMods.length === this.data.linkMods.length && this.data.linkMods.length > 0
    cfg.linkMods = all ? [] : this.data.linkMods.map(m => m.mi)
    this.setData({ cfg }, () => this._saveCfg())
  },
  selClearMod() {
    const cfg = this.data.cfg; cfg.linkMods = []
    this.setData({ cfg }, () => this._saveCfg())
  },

  _updateCounts() {
    const cfg = this.data.cfg
    const allCat = this.data.scopeCats.length > 0 && cfg.scopeVals.length === this.data.scopeCats.length
    const allMod = this.data.linkMods.length > 0 && cfg.linkMods.length === this.data.linkMods.length
    this.setData({ allCatSelected: allCat, allModSelected: allMod })
  },

  // ---- 开始测验 ----
  startQuiz() {
    const cfg = this.data.cfg
    const pool = qz.buildQuestionPool(cfg)
    if (!pool.length) { ui.showToast({ title: '这个词范围里没有题目', icon: 'none' }); return }
    const payload = JSON.stringify({ list: pool, dir: cfg.dir, scope: cfg.scope, scopeVals: cfg.scopeVals, linkMods: cfg.linkMods })
    wx.navigateTo({ url: '/pages/study/study?q=' + encodeURIComponent(payload) })
  },

  // ---- 入口 ----
  openWrongBook() { wx.navigateTo({ url: '/pages/wrongbook/wrongbook' }) },
  openBrowse() { wx.navigateTo({ url: '/pages/browse/browse' }) },

  // ---- 导入 Excel 扩充词库 ----
  async importExcel() {
    if (this.data.importBusy) return
    this.setData({ importBusy: true, importMsg: '正在从微信聊天选择文件…' })
    try {
      const imp = require('../../utils/importer.js')
      const r = await imp.chooseAndImport()
      if (!r) { this.setData({ importBusy: false, importMsg: '已取消选择' }); return }

      const before = this.data.bookNames.length
      const d = wd.derived()
      const bookNames = d.BOOKS.map(b => b.name)
      const bookCounts = d.BOOKS.map((_, bi) => qz.bookWordCount(bi))
      const cfg = this.data.cfg
      // 新单词书：自动切过去，方便立刻测验新词；已有书：保留当前配置
      if (bookNames.length > before && r.added > 0) {
        cfg.book = bookNames.length - 1
        cfg.scope = 'cat'
        cfg.scopeVals = []
        cfg.linkMods = []
        this.setData({ cfg })
        this._saveCfg()
      }
      if (cfg.book >= bookNames.length) cfg.book = 0
      this.setData({ bookNames, bookCounts, cfg, importBusy: false, importMsg: r.message }, () => {
        if (cfg.scope === 'cat') this._rebuildScope(true)
        this._refreshStats()
      })
      ui.showToast({ title: '已新增 ' + r.added + ' 词', icon: 'success' })
    } catch (e) {
      const msg = (e && e.message) || '未知错误'
      this.setData({ importBusy: false, importMsg: '导入失败：' + msg })
      ui.showToast({ title: '导入失败：' + msg.slice(0, 20), icon: 'none' })
    }
  },

  // ---- 导出 Excel 单词本 ----
  openExport() {
    const d = wd.derived()
    const list = d.BOOKS.map((b, bi) => ({ name: b.name, count: qz.bookWordCount(bi), on: true }))
    this.setData({ exportOpen: true, exportBooksList: list })
  },
  closeExport() { if (!this.data.exportBusy) this.setData({ exportOpen: false }) },
  noop() {},
  toggleExportBook(e) {
    const name = e.currentTarget.dataset.name
    const list = this.data.exportBooksList.map(it => it.name === name ? Object.assign({}, it, { on: !it.on }) : it)
    this.setData({ exportBooksList: list })
  },
  expAll() { this.setData({ exportBooksList: this.data.exportBooksList.map(it => Object.assign({}, it, { on: true })) }) },
  expNone() { this.setData({ exportBooksList: this.data.exportBooksList.map(it => Object.assign({}, it, { on: false })) }) },
  async doExport() {
    if (this.data.exportBusy) return
    const selected = this.data.exportBooksList.filter(it => it.on).map(it => it.name)
    if (!selected.length) { ui.showToast({ title: '请至少选择一本单词本', icon: 'none' }); return }
    this.setData({ exportBusy: true, exportMsg: '正在生成 Excel…' })
    try {
      const imp = require('../../utils/importer.js')
      const r = await imp.exportBooks(selected)
      this.setData({ exportBusy: false, exportOpen: false, exportMsg: '已导出 ' + r.count + ' 本（' + r.words + ' 词）' })
      ui.showToast({ title: '已打开 ' + r.count + ' 本单词本', icon: 'success' })
    } catch (e) {
      const msg = (e && e.message) || '未知错误'
      this.setData({ exportBusy: false, exportMsg: '导出失败：' + msg })
      ui.showToast({ title: '导出失败：' + msg.slice(0, 18), icon: 'none' })
    }
  },

  // ---- 云同步（平时自动完成，这里只是"立即同步一次"）----
  async goSync() {
    if (!this.data.loggedIn) { this.goLogin(); return }
    this.setData({ syncDot: 'busy' })
    // 用户主动点同步：允许一次静默重登接管会话，后台自动同步仍然禁止，避免多端互踢。
    state.allowSignIn()
    try {
      await state.saveToCloud(true)
      const pending = state.hasDirty()
      this.setData({ syncDot: pending ? 'err' : '' })
      ui.showToast({ title: pending ? '已存本机，稍后自动重试' : '已同步', icon: pending ? 'none' : 'success' })
    } catch (e) { this.setData({ syncDot: 'err' }); ui.showToast({ title: '已存本机，会自动重试', icon: 'none' }) }
  },

  async doLogout() {
    const ok = await new Promise(res => ui.showModal({ title: '退出登录', content: '退出后本机记录会保留，重新登录即可继续同步。确定退出登录吗？', success: r => res(r.confirm) }))
    if (!ok) return
    try { await cloud.auth.signOut() } catch (e) {}
    getApp().resetSession()
    getApp().globalData.user = null
    state.setLoggedIn(false)
    // 只落盘、不打"待同步"：退出后留在首页，以游客身份继续使用
    state.saveLocal(true)
    this.setData({ loggedIn: false, userName: '', syncDot: '' })
  },

  // 游客主动选择登录/注册：以普通页面压栈打开，右上角可随时返回首页
  goLogin() { wx.navigateTo({ url: '/pages/login/login' }) },
})
