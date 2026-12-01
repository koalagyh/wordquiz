// 游客模式 + 登录合并 流程模拟（Node 下模拟 wx 与 cloud）
const path = require('path')
const ROOT = path.resolve(__dirname, '..', 'jiciben-miniprogram')

// ---------- 模拟微信本地存储 ----------
const store = {}
global.wx = {
  getStorageSync: k => (k in store ? store[k] : ''),
  setStorageSync: (k, v) => { store[k] = JSON.parse(JSON.stringify(v)) },
  removeStorageSync: k => { delete store[k] },
  login: opts => opts.fail && opts.fail({ errMsg: 'login:fail mock' }),
  getAccountInfoSync: () => ({ miniProgram: { appId: 'mock' } }),
}

// ---------- 模拟云端 ----------
const T0 = 1700000000000, T1 = T0 + 3600 * 1000
const session = { user: null, failSelect: false, calls: [] }
let cloudRow = null
const cloudPayload = () => ({
  v: 5, WRef: [], CATS: [], MODS: [], BOOKS: ['云端书名'], NMC: { a: 'A' },
  progress: { 5: { r: 3, w: 0, last: T0 }, 7: { r: 1, w: 2, last: T0 } },
  wrongbook: { 3: { w: 1, r: 0, last: T0 } },
  extras: { 云端导入书: [['cloudword', '', 'n.', 0, 0, '', 0]] },
  cfg: { cfg: { dir: 'zh2en', count: 50 } },
  ts: T0,
})
const mkQuery = () => {
  const q = {
    select() { return q },
    eq() { return q },
    maybeSingle() {
      session.calls.push('select')
      if (session.failSelect) return Promise.resolve({ error: { message: 'network error' } })
      return Promise.resolve({ data: cloudRow ? { id: cloudRow.id, payload: cloudRow.payload } : null })
    },
  }
  // 与真实 SDK 一致：update/insert 返回构建器，调用 .select() 时才真正执行
  const writer = (kind, payload) => {
    const w = {
      eq() { return w },
      select() {
        session.calls.push(kind)
        if (kind === 'update') cloudRow.payload = JSON.parse(JSON.stringify(payload))
        else cloudRow = { id: 'row1', payload: JSON.parse(JSON.stringify(payload)) }
        return Promise.resolve({ data: null })
      },
    }
    return w
  }
  q.update = ({ payload }) => writer('update', payload)
  q.insert = row => writer('insert', row.payload)
  return q
}
const cloudMod = {
  cloud: {
    auth: {
      getSession: async () => ({ data: session.user ? { user: session.user, expiresAt: '9999' } : null }),
      refreshSession: async () => ({ data: null }),
      signInWithWechat: async () => ({ data: null }),
    },
    database: { from: () => mkQuery() },
  },
}
const cloudPath = path.join(ROOT, 'utils', 'cloud.js')
require.cache[cloudPath] = { id: cloudPath, filename: cloudPath, loaded: true, exports: cloudMod }

const state = require(path.join(ROOT, 'utils', 'state.js'))
const ok = (cond, label) => { console.log((cond ? '  PASS  ' : '  FAIL  ') + label); if (!cond) process.exitCode = 1 }
const sleep = ms => new Promise(r => setTimeout(r, ms))
// 等上一场景遗留的防抖/重试定时器走完，避免串到下一个场景
const settle = () => sleep(600)
const reset = () => {
  Object.keys(store).forEach(k => delete store[k])
  cloudRow = null; session.user = null; session.failSelect = false; session.calls = []
  state.setLoggedIn(false)
  state.set(state.defaultSnapshot(), true)
}

