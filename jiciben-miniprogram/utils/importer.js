// Excel 导入：从微信聊天记录选择 .xlsx/.xls/.csv，自动解析并扩充词库。
// 微信平台限制：小程序无法像网页那样直接打开系统文件选择器，
// 唯一入口是 wx.chooseMessageFile（用户先把文件发到聊天/文件传输助手）。
const state = require('./state.js')
const wd = require('./worddata.js')
const sentence = require('./sentence.js')

const HEAD = ['排名', '单词', '音标', '释义']
const OPT = ['大类', '模块', '三级分类', '例句']
const ALL = HEAD.concat(OPT)

function norm(v) { return String(v == null ? '' : v).replace(/[\s\u00a0]/g, '').trim() }

function normalizeBookName(sheetName) {
  const n = String(sheetName || '').trim()
  if (!n) return ''
  if (n === '黄色词汇' || n === '易错词汇' || n === '六级易错词汇') return '六级易错词汇'
  return n
}

// 一个 sheet 里可横向重复多组「排名/单词/音标/释义」表头，每组下面的行全部导入。
// 与网页版 parseSheetItems 逻辑一致。
function parseSheetItems(aoa) {
  const groups = []
  function pushGroup(g, row) {
    if (!g) return
    let ok = true
    HEAD.forEach(h => { if (g[h] === undefined) ok = false })
    if (!ok) return
    const key = row + '|' + ALL.map(h => (g[h] === undefined ? '-' : g[h])).join(',')
    for (let z = 0; z < groups.length; z++) if (groups[z].key === key) return
    const cols = { 排名: g['排名'], 单词: g['单词'], 音标: g['音标'], 释义: g['释义'] }
    if (g['大类'] !== undefined) cols['大类'] = g['大类']
    if (g['模块'] !== undefined) cols['模块'] = g['模块']
    if (g['三级分类'] !== undefined) cols['三级分类'] = g['三级分类']
    if (g['例句'] !== undefined) cols['例句'] = g['例句']
    groups.push({ key, row, cols })
  }

  for (let r = 0; r < Math.min(aoa.length, 12); r++) {
    const row = aoa[r] || []
    let cur = null, lastCol = -99
    for (let c = 0; c < row.length; c++) {
      const h = norm(row[c])
      if (ALL.indexOf(h) < 0) continue
      if (h === '排名' && cur && cur['排名'] !== undefined) { pushGroup(cur, r); cur = null }
      if (!cur || c - lastCol > 8) { if (cur) pushGroup(cur, r); cur = {} }
      if (cur[h] === undefined) cur[h] = c
      lastCol = c
    }
    if (cur) pushGroup(cur, r)
  }
  if (!groups.length) return null

  const items = [], seen = {}
  groups.forEach(g => {
    for (let r = g.row + 1; r < aoa.length; r++) {
      const cells = aoa[r] || []
      const en = String(cells[g.cols['单词']] == null ? '' : cells[g.cols['单词']]).trim()
      if (!en || ALL.indexOf(norm(en)) >= 0 || norm(cells[g.cols['排名']]) === '排名') continue
      const k = en.toLowerCase()
      if (seen[k]) continue
      seen[k] = 1
      const cat = g.cols['大类'] !== undefined ? String(cells[g.cols['大类']] || '').trim() : ''
      const mod = g.cols['模块'] !== undefined ? String(cells[g.cols['模块']] || '').trim() : ''
      const sub = g.cols['三级分类'] !== undefined ? String(cells[g.cols['三级分类']] || '').trim() : ''
      const exRaw = g.cols['例句'] !== undefined ? String(cells[g.cols['例句']] || '').trim() : ''
      let ex = exRaw ? wd.parseExample(exRaw) : null
      // 新词没有例句时，参考四六级/商务英语句型离线造 2 条（无需联网/AI）
      if (!ex) {
        const zh = String(cells[g.cols['释义']] || '').trim()
        const made = sentence.makeExamples(en, zh)
        if (made && made.length) ex = made[0]
      }
      items.push([en, String(cells[g.cols['音标']] || '').trim(), String(cells[g.cols['释义']] || '').trim(), cat, mod, ex, sub])
    }
  })
  return items
}

