// 学习状态：本地缓存 + 云端 wordquiz_state 同步（与网页版快照结构一致）
const { cloud } = require('./cloud.js')

const SYNC_KEY = 'wordquiz_state'
const SYNC_VER = 5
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

// ---- 与网页版共用同一张云端表 wordquiz_state ----
// 网页版快照是瘦快照（v=5 + WRef + CATS/MODS...），小程序以前写的是自己的简版结构，
// 两端登录同一账号会互相覆盖。这里统一：读时把网页结构抽成本机状态，写时保留网页结构，
// 只替换 progress/wrongbook/extras/cfg/books/nmc 这些用户状态字段。
function isWebPayload(p) {
  return !!(p && typeof p === 'object' && p.v >= 5 && Array.isArray(p.WRef) && Array.isArray(p.CATS))
}

function fromWebPayload(p) {
  const s = defaultSnapshot()
  s.progress = p.progress || {}
  s.wrongbook = p.wrongbook || {}
  s.extras = p.extras || {}
  s.cfg = p.cfg || {}
  s.books = p.BOOKS || p.books || []
  s.nmc = p.NMC || p.nmc || {}
  return s
}

function stateFingerprint(p) {
  if (!p) return ''
  const s = isWebPayload(p) ? fromWebPayload(p) : normalize(p)
  return stableStringify({
    progress: s.progress, wrongbook: s.wrongbook, extras: s.extras,
    cfg: s.cfg, books: s.books, nmc: s.nmc,
  })
}

function stableStringify(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v)
  if (Array.isArray(v)) return '[' + v.map(stableStringify).join(',') + ']'
  return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + stableStringify(v[k])).join(',') + '}'
}

function wordRefKey(w) {
  const ex = w[5] ? (typeof w[5] === 'string' ? w[5] : (w[5].en || '')) : ''
  return String(w[0]) + '\u0001' + String(w[1] || '') + '\u0001' + String(w[2] || '') + '\u0001' +
    String(w[4] === undefined ? '' : w[4]) + '\u0001' + String(ex)
}

// 首次使用（云端没有网页快照）时，按网页版格式造一个瘦快照，避免网页端读不了。
async function buildWebPayload(local) {
  const wd = require('./worddata.js')
  await wd.loadAll()
  const META = wd.META
  const base = wd.baseWords()
  const W = wd.words()
  const srcMap = {}
  base.forEach((w, j) => {
    const k = wordRefKey(w)
    ;(srcMap[k] || (srcMap[k] = [])).push(j)
  })
  const used = {}, ref = [], md = {}
  W.forEach((w, i) => {
    const cands = srcMap[wordRefKey(w)]
    let j2 = -1
    if (cands) {
      const u = used[wordRefKey(w)] || 0
      if (u < cands.length) { j2 = cands[u]; used[wordRefKey(w)] = u + 1 }
    }
    if (j2 < 0) ref.push({ c: w.slice() })
    else {
      ref.push(j2)
      if (w[3] !== base[j2][3]) md[i] = w[3]
    }
  })
  let yellow = -1
  ;(META.cats || []).forEach((c, i) => { if (yellow < 0 && /易错/.test(String(c))) yellow = i })
  return {
    v: SYNC_VER, WRef: ref, WMD: md,
    CATS: META.cats, MODS: META.mods, SUBS: META.subs || [], BOOKS: local.books || META.books,
    NMC: local.nmc || META.nmc || {}, CAT_BOOK: META.catBook, YELLOW_CAT: yellow,
    progress: local.progress, wrongbook: local.wrongbook,
    cfg: local.cfg, extras: local.extras,
    ts: Date.now(),
  }
}

