// 把小程序的数据分包改成「列式重排 + deflate 压缩 + base64」存储。内容零删减，可逐字节等价还原。
//   词库: 每条 [词, 音标, 释义, 模块号, 0, {en,zh}, 三级分类] -> 7 列分别存放（第 5 列恒为 0，省略）
//   词典: {词: {字段: 值}} -> 键按字母序 + 每个字段单独一列（缺失用 null 占位）
// 同类内容相邻，压缩率更高；加载时由 utils/packed.js 还原成原结构。
// 用法: node pack_data.js            (执行压缩并写入)
//       node pack_data.js --dry     (只测算体积，不写文件)
const fs = require('fs')
const path = require('path')
const zlib = require('zlib')

const ROOT = path.resolve(__dirname, '..', 'jiciben-miniprogram')
const SRC = path.resolve(__dirname, '..', '_backups', 'pre_compress_20261127')
const DRY = process.argv.includes('--dry')

const TARGETS = []
for (let i = 0; i < 4; i++) TARGETS.push({ src: `pkgWords${i}_data.js`, dest: `pkgWords${i}/data.js`, kind: '词库' })
for (let i = 0; i < 6; i++) TARGETS.push({ src: `pkgDict${i}_dict.js`, dest: `pkgDict${i}/dict.js`, kind: '词典' })

const kb = n => (n / 1024).toFixed(1).padStart(8) + ' KB'

function columnizeWords(arr) {
  const w = [], ph = [], m = [], mi = [], ex = [], si = []
  for (const it of arr) {
    w.push(it[0]); ph.push(it[1]); m.push(it[2]); mi.push(it[3])
    ex.push([it[5].en, it[5].zh]); si.push(it[6])
  }
  return { t: 'w', w, ph, m, mi, ex, si }
}
function columnizeDict(obj) {
  const keys = Object.keys(obj).sort()
  const fieldSet = {}
  for (const k of keys) for (const f in obj[k]) fieldSet[f] = 1
  const cols = {}
  for (const f in fieldSet) {
    const col = new Array(keys.length).fill(null)
    keys.forEach((k, i) => { if (obj[k][f] !== undefined) col[i] = obj[k][f] })
    cols[f] = col
  }
  return { t: 'd', k: keys, c: cols }
}

// 把 4 字节的辅助平面字符（emoji 等）写成一对 \uD800-\uDBFF,\uDC00-\uDFFF 转义
// （单个 \uXXXX 无法表示这些字符，必须写成代理对），运行时的 UTF-8 解码器就只需处理 1~3 字节序列
function serialize(data) {
  let json = JSON.stringify(data)
  json = json.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]|[\uD800-\uDFFF]/g, ch => {
    if (ch.length === 2) {
      return '\\u' + ch.charCodeAt(0).toString(16) + '\\u' + ch.charCodeAt(1).toString(16)
    }
    return '\\u' + ch.charCodeAt(0).toString(16)
  })
  return json
}

let oldTotal = 0, newTotal = 0
for (const t of TARGETS) {
  const srcPath = path.join(SRC, t.src)
  const destPath = path.join(ROOT, t.dest)
  delete require.cache[require.resolve(srcPath)]
  const obj = require(srcPath)
  const data = t.kind === '词库' ? columnizeWords(obj) : columnizeDict(obj)
  const zipped = zlib.deflateRawSync(Buffer.from(serialize(data), 'utf8'), { level: 9, memLevel: 9 })
  const out = 'module.exports={__packed:1,d:"' + zipped.toString('base64') + '"}\n'

  const oldSize = fs.statSync(srcPath).size
  const newSize = Buffer.byteLength(out, 'utf8')
  oldTotal += oldSize; newTotal += newSize
  console.log(`${t.kind} ${t.dest.padEnd(20)} ${kb(oldSize)} -> ${kb(newSize)}   压缩到 ${(newSize / oldSize * 100).toFixed(0)}%`)

  if (!DRY) fs.writeFileSync(destPath, out, 'utf8')
}
console.log('-'.repeat(72))
console.log(`合计 ${kb(oldTotal)} -> ${kb(newTotal)}   压缩到 ${(newTotal / oldTotal * 100).toFixed(0)}%${DRY ? '   (仅测算，未写入)' : ''}`)