;(async () => {
  console.log('\n[A] 游客答题 → 登录「已有进度的账号」：应合并，不得覆盖')
  await settle(); reset()
  state.setLoggedIn(false)
  let s = state.get()
  s.progress[5] = { r: 0, w: 1, last: T1 }; s.wrongbook[5] = { w: 1, r: 0, last: T1 }
  s.cfg = { cfg: { dir: 'mix', count: 10 } }; state.set(s); state.saveLocal()
  await state.saveToCloud()
  ok(state.hasDirty(), '游客改动打了待同步标记')
  ok(!!store['jiciben_guest_dirty_v1'], '游客改动打了「游客改动」标记')
  ok(session.calls.length === 0, '游客状态没有向云端发出任何请求')
  cloudRow = { id: 'row1', payload: cloudPayload() }
  session.user = { id: 'u1' }; session.calls = []
  state.setLoggedIn(true)
  await state.syncOnLogin()
  let p = cloudRow.payload
  console.log('    合并后云端 progress:', JSON.stringify(p.progress), '| wrongbook:', JSON.stringify(p.wrongbook))
  ok(p.progress[5].w === 1 && p.progress[5].last === T1, '游客新做的词[5]：采用游客记录')
  ok(p.progress[7] && p.progress[7].w === 2, '账号原有记录 词[7]：保留，没被覆盖')
  ok(p.wrongbook[3] && p.wrongbook[3].w === 1, '账号原有错题[3]：保留')
  ok(p.wrongbook[5] && p.wrongbook[5].w === 1, '游客新错题[5]：并入')
  ok(p.extras['云端导入书'] && Array.isArray(p.extras['云端导入书']), '账号导入的单词本：保留')
  ok(p.cfg && p.cfg.cfg && p.cfg.cfg.dir === 'zh2en' && p.cfg.cfg.count === 50, '配置以账号云端为准')
  ok(p.BOOKS[0] === '云端书名' && p.NMC.a === 'A', '账号的书名/命名：保留')
  console.log('    标记状态: hasDirty=' + state.hasDirty() + ' guest标记=' + !!store['jiciben_guest_dirty_v1'] + ' 本机progress=' + JSON.stringify(Object.keys(state.get().progress)))
  ok(!state.hasDirty() && !store['jiciben_guest_dirty_v1'], '同步完成：待同步与游客标记都已清除')
  ok(state.get().progress[7].w === 2, '本机状态也更新为合并结果')

  console.log('\n[B] 游客答题 → 注册「全新账号」（云端无记录）：上传本机记录')
  await settle(); reset()
  s = state.get(); s.progress[9] = { r: 1, w: 0, last: T1 }; state.set(s); state.saveLocal()
  session.user = { id: 'u2' }; session.calls = []
  state.setLoggedIn(true)
  await state.syncOnLogin()
  ok(session.calls.indexOf('insert') >= 0, '云端无记录 → 新建')
  ok(cloudRow && cloudRow.payload.progress[9] && cloudRow.payload.progress[9].r === 1, '游客的记录完整上传')
  ok(cloudRow.payload.v === 5 && Array.isArray(cloudRow.payload.WRef), '按网页版快照格式写入（三端可读）')
  ok(!state.hasDirty(), '上传后清除待同步标记')

  console.log('\n[C] 游客答题 → 登录已有账号，但读取云端失败：绝不写入')
  await settle(); reset()
  s = state.get(); s.progress[5] = { r: 0, w: 1, last: T1 }; state.set(s); state.saveLocal()
  cloudRow = { id: 'row1', payload: cloudPayload() }
  session.user = { id: 'u1' }; session.failSelect = true; session.calls = []
  state.setLoggedIn(true)
  await state.syncOnLogin()
  ok(session.calls.indexOf('update') < 0 && session.calls.indexOf('insert') < 0, '读取失败时没有任何写入')
  ok(cloudRow.payload.progress[5].w === 0 && cloudRow.payload.progress[7].w === 2, '账号云端记录原封不动')
  ok(state.hasDirty() && store['jiciben_guest_dirty_v1'], '本机改动与游客标记保留，下次登录继续合并')

  console.log('\n[D] 已登录用户的常规推送（原有行为不变）')
  await settle(); reset()
  session.user = { id: 'u3' }; cloudRow = { id: 'row1', payload: cloudPayload() }
  state.setLoggedIn(true)
  s = state.get(); s.progress[7] = { r: 9, w: 0, last: T1 }; state.set(s); state.saveLocal()
  await new Promise(r => setTimeout(r, 1000))
  ok(session.calls.indexOf('update') >= 0, '登录后改动自动上传')
  ok(cloudRow.payload.progress[7].r === 9, '改动已到云端')
  ok(!state.hasDirty(), '上传后清除标记')

  console.log('\n[E] 游客主动点同步按钮对应的 saveToCloud(manual=false) 之外的路径：onHide 触发的 saveToCloud')
  reset(); session.calls = []
  s = state.get(); s.progress[1] = { r: 1, w: 0, last: T1 }; state.set(s); state.saveLocal()
  await state.saveToCloud()
  ok(session.calls.length === 0, '游客切后台/定时器触发：不发请求')
  ok(state.hasDirty() && state.get().progress[1].r === 1, '记录仍在本机')

  console.log(process.exitCode ? '\n有失败项' : '\n全部通过')
})()