// 跨分包加载 xlsx 模块：真机主包不能同步 require 分包 JS，
// 走「分包异步化」require.async（自动下载 pkgImport 分包）；预览/模拟环境直接同步 require。
function loadXlsxModule() {
  const p = '../pkgImport/xlsx.mini.min.js'
  const sync = () => new Promise((resolve, reject) => {
    try { resolve(require(p)) } catch (e) { reject(e) }
  })
  if (typeof require.async === 'function') {
    try {
      var r = require.async(p)
      if (r && typeof r.then === 'function') return r.catch(function () { return require(p) })
      if (r) return Promise.resolve(r)
    } catch (e) { /* 回退同步 */ }
  }
  return sync()
}

function readArrayBuffer(filePath) {
  return new Promise((resolve, reject) => {
    if (!wx.getFileSystemManager || typeof wx.getFileSystemManager !== 'function') {
      reject(new Error('当前环境不支持读取本地文件，请用真机或微信开发者工具')); return
    }
    wx.getFileSystemManager().readFile({
      filePath,
      success(r) { resolve(r.data) },
      fail(err) { reject(new Error('文件读取失败：' + ((err && err.errMsg) || '未知错误'))) },
    })
  })
}

// 解析一个已选中的临时文件，写入 extras 并刷新词库
async function importFromFile(filePath, fileName) {
  const XLSX = await loadXlsxModule()
  const buf = await readArrayBuffer(filePath)
  let wb
  try { wb = XLSX.read(buf, { type: 'array' }) }
  catch (e) { throw new Error('Excel 解析失败：' + ((e && e.message) || '文件格式不正确')) }

  const st = state.get()
  const extras = st.extras || (st.extras = {})
  let parsed = 0, total = 0, added = 0
  const reports = []

  wb.SheetNames.forEach(sn => {
    const ws = wb.Sheets[sn]
    if (!ws) return
    const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' })
    const items = parseSheetItems(aoa)
    if (!items) { reports.push(sn + '：缺少必需列（排名/单词/音标/释义）'); return }
    parsed++
    total += items.length

    const bookName = normalizeBookName(sn)
    if (!bookName) return

    const d = wd.derived()
    const isNew = !d.BOOKS.some(b => b.name === bookName)
    const list = extras[bookName] || (extras[bookName] = [])

    // 按书名内英文去重；只把真正新增的词写入快照
    const exist = {}
    d.BOOKS.forEach(bk => {
      if (bk.name !== bookName) return
      ;(bk.cats || []).forEach(ci => {
        ;(d.MODS_BY_CAT[ci] || []).forEach(mi => {
          ;(d.WORDS_BY_MOD[mi] || []).forEach(i => {
            const w = d.W[i]; if (w && w[0]) exist[String(w[0]).toLowerCase()] = 1
          })
        })
      })
    })
    list.forEach(it => { if (it && it[0]) exist[String(it[0]).toLowerCase()] = 1 })

    let n = 0
    items.forEach(it => {
      const k = it[0].toLowerCase()
      if (exist[k]) return
      exist[k] = 1
      list.push(it)
      n++
    })
    added += n
    // 保存大类/模块结构（即使该大类本次没有新增词）
    const structSeen = {}
    list.forEach(it => { if (it && it[3]) structSeen[String(it[3]) + '|' + String(it[4] || '')] = 1 })
    items.forEach(it => {
      if (!it[3]) return
      const mods = it[4] ? [it[4]] : ['']
      mods.forEach(mn => {
        const key = String(it[3]) + '|' + String(mn)
        if (!structSeen[key]) { list.push(['', '', '', it[3], mn, null, it[6] || '']); structSeen[key] = 1 }
      })
    })
    reports.push(bookName + (isNew ? '（新建）' : '') + ' 识别 ' + items.length + ' 词 / 新增 ' + n)
  })

  if (!parsed) throw new Error('未找到含「排名/单词/音标/释义」列的工作表（例句可留空）')

  state.set(st)
  state.saveLocal()
  const addedNow = wd.reloadExtras()

  // 自动同步到云端（失败不影响本地使用）
  try { await state.saveToCloud() } catch (e) {}

  const message = '共识别 ' + total + ' 词，新增 ' + addedNow + ' 词，已存在 ' + (total - added) + ' 词 · ' + reports.join('；')
  return { ok: true, total, added: addedNow, existing: total - added, reports, message, fileName: fileName || '' }
}

