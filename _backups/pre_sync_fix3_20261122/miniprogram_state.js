// 学习状态：本地缓存 + 云端 wordquiz_state 同步（与网页版快照结构一致）
const { cloud } = require('./cloud.js')

const SYNC_KEY = 'wordquiz_state'
const LOCAL_KEY = 'jiciben_state_v1'
const LOCAL_EXTRA_PREFIX = 'jiciben_extras_'
// 微信本地存储单 key 上限约 1MB；超过阈值就把导入词按书拆成独立 key
const SPLIT_THRESHOLD = 800000

let _snapshot = null

function uidOf(u) {
  return (u && (u.id || u.uid || u.user_id || u.sub)) ? String(u.id || u.uid || u.user_id || u.sub) : ''
}

function defaultSnapshot() {
  return {
    progress: {},    // 词索引 -> {r,w,last}（与网页版一致）
    wrongbook: {},   // 词索引 -> {w,r,last}（与网页版一致）
    extras: {},      // 自建词库/编辑
    cfg: {},         // 测试配置
    books: [],       // 书名重命名等
    nmc: {},
  }
}

function normalize(s) {
  const d = defaultSnapshot()
  if (!s || typeof s !== 'object') return d
  for (const k of Object.keys(d)) {
    if (s[k] !== undefined && s[k] !== null) d[k] = s[k]
  }
  // 迁移旧版字段：wrong 数组 -> wrongbook 对象；progress 的 right/wrong -> r/w
  if (Array.isArray(s.wrong) && s.wrong.length && (!s.wrongbook || !Object.keys(s.wrongbook).length)) {
    const wb = {}
    s.wrong.forEach(i => { wb[i] = { w: 1, r: 0, last: 0 } })
    d.wrongbook = wb
  }
  if (s.progress && typeof s.progress === 'object') {
    Object.keys(s.progress).forEach(k => {
      const p = d.progress[k]
      if (p && (p.right !== undefined || p.wrong !== undefined)) {
        d.progress[k] = { r: p.r || p.right || 0, w: p.w || p.wrong || 0, last: p.last || 0 }
      }
    })
  }
  return d
}

function get() {
  if (_snapshot) return _snapshot
  let local = null
  try { local = wx.getStorageSync(LOCAL_KEY) } catch (e) {}
  const s = normalize(local)
  // 恢复分片存储的导入词
  if (local && Array.isArray(local._extraKeys)) {
    const extras = {}
    local._extraKeys.forEach(k => {
      try {
        const part = wx.getStorageSync(k)
        if (part && part.name) extras[part.name] = part.items
      } catch (e) {}
    })
    s.extras = extras
  }
  _snapshot = s
  return _snapshot
}

function set(s, fromRemote) {
  _snapshot = normalize(s)
  saveLocal(!!fromRemote)
}

function utf8Len(str) {
  try { return encodeURIComponent(str).length } catch (e) { return str.length * 2 }
}

function saveLocal(skipSync) {
  const s = _snapshot || defaultSnapshot()
  const full = JSON.stringify(s)
  // 体积可控时整包存储，保持简单
  if (utf8Len(full) < SPLIT_THRESHOLD) {
    try { wx.setStorageSync(LOCAL_KEY, s) } catch (e) {}
  } else {
    // 超限：把导入词按书拆到独立 key，主快照只保留引用
    const extras = s.extras || {}
    const names = Object.keys(extras)
    const slot = Object.assign({}, s, { extras: {}, _extraKeys: [] })
    names.forEach((name, i) => {
      const key = LOCAL_EXTRA_PREFIX + i
      try {
        wx.setStorageSync(key, { name, items: extras[name] })
        slot._extraKeys.push(key)
      } catch (e) {}
    })
    try { wx.setStorageSync(LOCAL_KEY, slot) } catch (e) {}
  }
  // 任何本地改动都自动排队上云（防抖 0.7s），不需要用户点「同步」
  if (!skipSync) { markDirty(); schedulePush() }
}

// getSession 返回 { data: CloudSession|null, error }，user 在 data 上；兼容 data.session 再包一层
async function currentUser() {
  const r = await cloud.auth.getSession()
  const d = r && r.data
  const session = d ? (d.user ? d : d.session) : null
  return session && session.user ? session.user : null
}

// ---- 自动同步：任何本地改动都会自动上云，用户不需要手动点「同步」 ----
const DIRTY_KEY = 'jiciben_dirty_v1'
const REMEMBER_KEY = 'jiciben_remember_v1'
let _pushTimer = null
let _pushing = false
let _pendingPush = false
let _retryTimer = null
let _retryDelay = 3000
let _seq = 0

function isAuthErr(e) {
  if (!e) return false
  if (e.kind === 'unauthenticated' || e.code === 'invalid_grant' || e.status === 401) return true
  const msg = String(e.message || e.error_description || e.error || '')
  return /invalid_grant|session is invalid|unauthenticated|no active session|jwt|token (expired|invalid)/i.test(msg)
}

function markDirty() {
  _seq++
  try { wx.setStorageSync(DIRTY_KEY, Date.now()) } catch (e) {}
}

function hasDirty() {
  try { return !!wx.getStorageSync(DIRTY_KEY) } catch (e) { return false }
}

function clearDirty() {
  try { wx.removeStorageSync(DIRTY_KEY) } catch (e) {}
}

