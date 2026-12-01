// 发布前校验：压缩数据还原后的完整性 + 真实加载流程 + 耗时。只读，不修改任何文件。
const path = require('path')
const fs = require('fs')
const assert = require('assert')

const ROOT = path.resolve(__dirname, '..', 'jiciben-miniprogram')
const B = path.resolve(__dirname, '..', '_backups', 'pre_compress_20261127')
let fail = 0
const ok = (cond, msg) => { if (cond) console.log('  通过  ' + msg); else { console.log('  失败  ' + msg); fail++ } }
const load = f => { const p = path.resolve(f); delete require.cache[p]; return require(p) }

// 给 state.js 等提供最小的 wx 内存垫片（仅用于在 Node 里跑真实加载流程）
const mem = {}
global.wx = {
  getStorageSync: k => (k in mem ? mem[k] : ''),
  setStorageSync: (k, v) => { mem[k] = v },
  removeStorageSync: k => { delete mem[k] },
  getSystemInfoSync: () => ({ platform: 'devtools', SDKVersion: '3.0.0', windowWidth: 375, windowHeight: 667 }),
  env: { USER_DATA_PATH: '/tmp' }
}

console.log('\n[1] 压缩数据还原 vs 原始数据（逐项深度比对）')
const packed = load(path.join(ROOT, 'utils', 'packed.js'))
ok(typeof packed.unpack === 'function', 'packed.js 可加载，导出 unpack')
ok(typeof require(path.join(ROOT, 'utils', 'pako_inflate.js')).inflateRaw === 'function', 'pako 解压库在 CommonJS 下导出 inflateRaw')

let origWords = []
for (let i = 0; i < 4; i++) {
  const before = load(path.join(B, 'pkgWords' + i + '_data.js'))
  origWords = origWords.concat(before)
  const t0 = Date.now()
  const after = packed.unpack(load(path.join(ROOT, 'pkgWords' + i, 'data.js')))
  const ms = Date.now() - t0
  let same = true
  try { assert.deepStrictEqual(after, before) } catch (e) { same = false; console.log('    差异: ' + String(e.message).slice(0, 300)) }
  ok(same, `pkgWords${i}: ${after.length} 词 与原始逐项完全一致（解压 ${ms}ms）`)
}

let origDictCount = 0
for (let i = 0; i < 6; i++) {
  const before = load(path.join(B, 'pkgDict' + i + '_dict.js'))
  origDictCount += Object.keys(before).length
  const t0 = Date.now()
  const after = packed.unpack(load(path.join(ROOT, 'pkgDict' + i, 'dict.js')))
  const ms = Date.now() - t0
  let same = true
  try { assert.deepStrictEqual(after, before) } catch (e) { same = false; console.log('    差异: ' + String(e.message).slice(0, 300)) }
  ok(same, `pkgDict${i}: ${Object.keys(after).length} 词条 与原始逐项完全一致（解压 ${ms}ms）`)
}
ok(origWords.length === 23664 && origDictCount === 10751, `总量核对: 词库 ${origWords.length} 词, 词典 ${origDictCount} 词条（与压缩前一致）`)

console.log('\n[2] 真实词库加载流程（utils/worddata.js 的 loadAll，走同步回退路径）')
;(async () => {
  const wd = load(path.join(ROOT, 'utils', 'worddata.js'))
  const words = await wd.loadAll()
  ok(words.length === 23664, `loadAll() 得到 ${words.length} 词`)
  let same = true
  try { assert.deepStrictEqual(words, origWords) } catch (e) { same = false; console.log('    差异: ' + String(e.message).slice(0, 300)) }
  ok(same, '合并后的完整词表与原始词库逐项完全一致（顺序、索引、例句、分类）')
  const d = wd.derived()
  let withSub = 0; words.forEach(w => { if (w[6] >= 0) withSub++ })
  ok(d.MODS.length > 0 && d.BOOKS.length > 0 && d.CATS.length > 0, `派生索引: ${d.BOOKS.length} 本词书 / ${d.CATS.length} 个大类 / ${d.MODS.length} 个模块 / ${withSub} 词带三级分类`)
  ok(d.WORDS_BY_MOD[words[0][3]] && d.WORDS_BY_MOD[words[0][3]].indexOf(0) >= 0, '模块索引指向正确（第 0 个词能被它的模块检索到）')
  const idx = words.findIndex(w => w[6] >= 0)
  ok(idx >= 0 && d.WORDS_BY_SUB[words[idx][6]].indexOf(idx) >= 0, '三级分类索引指向正确')
  ok(words[5000][5].en.length > 0 && words[5000][5].zh.length > 0, `例句完整: ${JSON.stringify(words[5000][5]).slice(0, 120)}`)

  console.log('\n[3] 词典内容抽查（取你截图里提过的词）')
  const all = {}
  for (let i = 0; i < 6; i++) Object.assign(all, packed.unpack(load(path.join(ROOT, 'pkgDict' + i, 'dict.js'))))
  for (const w of ['raisin', 'subsidy', 'abstract', 'outfit', 'name', 'previous']) {
    const e = all[w]
    if (!e) { console.log('  信息  ' + w + ': 内置词典无此词（由本地朗文释义兜底）'); continue }
    const parts = []
    if (e.e) parts.push('英英' + e.e.length)
    if (e.j) parts.push('例句' + e.j.length)
    if (e.p) parts.push('词组' + e.p.length)
    if (e.s) parts.push('近义' + e.s.length)
    if (e.a) parts.push('反义' + e.a.length)
    if (e.dw) parts.push('派生' + e.dw.length)
    if (e.x) parts.push('词形')
    if (e.r) parts.push('词根' + e.r.length)
    if (e.v) parts.push('辨析')
    if (e.n) parts.push('GPT文本')
    ok(!!e, w + ': ' + (parts.join(' / ') || '仅有部分字段'))
  }

  console.log('\n[4] 兼容性：非压缩格式原样返回')
  const legacy = [{ a: 1 }]
  ok(packed.unpack(legacy) === legacy, '旧格式模块原样返回')
  ok(packed.unpack(undefined) === undefined && packed.unpack(null) === null, '空值不抛错')

  console.log('\n' + '-'.repeat(64))
  console.log(fail ? `校验未通过: ${fail} 项失败` : '校验全部通过')
  process.exit(fail ? 1 : 0)
})().catch(e => { console.error('校验脚本异常:', e); process.exit(2) })