// 从微信聊天选择文件并导入。用户取消时返回 null。
async function chooseAndImport() {
  if (typeof wx.chooseMessageFile !== 'function') {
    throw new Error('当前环境不支持选文件，请用真机或微信开发者工具')
  }
  const res = await new Promise((resolve, reject) => {
    wx.chooseMessageFile({
      count: 1,
      type: 'file',
      extension: ['xlsx', 'xls', 'csv'],
      success: resolve,
      fail(err) {
        const msg = (err && err.errMsg) || ''
        if (msg.indexOf('cancel') >= 0) { resolve(null); return }
        reject(new Error('选择文件失败：' + msg))
      },
    })
  })
  if (!res) return null
  const f = (res.tempFiles || res.files || [])[0]
  if (!f) return null
  return importFromFile(f.path, f.name)
}

// ---- 导出单词本：与导入格式一致（每本一个 sheet） ----
function safeSheetName(name) {
  let n = String(name || '单词本').replace(/[\\\/\?\*\[\]:]/g, '_').trim()
  if (!n) n = '单词本'
  return n.slice(0, 31)
}
function exampleText(i, W) {
  const w = W[i]
  let ex = w && w[5]
  if (!ex) return ''
  if (typeof ex === 'string') ex = wd.parseExample(ex)
  return String(ex.en || '') + (ex.zh ? '\n' + String(ex.zh) : '')
}
function bookAoa(bi, d) {
  const bk = d.BOOKS[bi]
  if (!bk) return null
  const aoa = [['排名', '单词', '音标', '释义', '大类', '模块', '三级分类', '例句']]
  let rank = 1
  ;(bk.cats || []).forEach(ci => {
    const catName = d.CATS[ci] || ''
    ;(d.MODS_BY_CAT[ci] || []).forEach(mi => {
      const modName = (d.MODS[mi] && d.MODS[mi][0]) || ''
      ;(d.WORDS_BY_MOD[mi] || []).forEach(wi => {
        const w = d.W[wi]; if (!w) return
        const si = (w[6] === undefined || w[6] === null || w[6] < 0) ? -1 : w[6]
        const subName = (si >= 0 && d.SUBS[si]) ? d.SUBS[si][0] : ''
        aoa.push([rank++, w[0] || '', w[1] || '', w[2] || '', catName, modName, subName, exampleText(wi, d.W)])
      })
    })
  })
  return aoa.length > 1 ? aoa : null
}

// 导出选中的单词本为 xlsx 并打开预览（右上角可转发/保存到微信聊天或云盘）。
// selectedNames: 书名数组；为空表示全部。
async function exportBooks(selectedNames) {
  const XLSX = await loadXlsxModule()
  const d = wd.derived()
  const sel = Array.isArray(selectedNames) ? selectedNames : []
  const wb = XLSX.utils.book_new()
  const used = {}
  let count = 0, words = 0
  d.BOOKS.forEach((b, bi) => {
    if (sel.length && sel.indexOf(b.name) < 0) return
    const aoa = bookAoa(bi, d)
    if (!aoa) return
    const ws = XLSX.utils.aoa_to_sheet(aoa)
    let sn = safeSheetName(b.name), base = sn, k = 2
    while (used[sn]) { sn = base.slice(0, 28) + '_' + k; k++ }
    used[sn] = 1
    XLSX.utils.book_append_sheet(wb, ws, sn)
    count++; words += aoa.length - 1
  })
  if (!count) throw new Error('没有可导出的单词本')

  const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' })
  const dt = new Date()
  const stamp = '' + dt.getFullYear() + String(dt.getMonth() + 1).padStart(2, '0') + String(dt.getDate()).padStart(2, '0')
  const fileName = '记词本_单词本_' + stamp + '.xlsx'
  const filePath = wx.env.USER_DATA_PATH + '/' + fileName
  const fsm = wx.getFileSystemManager()
  try { fsm.unlinkSync(filePath) } catch (e) {}
  await new Promise((resolve, reject) => {
    fsm.writeFile({ filePath, data: buf, success: resolve, fail: err => reject(new Error('文件写入失败：' + ((err && err.errMsg) || '未知错误'))) })
  })
  await new Promise((resolve, reject) => {
    wx.openDocument({
      filePath, fileType: 'xlsx', showMenu: true,
      success: resolve,
      fail: err => reject(new Error('无法打开文件：' + ((err && err.errMsg) || '未知错误'))),
    })
  })
  return { count, words, fileName }
}

module.exports = { parseSheetItems, normalizeBookName, importFromFile, chooseAndImport, exportBooks }