// 静默续期：微信一键登录（wx.login 无需用户操作），失败再用本机记住的手机号+密码
function silentReauth() {
  return new Promise(resolve => {
    wx.login({
      success(res) {
        if (!res.code) { resolve(null); return }
        let appid = ''
        try { appid = wx.getAccountInfoSync().miniProgram.appId } catch (e) {}
        cloud.auth.signInWithWechat(res.code, appid).then(r => {
          const d = r && r.data
          const s = d ? (d.session || d) : null
          if (s && s.user) { resolve(s.user); return }
          resolve(null)
        }).catch(() => resolve(null))
      },
      fail() { resolve(null) },
    })
  })
}

// 兼容"手机号+密码"记住的凭证（验证码/密码登录过的用户）
function rememberSignIn() {
  let o = null
  try { o = wx.getStorageSync(REMEMBER_KEY) } catch (e) {}
  if (!o || !o.p || !o.s) return Promise.resolve(null)
  if (Date.now() - (o.t || 0) > 30 * 24 * 60 * 60 * 1000) return Promise.resolve(null)
  return cloud.auth.signInWithPassword({ phone: o.p, password: o.s }).then(r => {
    const d = r && r.data
    const s = d ? (d.session || d) : null
    return s && s.user ? s.user : null
  }).catch(() => null)
}

async function recoverUser() {
  let u = await currentUser()
  if (u) return u
  try { if (cloud.auth.refreshSession) { await cloud.auth.refreshSession() } } catch (e) {}
  u = await currentUser()
  if (u) return u
  u = await rememberSignIn()
  if (u) return u
  return await silentReauth()
}

async function loadFromCloud() {
  let user = await currentUser()
  if (!user) user = await recoverUser()
  if (!user) return null
  try {
    const q = await cloud.database.from(SYNC_KEY).select('payload').eq('owner_id', uidOf(user)).maybeSingle()
    if (q && q.error) return null
    return (q && q.data && q.data.payload) ? q.data.payload : null
  } catch (e) { return null }
}

function schedulePush(delay) {
  if (_pushTimer) clearTimeout(_pushTimer)
  _pushTimer = setTimeout(() => {
    _pushTimer = null
    saveToCloud()
  }, delay === undefined ? 700 : delay)
}

function scheduleRetry() {
  if (_retryTimer) return
  const d = _retryDelay
  _retryDelay = Math.min(_retryDelay * 2, 60000)
  _retryTimer = setTimeout(() => {
    _retryTimer = null
    if (!hasDirty()) return
    saveToCloud()
  }, d)
}

async function saveToCloud() {
  if (_pushing) { _pendingPush = true; return }
  _pushing = true
  const seq = _seq
  let ok = false
  try {
    const user = await recoverUser()
    if (!user) { _pushing = false; markDirty(); scheduleRetry(); return }
    const owner = uidOf(user)
    const payload = get()
    const doWrite = async () => {
      const q = await cloud.database.from(SYNC_KEY).select('id').eq('owner_id', owner).maybeSingle()
      if (q && q.error && q.error.code !== '42P01') throw q.error
      const db = cloud.database.from(SYNC_KEY)
      if (q && q.data && q.data.id) await db.update({ payload }).eq('id', q.data.id).select()
      else await db.insert({ owner_id: owner, payload }).select()
    }
    try {
      await doWrite()
    } catch (err) {
      if (!isAuthErr(err)) throw err
      const u2 = await recoverUser()
      if (!u2) throw err
      await doWrite()
    }
    ok = true
  } catch (e) {
    ok = false
  }
  _pushing = false
  if (ok) {
    _retryDelay = 3000
    if (_retryTimer) { clearTimeout(_retryTimer); _retryTimer = null }
    if (seq === _seq) clearDirty()
    else { markDirty(); schedulePush(300) }
  } else {
    markDirty()
    scheduleRetry()
  }
  if (_pendingPush) { _pendingPush = false; schedulePush(200) }
}

// 本机到底有没有值得上传的东西：本机被清过/新设备不要拿空快照盖掉云端记录
function localHasData() {
  const s = get() || {}
  const p = s.progress || {}
  if (Object.keys(p).length) return true
  const w = s.wrongbook || {}
  if (Object.keys(w).length) return true
  const ex = s.extras || {}
  for (const k in ex) { if (ex[k] && ex[k].length) return true }
  return false
}

// 登录后：本机确实有未上传的改动才以本机为准；否则一律先拉云端，避免空数据覆盖
async function syncOnLogin() {
  // 僵尸脏标记：本机无任何数据却挂着"未同步"，清掉，避免空设备被误判为本机更新
  if (hasDirty() && !localHasData()) clearDirty()
  if (hasDirty() && localHasData()) { await saveToCloud(); return }
  const remote = await loadFromCloud()
  if (remote) { set(remote, true); clearDirty(); return }
  // 拉取失败（网络/鉴权）：绝不能拿本机空数据覆盖云端，否则记录被清成 0。
  // 只有云端确实无记录（首次使用）时才推送本机初始数据，且必须有数据。
  saveLocal()
  if (localHasData()) await saveToCloud()
}

module.exports = {
  get, set, saveLocal, loadFromCloud, saveToCloud, syncOnLogin, uidOf, defaultSnapshot,
  hasDirty, schedulePush, recoverUser, currentUser,
}
