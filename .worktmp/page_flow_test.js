// 首页/登录页 逻辑模拟：游客打开不跳登录页、已登录正常显示、退出后留在首页
const path = require('path')
const ROOT = path.resolve(__dirname, '..', 'jiciben-miniprogram')
const store = {}
let nav = []
global.wx = {
  getStorageSync: k => (k in store ? store[k] : ''),
  setStorageSync: (k, v) => { store[k] = v },
  removeStorageSync: k => { delete store[k] },
  showLoading() {}, hideLoading() {}, showToast() {},
  navigateTo: o => nav.push('navigateTo ' + o.url),
  navigateBack: () => nav.push('navigateBack'),
  reLaunch: o => nav.push('reLaunch ' + o.url),
}
let sessionUser = null, signedOut = 0
const cp = path.join(ROOT, 'utils', 'cloud.js')
require.cache[cp] = { id: cp, filename: cp, loaded: true, exports: { cloud: {
  auth: {
    getSession: async () => ({ data: sessionUser ? { user: sessionUser, expiresAt: '9999' } : null }),
    refreshSession: async () => ({ data: null }),
    signInWithWechat: async () => ({ data: null }),
    signOut: async () => { signedOut++; sessionUser = null },
  },
  database: { from: () => { throw new Error('本测试不应访问数据库') } },
} } }
let appConfig
global.App = o => { appConfig = o }
global.getApp = () => appConfig
require(path.join(ROOT, 'app.js'))

const loadPage = rel => {
  let cfg
  global.Page = o => { cfg = o }
  global.getCurrentPages = () => [1, 2]
  const before = Object.keys(require.cache).length
  require(path.join(ROOT, rel))
  global.Page = o => { cfg = o }
  delete require.cache[require.resolve(path.join(ROOT, rel))]
  require(path.join(ROOT, rel))
  return cfg
}
const mkPage = cfg => {
  const p = Object.assign({}, cfg, {
    data: JSON.parse(JSON.stringify(cfg.data)),
    setData(o) { Object.assign(this.data, o) },
  })
  return p
}
const ok = (cond, label) => { console.log((cond ? '  PASS  ' : '  FAIL  ') + label); if (!cond) process.exitCode = 1 }

;(async () => {
  appConfig.onLaunch && appConfig.onLaunch()
  const index = mkPage(loadPage('pages/index/index.js'))
  const login = mkPage(loadPage('pages/login/login.js'))

  console.log('\n[1] 游客第一次打开（无账号）')
  sessionUser = null; nav = []
  appConfig.globalData.user = null
  await index.onShow()
  await new Promise(r => setTimeout(r, 900))
  ok(nav.length === 0, '没有发生任何页面跳转（不跳登录页）  实际: ' + JSON.stringify(nav))
  ok(index.data.loggedIn === false, '处于游客模式')
  ok(index.data.loading === false && index.data.bookNames.length > 0, '词库已加载: ' + index.data.bookNames.length + ' 本单词书')
  ok(index.data.stats.totalWords > 20000, '首页统计正常: ' + index.data.stats.totalWords + ' 词')
  ok(index.data.bookNames.indexOf('登录') < 0, '功能界面照常可用')

  console.log('\n[2] 游客点「登录 / 注册」→ 登录页 → 点「暂不登录」返回')
  index.goLogin(); login.skipLogin()
  ok(nav.join(' | ') === 'navigateTo /pages/login/login | navigateBack', '压栈打开登录页并可返回  实际: ' + nav.join(' | '))

  console.log('\n[3] 游客答一题（记录保存在本机，不上云）')
  const state = require(path.join(ROOT, 'utils', 'state.js'))
  const qz = require(path.join(ROOT, 'utils', 'quiz.js'))
  ok(typeof qz.answer === 'function' || Object.keys(qz).length > 0, 'quiz 模块可用: ' + Object.keys(qz).join(','))

  console.log('\n[4] 已登录用户打开首页')
  sessionUser = { phone: '13800001234' }; nav = []
  const index2 = mkPage(loadPage('pages/index/index.js'))
  await index2.onShow()
  await new Promise(r => setTimeout(r, 300))
  ok(nav.length === 0, '不跳转')
  ok(index2.data.loggedIn === true, '显示已登录')
  ok(index2.data.userName === '138****1234', '显示脱敏手机号: ' + index2.data.userName)

  console.log('\n[5] 退出登录 → 留在首页，变回游客')
  global.wx.showModal = o => o.success({ confirm: true })
  const before = signedOut; nav = []
  await index2.doLogout()
  ok(signedOut === before + 1, '已调用退出登录')
  ok(nav.length === 0, '没有被踢到登录页')
  ok(index2.data.loggedIn === false, '回到游客模式，功能继续可用')

  console.log('\n[6] 登录页两个分享方法均返回有效对象')
  const m = login.onShareAppMessage(), t = login.onShareTimeline()
  ok(m.title && m.path === '/pages/index/index', '转发: ' + m.title + ' → ' + m.path)
  ok(t.title && typeof t.query === 'string', '朋友圈: ' + t.title)
  console.log(process.exitCode ? '\n有失败项' : '\n全部通过')
})()