function mergeIntoWebPayload(remote, local) {
  const out = Object.assign({}, remote)
  out.progress = local.progress
  out.wrongbook = local.wrongbook
  out.cfg = local.cfg
  out.extras = local.extras
  out.BOOKS = local.books || out.BOOKS
  out.NMC = local.nmc || out.NMC
  return out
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
  // 游客：改动只保存在本机并打上「游客改动」标记，等用户主动登录后再并入账号
  if (!skipSync) {
    markDirty()
    if (_loggedIn) schedulePush()
    else markGuestDirty()
  }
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
// 游客期间产生的本机改动标记：登录时与账号云端记录合并，而不是拿游客数据覆盖账号
const GUEST_DIRTY_KEY = 'jiciben_guest_dirty_v1'
let _pushTimer = null
let _pushing = false
let _pendingPush = false
let _retryTimer = null
let _retryDelay = 3000
let _seq = 0
// 登录态：false = 游客（改动只存本机，不推送、不重试）；true = 已登录。
// 由 app.onShow / 首页会话检查 / 登录成功 / 退出登录来设置。
let _loggedIn = false
function setLoggedIn(v) { _loggedIn = !!v }
function isLoggedIn() { return _loggedIn }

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

// 只刷新"最近改动时间"，不推进序号（序号决定一次上传结束后是否还要补推一次）
function touchDirty() {
  try { wx.setStorageSync(DIRTY_KEY, Date.now()) } catch (e) {}
}

function hasDirty() {
  try { return !!wx.getStorageSync(DIRTY_KEY) } catch (e) { return false }
}

function clearDirty() {
  try { wx.removeStorageSync(DIRTY_KEY) } catch (e) {}
}

function markGuestDirty() {
  try { wx.setStorageSync(GUEST_DIRTY_KEY, Date.now()) } catch (e) {}
}

function hasGuestDirty() {
  try { return !!wx.getStorageSync(GUEST_DIRTY_KEY) } catch (e) { return false }
}

function clearGuestDirty() {
  try { wx.removeStorageSync(GUEST_DIRTY_KEY) } catch (e) {}
}

// 静默续期：微信一键登录（wx.login 无需用户操作），失败再用本机记住的手机号+密码。
// 放在最后：每次重新登录都会签发新 refresh_token，可能把网页/APK 那边踢下线。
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

async function refreshUser() {
  try {
    if (!cloud.auth.refreshSession) return null
    const r = await cloud.auth.refreshSession()
    const d = r && r.data
    const s = d ? (d.session || d) : null
    return s && s.user ? s.user : null
  } catch (e) { return null }
}

const RECOVER_METHODS = [
  { name: 'session', fn: currentUser },
  { name: 'refresh', fn: refreshUser },
  { name: 'password', fn: rememberSignIn, signin: true },
  { name: 'wechat', fn: silentReauth, signin: true },
]
// 重新登录会签发新 token，可能把网页/APK 踢下线。后台同步一律不许静默重登，
// 只有用户主动点同步或刚登录完成的一小段时间内才允许。
let allowSignInUntil = 0
function allowSignIn(ms) { allowSignInUntil = Date.now() + (ms || 60000) }
function signInAllowed() { return Date.now() < allowSignInUntil }

// 每一级恢复后都必须用真实云请求验证：getSession 的 expiresAt 只是本地记录，
// 多端登录后 token 可能已被服务端作废，不能当成"恢复成功"。
async function withAuthRetry(fn, allow) {
  try { return await fn() }
  catch (err) {
    if (!isAuthErr(err)) throw err
    let last = err
    const canSignIn = !!allow || signInAllowed()
    for (const item of RECOVER_METHODS) {
      if (item.signin && !canSignIn) continue
      let u = null
      try { u = await item.fn() } catch (e) {}
      if (!u) continue
      try { return await fn() }
      catch (err2) {
        if (!isAuthErr(err2)) throw err2
        last = err2
      }
    }
    throw last
  }
}

async function recoverUser(allow) {
  const canSignIn = !!allow || signInAllowed()
  for (const item of RECOVER_METHODS) {
    if (item.signin && !canSignIn) continue
    let u = null
    try { u = await item.fn() } catch (e) {}
    if (u) return u
  }
  return null
}

async function loadFromCloud(allow) {
  try {
    const raw = await withAuthRetry(async () => {
      const user = await recoverUser(allow)
      if (!user) return null
      const q = await cloud.database.from(SYNC_KEY).select('payload').eq('owner_id', uidOf(user)).maybeSingle()
      if (q && q.error) throw q.error
      return (q && q.data && q.data.payload) ? q.data.payload : null
    }, allow)
    if (!raw) return null
    return isWebPayload(raw) ? fromWebPayload(raw) : normalize(raw)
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

function dirtyAt() {
  try { return Number(wx.getStorageSync(DIRTY_KEY)) || 0 } catch (e) { return 0 }
}

async function saveToCloud(manual) {
  // 游客没有账号可同步：改动留在本机（已打脏标记），登录后由 syncOnLogin 统一处理。
  // 这里直接返回，避免游客状态下反复向云端发起必然失败的请求。
  if (!_loggedIn && !manual) { markDirty(); return }
  if (_pushing) { _pendingPush = true; return }
  _pushing = true
  const seq = _seq
  let ok = false
  try {
    const user = await recoverUser(manual)
    if (!user) { _pushing = false; markDirty(); scheduleRetry(); return }
    const owner = uidOf(user)
    let remoteId = null, remoteRaw = null
    await withAuthRetry(async () => {
      const q = await cloud.database.from(SYNC_KEY).select('id,payload').eq('owner_id', owner).maybeSingle()
      if (q && q.error && q.error.code !== '42P01') throw q.error
      if (q && q.data) { remoteId = q.data.id || null; remoteRaw = q.data.payload || null }
    }, manual)
    // 游客期间做过的题：账号云端已有记录时，逐项合并后再上传，避免游客数据把账号原有进度盖掉。
    // 放在取到云端记录之后：取失败会直接抛出走重试，绝不会在"不知道云端有什么"的情况下写入。
    let local = normalize(get())
    if (hasGuestDirty()) {
      if (remoteRaw) {
        local = mergeSnapshots(local, isWebPayload(remoteRaw) ? fromWebPayload(remoteRaw) : normalize(remoteRaw))
        set(local, true)
        touchDirty()   // 合并结果就是最新改动：不能被下面「云端比本机新」的规则反向拉回去
      }
      clearGuestDirty()
    }
    const localFp = stableStringify({
      progress: local.progress, wrongbook: local.wrongbook, extras: local.extras,
      cfg: local.cfg, books: local.books, nmc: local.nmc,
    })
    // 内容一致就只清脏标记，不写库：避免多端同时在线时被一次 401 打成"待同步"。
    if (remoteRaw && stateFingerprint(remoteRaw) === localFp) {
      if (seq === _seq) clearDirty()
      else { markDirty(); schedulePush(300) }
      _pushing = false
      if (_pendingPush) { _pendingPush = false; schedulePush(200) }
      return
    }
    // 云端比本机脏标记更新：另一台设备刚传过，直接拉回，不用旧快照覆盖。
    if (remoteRaw && remoteId && (remoteRaw.ts || 0) > dirtyAt() + 10000) {
      set(isWebPayload(remoteRaw) ? fromWebPayload(remoteRaw) : normalize(remoteRaw), true)
      clearDirty()
      _pushing = false
      if (_pendingPush) { _pendingPush = false; schedulePush(200) }
      return
    }
    const payload = isWebPayload(remoteRaw)
      ? mergeIntoWebPayload(remoteRaw, local)
      : await buildWebPayload(local)
    payload.ts = Date.now()
    await withAuthRetry(async () => {
      const db = cloud.database.from(SYNC_KEY)
      if (remoteId) await db.update({ payload }).eq('id', remoteId).select()
      else await db.insert({ owner_id: owner, payload }).select()
    }, manual)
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
    // 游客不重试（没有账号，重试必然失败）；已登录但暂时推不上去才指数退避重试
    if (_loggedIn) scheduleRetry()
  }
  if (_pendingPush) { _pendingPush = false; schedulePush(200) }
}

// 同一个词两边都有记录时，取「最近一次作答」的那条（last 更大）；时间相同取错得更多的
function mergeEntryMaps(a, b) {
  const out = {}
  const A = a || {}, B = b || {}
  const keys = Object.keys(A)
  Object.keys(B).forEach(k => { if (keys.indexOf(k) < 0) keys.push(k) })
  keys.forEach(k => {
    const x = A[k], y = B[k]
    if (!x) { out[k] = y; return }
    if (!y) { out[k] = x; return }
    const lx = Number(x.last) || 0, ly = Number(y.last) || 0
    if (lx !== ly) { out[k] = lx > ly ? x : y; return }
    out[k] = ((Number(x.w) || 0) >= (Number(y.w) || 0)) ? x : y
  })
  return out
}

// 游客记录并入账号：进度/错题按「最近一次作答」逐词合并；导入的单词本按书名合并（同名取词多的）；
// 配置、书名、命名以账号云端为准（云端没有才用本机）。
// 内置词在前、导入词追加在后，所以内置词的进度下标在两端是一致的，可以按下标合并。
function mergeSnapshots(local, remote) {
  const out = defaultSnapshot()
  out.progress = mergeEntryMaps(local.progress, remote.progress)
  out.wrongbook = mergeEntryMaps(local.wrongbook, remote.wrongbook)
  const ex = {}
  Object.keys(remote.extras || {}).forEach(k => { ex[k] = remote.extras[k] })
  Object.keys(local.extras || {}).forEach(k => {
    const rlen = (ex[k] || []).length, llen = (local.extras[k] || []).length
    if (!ex[k] || llen > rlen) ex[k] = local.extras[k]
  })
  out.extras = ex
  out.cfg = (remote.cfg && Object.keys(remote.cfg).length) ? remote.cfg : (local.cfg || {})
  out.books = (remote.books && remote.books.length) ? remote.books : (local.books || [])
  out.nmc = (remote.nmc && Object.keys(remote.nmc).length) ? remote.nmc : (local.nmc || {})
  return out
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
  // 用户刚完成登录：允许一次静默重登兜底，避免被另一台设备抢先作废 token。
  allowSignIn()
  // 僵尸脏标记：本机无任何数据却挂着"未同步"，清掉，避免空设备被误判为本机更新
  if (hasDirty() && !localHasData()) clearDirty()
  if (hasDirty() && localHasData()) { await saveToCloud(true); return }
  // 本机没有待上传改动：直接用账号云端记录，游客期间的无害改动（如配置）不带入
  clearGuestDirty()
  const remote = await loadFromCloud(true)
  if (remote) { set(remote, true); clearDirty(); return }
  // 拉取失败（网络/鉴权）：绝不能拿本机空数据覆盖云端，否则记录被清成 0。
  // 只有云端确实无记录（首次使用）时才推送本机初始数据，且必须有数据。
  saveLocal()
  if (localHasData()) await saveToCloud(true)
}

module.exports = {
  get, set, saveLocal, loadFromCloud, saveToCloud, syncOnLogin, uidOf, defaultSnapshot,
  hasDirty, schedulePush, recoverUser, currentUser, allowSignIn,
  setLoggedIn, isLoggedIn, mergeSnapshots,
}
